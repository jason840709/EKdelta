/* 臺灣論文與論文模式的分頁。
   placeBlocks 是分頁規則：每一段放在哪一頁、從哪裡切開。它只透過 Flow 問位置、下指令，不直接碰畫面。 */
import { tableEdit } from '../core/edit-state.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, editor, inPaperMode, settings } from '../core/state.ts';
import { paragraphsSplit } from '../core/thesis-settings.ts';
import { decorateTwThesis } from '../editor/decorate-thesis.ts';
import { alignLeft, evenLines, settleText } from '../layout/even-lines.ts';
import { mmPx, paperGeom, printLayout } from '../layout/geometry.ts';
import { hidden, outline, shareOutline } from '../layout/outline.ts';
import { exact } from '../layout/pixel-ratio.ts';
import { restoreViewZoomAfterLayout, suspendViewZoomForLayout } from '../layout/zoom.ts';
import { buildTwThesisListSkeleton, buildTwThesisTocSkeleton, readPageNumbers, writePageNumbers } from './contents.ts';
import { type Flow, type Grid, liveFlow } from './flow.ts';
import { planPages, settlePlan } from './flow-plan.ts';
import { clearPaperFlowArtifacts, clearPushes, paperClipFlowGaps } from './page-flow.ts';
import {
  twthesis2PageLabels,
  twthesisOpenright,
  twthesisPageLabels,
  twthesisSheetMeta,
} from './page-numbers.ts';
import { pgthRender } from './repeated-headers.ts';
import { paperHasHardUnsplitContent, paperLineSplitHost } from './split-tall.ts';
import { clearPaperTableFits, fitSinglePagePaperTables, fitWidePaperTables, settleColumns } from './table-fit.ts';

export function paginatePaperBase(){
  if (!inPaperMode() || settings.srcmode) return;
  Workbench.syncThesisLayout();
  const vzToken = suspendViewZoomForLayout();
  try { shareOutline(paginate); settlePlan(); }
  finally { restoreViewZoomAfterLayout(vzToken); }
}

function paginate(){
  if (document.body.classList.contains('twthesis-thesis')){
    decorateTwThesis();                     // 先標記附錄 .twthesis-app(供字母章號與目錄)
    buildTwThesisListSkeleton('fig');       // 先決定圖目錄頁是否存在
    buildTwThesisListSkeleton('tab');       // 先決定表目錄頁是否存在
    buildTwThesisTocSkeleton();             // 再建目錄，納入目錄／圖目錄／表目錄自身頁碼
  }
  const mm = mmPx();
  const G = paperGeom();                        // CP25:紙本版用 LaTeX 模板頁距,其餘沿用 PAPER
  const GAP = printLayout ? 0 : G.gap;          // 列印:紙張首尾相接,一張 sheet = 一頁
  const USABLE = (G.page - G.top - G.bottom) * mm;   // 每頁內容高
  const SEP    = (G.bottom + GAP + G.top) * mm;      // 頁與頁在內容流中的間隔
  const grid: Grid = { USABLE, STRIDE: USABLE + SEP, padTop: G.top * mm };
  const prepare = (blocks: Element[] | null) => fitOversized(blocks, USABLE);
  const place = (flow: Flow) => placeBlocks(flow, grid);
  let blankSet = planPages(grid, prepare, place)?.result;
  if (!blankSet){                               // 推算不適用：全部還原，逐段推、逐段重量
    clearPaperFlowArtifacts();
    clearPushes();
    editor.style.minHeight = '';
    prepare(null);
    blankSet = place(liveFlow(grid));
  }
  drawPages(grid, G.page + GAP, GAP, blankSet);
}

/** 比版心寬的表格、比一頁高的圖片，先縮到放得下再分頁。blocks 是要處理的段落，null 是全部。 */
function fitOversized(blocks: Element[] | null, USABLE: number){
  settleText(blocks);
  alignLeft(true);
  try {
  const tables = blocks ? blocks.flatMap(b => [...b.querySelectorAll('table.md-table')]) : [...editor.querySelectorAll('table.md-table')];
  if (tables.length){
    clearPaperTableFits(tables);
    fitWidePaperTables(tables);
    fitSinglePagePaperTables(USABLE, tables);
    settleColumns(tables);
  }
  capTallImages(blocks ?? [...editor.children], USABLE);
  evenLines();
  } finally { alignLeft(false); }
}

/* CP14 病因一根修:高於版心的圖片先等比縮到「一頁內」,否則整塊比一頁還高,
   分頁引擎推不動 → 橫跨頁界、壓到頁碼。逐塊量「非圖高度」(圖說 + 邊距),
   圖上限 = 版心 − 非圖 − 邊界。以視覺高(含 zoom)判斷,maxHeight 用
   「版面盒高 × 目標/現值」反推,與 zoom 無關,鎖定後主迴圈量到的即是縮後高。 */
function capTallImages(blocks: Element[], USABLE: number){
  const held = blocks.filter(el => el.querySelector('img'));
  for (const el of held) el.querySelectorAll('img[data-pcap]').forEach(im => {
    (im as HTMLElement).style.maxHeight = ''; delete (im as HTMLElement).dataset.pcap;
  });
  /* 先量完所有段落再縮；段落之間互不影響，只有同一段裡的多張圖要逐張來。 */
  const tall = [];
  for (const el of held){
    /* CP85:制式封面與 臺灣論文 審定書都是「自行管理整頁幾何」的專用頁型。
       通用「大圖縮至版心」規則只能處理正文圖；若把封面的絕對定位文字也算入
       非圖高度，會把 30.5mm 正方形校徽誤限高為約 19.8mm，在畫面與 PDF 中壓扁。
       審定書同理，完整 A4 掃描圖若介入會從 297mm 被壓至約 202mm。
       因此兩種專用頁一律豁免；其圖片尺寸由各自 CSS 與 PDF 疊繪幾何直接控制。 */
    if (el.querySelector('.twthesis-titlepage, .twthesis-titlebackpage, .twthesis2-approvalpage')) continue;
    const ims = el.querySelectorAll('img');
    const blockH = exact(el.getBoundingClientRect().height);
    let imgH = 0; ims.forEach(im => imgH += exact(im.getBoundingClientRect().height));
    /* 上限要讓「圖 + 圖說整塊」壓到 0.95×版心以下:主迴圈以 h0 ≤ 0.98×版心
       才會「整塊推到次頁」,若只縮到剛好一頁(≈0.98↑)引擎仍判超高塊不推、續跨頁。 */
    const cap = USABLE * 0.95 - Math.max(0, blockH - imgH);   // 保留圖說與邊距
    if (cap > 60 && imgH > cap + 0.5) tall.push([ims, cap]);
  }
  for (const [ims, cap] of tall) ims.forEach(im => {
    const vh = exact(im.getBoundingClientRect().height);   // 視覺高(含 zoom)
    if (vh > cap + 0.5){
      const lh = im.offsetHeight || vh;                    // 版面盒高(不含 zoom)
      im.style.maxHeight = (lh * cap / vh) + 'px';
      im.dataset.pcap = '1';
    }
  });
}

/** 分頁規則。回傳 openright 插入的全空白頁（頁索引；實體左頁）。 */
function placeBlocks(flow: Flow, { USABLE, STRIDE }: Grid): Set<number> {
  const { entries } = flow;
  /* CP15:TW_THESIS 模式下,每個章 / 前置章節(區塊直屬 h1)從新頁起;文件第一塊除外 */
  const twthesisThesis = document.body.classList.contains('twthesis-thesis');
  const twthesis2Thesis = document.body.classList.contains('twthesis2-thesis');
  const splits = paragraphsSplit();
  const twthesisOpenrightBook = document.body.classList.contains('twthesis-print');  // Digital 依校方要求不插空白頁
  const nextFlowBlock = (i: number) => {
    let nx = i + 1;
    while (entries[nx]?.empty) nx++;
    return nx < entries.length ? nx : -1;
  };
  /* 預測尚未走到的區塊，依目前自然位置在主迴圈中最後會落在哪一頁。
     這必須遞迴看 h2/h3 的下一塊，因為下一塊本身也可能因 keep-with-next 移頁。 */
  const predictedFlowPage = (i: number, depth = 0): number => {
    if (i < 0) return -1;
    const { el, hasSub } = entries[i];
    const top = flow.top(i), pg = Math.floor((top + 0.5) / STRIDE), off = top - pg * STRIDE;
    const h = flow.height(i);
    if (off > USABLE - 0.5) return pg + 1;
    if (twthesis2Thesis && depth < 12 && hasSub){
      const nx = nextFlowBlock(i);
      if (nx >= 0 && !entries[nx].hasH1 && predictedFlowPage(nx, depth + 1) > pg) return pg + 1;
    }
    /* CP106:一頁裝得下但會跨頁尾的區塊，預設模式會整段移到次頁(pg+1)；
       填滿模式開啟時,這種區塊改為原地行級拆開續排,起點仍留在本頁(pg),
       不再預測為整段移頁。仍保留 mustSplit(h > 0.98×版心)一律視為留在
       本頁起點的既有邏輯不變 —— 該情況兩種模式都會切,從未整段移頁。 */
    if (off + h > USABLE + 0.5 && h <= USABLE * 0.98){
      const pt = el.querySelector('table.md-table') as HTMLElement;
      const tableKeeps = !!(pt && (pt.dataset.tpage === 'keep' ||
        (pt.dataset.tpage === 'single' && pt.dataset.tsingleOk === '1')));
      if (tableKeeps || !splits) return pg + 1;
      /* CP108:填滿模式的預測必須對齊 splitTallBlock 的執行現實(閉環探針兩機制重現):
         (1) 不可切內容(圖/公式;極短文字)→ 主迴圈退回整塊推頁;
         (2) 視覺行數 < 3 → splitTallBlock 拒切(starts<3)→ 整塊推頁;
         (3) 首行已進死區(off+行高 > 版心底)→ 塊首可逆 padding 把全部行推到次頁。
         三者的內文墨跡都落到次頁,標題必須一起移,否則孤立於頁尾。
         h < 3×行高 為 (2) 的保守近似(含邊距誤差,寧推勿孤);表格/目錄列各有
         逐列分頁專責路徑會把首列留在本頁,維持既有預測不動。 */
      if (!el.querySelector('table.md-table, .twthesis-toc-row')){
        if (paperHasHardUnsplitContent(el) || (el.textContent || '').length < 2) return pg + 1;
        const lhHost = paperLineSplitHost(el);
        const lh = parseFloat(getComputedStyle(lhHost).lineHeight) || 0;
        if (lh > 0 && (h < lh * 3 - 1 || off + lh > USABLE + 0.5)) return pg + 1;
      }
      return pg;
    }
    return pg;
  };
  const blankSet = new Set<number>();   // CP25:openright 插入的全空白頁(頁索引;實體左頁)
  let firstFlow = true;
  for (let i = 0; i < entries.length; i++){      // CP17:隱藏區塊(空圖/表目錄)不佔頁
    const { el, empty, hasH1, hasSub, contents, keywords } = entries[i];
    /* CP19:空段落(純 <br> 間隔塊)不參與分頁推移。否則當前一塊(如置底的關鍵字)
       填到版心底部時,尾隨的空段落會落在頁尾死區被推到次頁、佔掉一整頁空白。
       空段落仍留在流內提供自然行距,只是不觸發斷頁 / 死區推移。 */
    if (empty) continue;
    flow.enter(i);
    let top = flow.top(i);
    const h0 = flow.height(i);                   // 自然內容高(本輪已清空推移)
    let pg = Math.floor((top + 0.5) / STRIDE);
    let off = top - pg * STRIDE;
    if (twthesisThesis && !firstFlow && (hasH1 || contents)){
      /* 章 / 前置節 / 目錄 → 推到次頁頂(off≤2 表已在頁頂,不需換頁)。
         CP25 紙本版 openright:正文各章/主目錄/參考文獻必須從「奇數實體頁」
         (右頁 = 頁索引偶數)起;若落點為左頁(索引奇數)則再推一頁,
         原頁成為全空白插頁(無頁首頁碼、僅計入編號),與 LaTeX cleardoublepage 一致。 */
      let tgt = pg + (off > 2 ? 1 : 0);
      if (twthesisOpenrightBook && tgt % 2 === 1 && twthesisOpenright(el)){ blankSet.add(tgt); tgt += 1; }
      if (tgt > pg){
        const push = tgt * STRIDE - top;
        flow.push(i, push);
        top += push; pg = tgt; off = 0;
      }
    }
    if (h0 > 4) firstFlow = false;                 // 首個有內容的區塊(通常是書名頁)不強制斷頁
    if (off > USABLE - 0.5){                       // 起點落在死區(下邊界/頁縫)→ 推到次頁頂
      const push = (pg + 1) * STRIDE - top;
      flow.push(i, push);
      top += push; pg += 1; off = 0;
      /* CP9 根修:此處絕不可重讀 offsetHeight — 新增的 padding 會被誤當內容高,
         造成 off=0 仍判定跨頁而再整頁推一次,連鎖之下整份版面崩壞。 */
    }
    /* CP87:範例論文 1 的各級標題不孤立在頁尾。自訂分頁器不會遵守瀏覽器
       break-after，因此在 h2/h3 後預留下一個可見內容塊至少兩行的高度；若不足，
       將標題整塊移至次頁。此規則只限 TW_THESIS2，不改舊 TW_THESIS／一般 Markdown。 */
    if (twthesis2Thesis && hasSub){
      const nx = nextFlowBlock(i);
      /* 不只估兩行，而是直接預測下一可見區塊在它自己的分頁規則執行後會落哪頁。
         若下一塊會整塊移到下一頁（含下一層標題的遞迴情況），目前標題也一起移。 */
      if (nx >= 0 && !entries[nx].hasH1 && predictedFlowPage(nx) > pg && off > 2){
        const push = (pg + 1) * STRIDE - top;
        flow.push(i, push); top += push; pg += 1; off = 0;
      }
    }
    if (off + h0 > USABLE + 0.5){                  // 內容會跨越頁尾
      /* CP106:分頁模式。mustSplit=區塊本身比一頁還高,無論哪種模式都必須切
         (原行為,不受設定影響);fillMode=使用者在偏好設定開啟「填滿每頁」,
         即使區塊一頁裝得下,也優先嘗試切開續排,切不動才安全退回整塊推頁。
         paperFillPages=false 時下方判斷與 0.9.94.2 前完全等價(0.9.96.1 起預設改為 true,可於偏好設定關閉)。 */
      const mustSplit = h0 > USABLE * 0.98;
      const fillMode = !mustSplit && splits;
      const pushWhole = () => {
        const push = (pg + 1) * STRIDE - top;
        flow.push(i, push);
        top += push;
      };
      const pageTable = el.querySelector('table.md-table') as HTMLElement;
      if (pageTable && pageTable.querySelector('tr') &&
          !(tableEdit && tableEdit.el === el)){
        const tableKeeps = pageTable.dataset.tpage === 'keep' ||
          (pageTable.dataset.tpage === 'single' && pageTable.dataset.tsingleOk === '1');
        if (tableKeeps && !mustSplit) pushWhole(); // CP119:表格自己的「整表／單頁」優先於全域填滿每頁
        else if (mustSplit || fillMode) flow.breakRows(i);
        else pushWhole();
      } else if (twthesisThesis && el.querySelector('.twthesis-toc-row')){
        if (mustSplit || fillMode) flow.breakContents(i); // CP97:目錄列整列換頁
        else pushWhole();
      } else if (mustSplit){
        try { flow.breakLines(i); }                // 超長文字/程式碼 → 行級分頁
        catch (_){ /* 切割失敗 → 退回自然跨頁,不比原本更糟(原行為不變) */ }
      } else if (fillMode){
        let split = false;
        try { split = flow.breakLines(i); }        // CP106:一頁裝得下也優先嘗試切開續排
        catch (_){ split = false; }
        if (!split) pushWhole();                   // 切不動(過短/含圖片公式)→ 安全退回整塊推頁
      } else {
        pushWhole();                               // 預設模式:整塊推得下 → 整塊推到次頁(原行為)
      }
    }
    /* CP94:TW_THESIS／TW_THESIS2 摘要頁關鍵字置底 — 沿用目前主題自己的 USABLE 幾何，
       以 padding-top 把關鍵字文字推到該頁版心底部，與摘要自然分離。
       只處理 renderer 已在論文主題內辨識出的 .twthesis-keywords，不影響一般文件。 */
    if (twthesisThesis && keywords){
      const bottomPad = USABLE - off - h0;
      if (bottomPad > 6) flow.push(i, bottomPad);
    }
  }
  return blankSet;
}

/** 段落都定位之後：裁掉切開處的空白、畫出每張紙、填頁碼。先把要讀的都讀完，再一次寫入。 */
function drawPages({ USABLE, STRIDE, padTop }: Grid, stride: number, GAP: number, blankSet: Set<number>){
  const edTop = editor.getBoundingClientRect().top;
  const twthesisThesis = document.body.classList.contains('twthesis-thesis');
  const twthesisEnglish = document.body.classList.contains('twthesis-en-thesis');
  const twthesisChinese = twthesisThesis && !twthesisEnglish;
  const twthesisChineseCompact = twthesisChinese && document.body.classList.contains('twthesis-digital-compact');
  const twthesis2Thesis = document.body.classList.contains('twthesis2-thesis');
  const twthesisPrintBook = twthesisThesis && (document.body.classList.contains('twthesis-print') ||
                                      document.body.classList.contains('twthesis2-print'));
  /* CP133:電子版 2 與 Print 使用 semantic sheet／running head；電子版 1 回到
     0.9.113.1 的一般 sheet（只有置中頁碼，沒有頁首）。 */
  const twthesisSemanticSheets = twthesisPrintBook || (twthesisChinese && !twthesisChineseCompact);
  /* 頁數以「推移後的實際視覺底部」計 */
  let maxEnd = 0;
  for (const e of outline()){
    if (hidden(e)) continue;
    maxEnd = Math.max(maxEnd, e.el.getBoundingClientRect().bottom - edTop - padTop);
  }
  const pages = Math.max(1, Math.floor(Math.max(0, maxEnd - 0.5) / STRIDE) + 1);
  /* CP16:TW_THESIS 頁碼制(封面無號 / 前置羅馬 / 正文阿拉伯);其餘模式維持阿拉伯 */
  const labels = twthesis2Thesis ? twthesis2PageLabels(pages, STRIDE, edTop, padTop)
                 : twthesisThesis ? twthesisPageLabels(pages, STRIDE, edTop, padTop)
                              : Array.from({ length: pages }, (_, i) => String(i + 1));
  let sh = '';
  if (twthesisSemanticSheets || twthesis2Thesis){
    /* 中文 TW_THESIS Digital／Print 與 TW_THESIS2 每張 sheet 都帶頁面樣式中繼資料 — CSS 據以繪製
       running head／頁碼；Digital 不做紙張位移、Print 才做奇偶鏡像。PDF 端讀同一 dataset。 */
    const metas = twthesisSheetMeta(pages, STRIDE, edTop, padTop, labels, blankSet);
    for (let nPg = 0; nPg < pages; nPg++){
      const m = metas[nPg];
      sh += `<div class="sheet" data-side="${m.side}" data-style="${m.style}"` +
            ` data-n="${m.folio}" data-mark="${escapeHtml(m.mark)}" data-front="${m.front ? 1 : 0}"` +
            ` style="top:${nPg * stride}mm"></div>`;
    }
  } else {
    for (let nPg = 0; nPg < pages; nPg++)
      sh += `<div class="sheet" data-n="${labels[nPg]}" style="top:${nPg * stride}mm"></div>`;
  }
  const numbers = twthesisThesis ? readPageNumbers(STRIDE, edTop, padTop) : null;   // 目錄、圖目錄、表目錄
  const pbTop = editor.offsetTop + 'px';

  /* CP157:所有分頁決策完成後才根據實際 strut 裁掉空白帶。
     clip-path 不參與 layout，不會改變下方頁數、TOC、表格或 PDF 座標。 */
  paperClipFlowGaps();
  editor.style.minHeight = (pages * stride - GAP) + 'mm';
  const pb = $('#paper-bg');
  pb.style.display = '';
  pb.style.top = pbTop;
  pb.style.height = (pages * stride - GAP) + 'mm';
  if (pb.innerHTML !== sh) pb.innerHTML = sh;
  if (numbers) writePageNumbers(numbers, STRIDE, edTop, padTop, labels);
  pgthRender(STRIDE, USABLE, edTop, padTop);   /* CP77:sheets 定案後重建跨頁表頭浮層 */
}
