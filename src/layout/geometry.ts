import { settings } from '../core/state.ts';
import { isThesisSettingsBlock } from '../core/thesis-settings.ts';
import { PAPER_RATIO, ratioFill } from './pixel-ratio.ts';
import { revtexPaperSizeMM } from '../markdown/revtex/options.ts';

/* ---------- §8b 論文輸出模式:A4 分頁引擎(Checkpoint 6) ----------
   螢幕上以真實 A4 紙張呈現:量測每個區塊高度,凡會跨頁者以 padding-top
   推到下一頁起點;#paper-bg 畫出紙張與頁碼。列印時改由瀏覽器分頁
   (break-inside:avoid 產生與螢幕一致的斷頁決策),達成所見即所得 PDF。 */
export const PAPER = { page:297, top:25, bottom:28, gap:9 };   // mm
/* CP25:TW_THESIS 紙本版幾何 — 量測自學位論文 LaTeX 版型(scrreprt twoside openright
   a4paper BCOR8.5mm DIV12 12pt):版心寬 151.13mm、文字區頂 38.77mm、
   底邊距 45.07mm。CP127 將裝訂內緣修正為 33.58mm、書口外緣 25.29mm，左(偶)頁鏡像。
   center = 對稱置中左緣 (210−151.13)/2 = 29.435mm — 螢幕與 PDF 的
   封面與其他 style none 豁免頁皆用此值置中、不套鏡像。鏡像左緣 inner/outer
   在匯出 PDF 的正文頁逐頁換緣。shift = |inner−outer|/2 = 4.145mm，正負號依頁側套用。
   CP29 於螢幕以 .sheet 逐頁反向平移此量呈現裝訂偏移(封面等豁免頁不平移),
   CSS 內直接寫死 4.145mm(此處數值同源備查)。 */
export const TW_THESIS_PRINT = Object.freeze({ top:38.77, bottom:45.07, width:151.13, inner:33.58, outer:25.29, center:29.435, shift:4.145 });
/* CP133:兩種中文 Digital。compact 使用 0.9.113.1 的 25/28mm；book 使用 0.9.113.2
   的紙本式垂直版心。兩者水平皆為 156mm／left 27mm，folio 皆置中。 */
export const TW_THESIS_DIGITAL_COMPACT = Object.freeze({ top:PAPER.top, bottom:PAPER.bottom, width:156, left:27, folioBottom:10 });
export const TW_THESIS_DIGITAL_BOOK = Object.freeze({ top:TW_THESIS_PRINT.top, bottom:TW_THESIS_PRINT.bottom, width:156, left:27, headTop:24.75, headHeight:6.4, folioBottom:10 });
export const TW_THESIS_DIGITAL = TW_THESIS_DIGITAL_BOOK; // compatibility alias:舊測試／API 的 Digital 指電子版 2
/* CP87 歷史 TW_THESIS2 量測 profile：CP127 起只供舊資料／renderer 相容與封面來源追溯；
   不再對應獨立主題、內建模板或新文件輸出。 */
export const TW_THESIS2_PRINT = Object.freeze({
  top:50.78, bottom:47.00, width:140.66, inner:30.78, outer:38.50, center:34.67, shift:3.86,
  headTop:37.09, headLine:43.29, footerLine:261.27, folioBottom:29.60, bodyPt:11.13, leading:1.708
});
export const TW_THESIS2_REFERENCE_PROFILE_CP87 = Object.freeze({
  source:'範例論文1_完整重組_87頁.pdf', pages:87, primary:'範例論文 1', secondary:'範例論文 2',
  cover:{logoTop:34.18,logoSize:27.78,nameAxis:105,studentZh:189.00,studentEn:198.54,advisorZh:208.31,advisorEn:217.85},
  chapter:{numberPt:55.63,titlePt:16.02,ruleY:100.25}, frontMatter:{titlePt:16.02,ruleY:85.91}
});
/* CP107:TW_THESIS2 電子版與紙本版共用同一垂直版心(上 50.78/下 47mm)——判斷條件由
   twthesis2-print 放寬為 twthesis2-thesis(applyTheme 保證 twthesis2-print ⊂ twthesis2-thesis)。
   0.9.95 以前電子版落入 PAPER(25/28mm),版心比頁尾家具基準高 44.8mm,分頁器
   把正文填進頁尾線(261.27mm)與頁碼(距底 29.60mm)所在區域造成每頁碰撞。 */
export const paperGeom = () => document.body.classList.contains('revtex-thesis')
  ? revtexPaperGeom()
  : document.body.classList.contains('twthesis2-thesis')
  ? { page:297, top:TW_THESIS2_PRINT.top, bottom:TW_THESIS2_PRINT.bottom, gap:PAPER.gap }
  : document.body.classList.contains('twthesis-print')
    ? { page:297, top:TW_THESIS_PRINT.top, bottom:TW_THESIS_PRINT.bottom, gap:PAPER.gap }
    : (document.body.classList.contains('twthesis-thesis') &&
       !document.body.classList.contains('twthesis-en-thesis') &&
       !document.body.classList.contains('twthesis-digital-compact'))
      ? { page:297, top:TW_THESIS_DIGITAL_BOOK.top, bottom:TW_THESIS_DIGITAL_BOOK.bottom, gap:PAPER.gap }
      : PAPER;
export let mmPxCache = 0;
export let printLayout = false;
export function mmPx(){
  if (mmPxCache) return mmPxCache;
  const d = document.createElement('div');
  const fill = ratioFill();   // 論文的精細度固定，一毫米是多少也要跟著固定
  d.style.cssText = 'position:absolute;visibility:hidden;height:100mm;width:1px;zoom:' + fill;
  document.body.appendChild(d);
  /* CP13:用 getBoundingClientRect 取「真實 CSS mm」(浮點,例 3.77937),
     而非 offsetHeight 的整數捨入(3.78)。分頁的 STRIDE/USABLE 與 SVG 內
     以 mm 排版的複本必須共用同一個 mm→px 係數,否則每頁累積約 0.34px、
     數十頁後頁邊距明顯跑位。yOf/collectImgJobs 本就用 rect,一併對齊。 */
  mmPxCache = (fill === 1 ? d.getBoundingClientRect().height / 100 : Math.round(d.getBoundingClientRect().height / fill * 64 * PAPER_RATIO) / (64 * PAPER_RATIO) / 100) || 3.7795;
  d.remove();
  return mmPxCache;
}

/* CP97:TW_THESIS 兩主題共用的實際可見頁語意。
   · 純 HTML 註解 block 不應製造有頁碼空白頁；只隱藏「含註解且移除註解後完全無內容」者。
   · 標題／圖說頁碼以第一個真正文字墨跡的位置計算，避免 block padding 推頁後仍指向舊頁。
   · 目錄列視為單一閱讀單元；若文字會跨越版心底部，整列文字推到下一頁。 */
export function twthesisRawBlockIsZeroInk(src){
  const raw = String(src == null ? '' : src);
  if (isThesisSettingsBlock(raw)) return true;   // 版面設定區塊只存在原稿裡
  if (!/<!--[\s\S]*?-->/.test(raw)) return false;
  return raw.replace(/<!--[\s\S]*?-->/g, '').replace(/[\s\u200B-\u200D\uFEFF]/g, '') === '';
}
export function twthesisInkBounds(el){
  let top = Infinity, bottom = -Infinity;
  if (!el) return { top:0, bottom:0, height:0 };
  const take = r => {
    if (!r || !(r.width > 0 || r.height > 0)) return;
    if (r.top < top) top = r.top;
    if (r.bottom > bottom) bottom = r.bottom;
  };
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(n){
      return n.nodeValue && n.nodeValue.replace(/[\s\u200B-\u200D\uFEFF]/g, '')
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  let n;
  while ((n = walker.nextNode())){
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) take(r);
  }
  el.querySelectorAll('img,svg,canvas,video,table,hr,.katex,.MathJax,[role="img"]').forEach(x => take(x.getBoundingClientRect()));
  if (!Number.isFinite(top)){
    const r = el.getBoundingClientRect(); top = r.top; bottom = r.bottom;
  }
  return { top, bottom, height:Math.max(0, bottom - top) };
}
export function twthesisActualPageOf(el, STRIDE, edTop, padTop){
  const q = twthesisInkBounds(el);
  const t = q.top - edTop - padTop;
  let pg = Math.floor((t + 0.5) / STRIDE);
  const G = paperGeom();
  const usable = (G.page - G.top - G.bottom) * mmPx();
  const off = t - pg * STRIDE;
  if (off > usable - 0.5) pg += 1;
  return Math.max(0, pg);
}
/** 目錄的一列：ink 要在輪到它時才問，因為前面的列可能剛被推走。回傳值是整列要往下移多少。 */
export interface ContentsRow { ink(): { top: number; bottom: number; height: number }; push(px: number): void }

export function breakContentsRows(rows: Iterable<ContentsRow>, USABLE: number, STRIDE: number, edTop: number, padTop: number): number {
  let pushed = 0;
  for (const row of rows){
    const q = row.ink();
    let first = q.top - edTop - padTop;
    let last = q.bottom - edTop - padTop;
    let pg = Math.floor((first + 0.5) / STRIDE);
    const pageBottom = pg * STRIDE + USABLE;
    if ((first - pg * STRIDE > USABLE - 0.5 || last > pageBottom + 0.5) && q.height < USABLE * 0.8){
      const delta = Math.max(0, (pg + 1) * STRIDE - first);
      if (delta > 0.5){ row.push(delta); pushed++; }
    }
  }
  return pushed;
}
export function paginateTwThesisTocRows(block, USABLE, STRIDE, edTop, padTop, pushEl){
  const rows = Array.from(block.querySelectorAll('.twthesis-toc-row'), (row: HTMLElement) => ({
    ink: () => twthesisInkBounds(row),
    push(px: number){ pushEl(row, px); row.dataset.twthesisTocPush = '1'; }
  }));
  return breakContentsRows(rows, USABLE, STRIDE, edTop, padTop);
}
export function revtexPaperGeom(){
  const sz=revtexPaperSizeMM(),land=!!settings.revtexLandscape,page=land?sz[0]:sz[1];
  const top=settings.revtexMode==='manuscript'?25.4:19.05;
  const bottom=settings.revtexMode==='manuscript'?25.4:22.86;
  return {page,top,bottom,gap:PAPER.gap};
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setPrintLayout(value) { printLayout = value; return value; }
