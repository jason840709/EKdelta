import { TT, activeFile, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, editor, inPaperMode, settings } from '../core/state.ts';
import { userFonts } from '../core/thesis-settings.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { imgDirHandle } from '../images/image-state.ts';
import { askPdfImgDir } from '../images/pdf-sources.ts';
import { findFolderFile } from '../images/resolve.ts';
import { setPrintLayout } from '../layout/geometry.ts';
import { paperPageHeightPt, paperPageWidthPt } from '../layout/page-size.ts';
import { paperTimer } from '../layout/schedule.ts';
import { thesisFontsReady } from '../layout/thesis-fonts.ts';
import { restoreViewZoomAfterLayout, suspendViewZoomForLayout, viewZoomFactor } from '../layout/zoom.ts';
import { PDF_BLANK_PX, downloadBlob, pdfPlaceholders, raf2, setPdfPlaceholders } from './common.ts';
import { buildPdfCounterLabelMap, buildPdfPageBundle, setPdfFrozenCounterLabels } from './page-clone.ts';
import { buildPDF, renderPageJpeg } from './raster-writer.ts';
import {
  collectPdfNavLinks,
  lastPdfDiagnostic,
  pdfDiagFailure,
  pdfDiagRecord,
  pdfDiagStart,
  preparePdfSourceImages,
  showPdfDiagnosticDialog,
  twthesisChineseDigitalTransparentPdf,
  vectorPrintFrame,
} from './vector.ts';
import { dirHandle, ensureReadPerm } from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { paginatePaper } from '../thesis/revtex/pages.ts';

export async function exportPDFRaster(){
  if (vectorPrintFrame || window.__cp177PdfExportBusy){ toast(TT('請先結束目前 PDF 匯出。','Finish the current PDF export first.')); return false; }
  if (twthesisChineseDigitalTransparentPdf())
    toast('學校電子投稿請優先使用正式向量 PDF；相容點陣 PDF 由 JPEG 組成，無法保留透明頁底。');
  let jobs = [], aligned = false;
  window.__lastPdfError = null;
  setPdfFrozenCounterLabels(null);
  pdfDiagStart('raster'); pdfDiagRecord('begin');
  try {
    window.__cp177PdfExportBusy = true;
    /* 圖片資料夾授權與 decode 都必須早於正式分頁；否則圖片高度晚到會讓
       paginatePaper、page-local clone 與疊繪工作使用三份不同幾何。 */
    if (dirHandle) await ensureReadPerm(dirHandle);
    if (imgDirHandle) await ensureReadPerm(imgDirHandle);
    if (!inPaperMode()){ Workbench.setTheme('paper'); await raf2(); }
    commitPaperEdit();
    commitMathEdit(); exitTableEdit(); deactivate(true);
    toast('正在準備相容點陣 PDF 頁面…');
    await preparePdfSourceImages(); await thesisFontsReady();
    clearTimeout(paperTimer);
    setPrintLayout(true); aligned = true; paginatePaper();
    await raf2();

    let pages = Math.max(1, $('#paper-bg').children.length);
    let metas = [...$('#paper-bg').children].map((sheet, i) => ({
      n: sheet.dataset.n ?? String(i + 1),
      side: sheet.dataset.side || '', style: sheet.dataset.style || '', mark: sheet.dataset.mark || '', front: sheet.dataset.front === '1'
    }));
    setPdfPlaceholders(0);
    try { window.__pdfSuspectPages = []; delete window.__pdfBlankSVG; } catch(_){ }

    jobs = await collectImgJobs(false);
    let miss = [];
    for (const j of jobs.filter(x => x.local)){
      const probe = await imgToBitmap(j.im);
      if (!probe) miss.push(j);
      else { try { probe.close && probe.close(); } catch(_){ } }
    }
    if (miss.length){
      const act = await askPdfImgDir(miss.length);
      if (act === 'cancel'){ toast('已取消匯出 PDF'); return false; }
      if (act === 'picked'){
        await preparePdfSourceImages();
        paginatePaper(); await raf2();
        pages = Math.max(1, $('#paper-bg').children.length);
        metas = [...$('#paper-bg').children].map((sheet, i) => ({
          n: sheet.dataset.n ?? String(i + 1),
          side: sheet.dataset.side || '', style: sheet.dataset.style || '', mark: sheet.dataset.mark || '', front: sheet.dataset.front === '1'
        }));
        jobs = await collectImgJobs(false);
      }
    }
    const unmeasured = [...editor.querySelectorAll('img')].filter(im => {
      const cs = getComputedStyle(im);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = im.getBoundingClientRect();
      return r.width < 1 || r.height < 1;
    });
    if (unmeasured.length)
      throw new Error(`有 ${unmeasured.length} 張圖讀不到尺寸，為免產生空白或錯頁已暫停匯出；請先修復圖片路徑`);

    const pdfNav = collectPdfNavLinks(metas, paperPageWidthPt(), paperPageHeightPt());
    window.__lastPdfNavLinks = pdfNav;
    const css = buildPdfCSS();
    setPdfFrozenCounterLabels(buildPdfCounterLabelMap());
    const jpegs = [];
    for (let n = 0; n < pages; n++){
      toast(`正在產生相容點陣 PDF(第 ${n + 1} / ${pages} 頁)…`);
      const bundle = (() => {
        const vzBundleToken = suspendViewZoomForLayout();
        try {
          const bundle = buildPdfPageBundle(n, jobs);
          return bundle;
        } finally {
          restoreViewZoomAfterLayout(vzBundleToken);
        }
      })();
      try {
        for (const j of bundle.jobs) j.bmp = await imgToBitmap(j.im);
        jpegs.push(await renderPageJpeg(bundle.html, css, 0, bundle.jobs, metas[n], bundle.extra,
          { hasText: bundle.hasText, textPx: bundle.textPx, page: n,
            sentinel: true, imageCount: bundle.imageCount, blockCount: bundle.blockCount }));
      } finally {
        for (const j of bundle.jobs){
          try { j.bmp && j.bmp.close && j.bmp.close(); } catch(_){ }
          j.bmp = null;
        }
      }
      await raf2();
    }
    const blob = buildPDF(jpegs, paperPageWidthPt(), paperPageHeightPt(), pdfNav.links);
    const base = (activeFile()?.name || 'document').replace(/\.(md|markdown|txt)$/i, '');
    downloadBlob(base + '.pdf', blob);
    if (pdfPlaceholders > 0)
      toast(`已匯出 PDF(${pages} 頁)— 有 ${pdfPlaceholders} 個圖片頁面片段無法讀取而以佔位顯示：` +
            '請由「檔案 → 選擇圖片資料夾(PDF 圖片用)…」指到圖片所在資料夾後重試', 4200);
    else
      toast('已匯出相容點陣 PDF(' + pages + ' 頁)');
    const susp = (window.__pdfSuspectPages || []);
    if (susp.length)
      toast(`提醒：第 ${susp.join('、')} 頁文字量極少，請確認這頁是否確實為空白或極簡頁。` +
            '請在成品中人工確認', 5200);
    return true;
  } catch (err){
    console.error('[exportPDFRaster]', err);
    const msg = err && err.message ? err.message : String(err);
    pdfDiagFailure(err, null, window.__lastPdfNavLinks || null, { mode:'raster', jobs:jobs.length, aligned:!!aligned });
    window.__lastPdfError = { mode:'raster', message:msg, at:Date.now(), diagnosticId:lastPdfDiagnostic?.id || '' };
    toast(`相容點陣 PDF 產生失敗，未下載檔案也未改走系統列印：${msg}`, 7000);
    setTimeout(() => showPdfDiagnosticDialog(msg), 0);
    return false;
  } finally {
    setPdfFrozenCounterLabels(null);
    window.__cp177PdfExportBusy = false;
    if (aligned){
      setPrintLayout(false);
      try { if (inPaperMode()) paginatePaper(); } catch(_){ }
    }
    for (const j of jobs){ try { j.bmp && j.bmp.close && j.bmp.close(); } catch(_){ } }
    pdfTmpURLs.splice(0).forEach(u => { try { URL.revokeObjectURL(u); } catch(_){ } });
  }
}
export async function collectImgJobs(loadBitmaps = true){
  const z = Math.max(.01, viewZoomFactor());
  const edRect = editor.getBoundingClientRect();
  const jobs = [];
  for (const im of editor.querySelectorAll('img')){
    const r = im.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const src = im.dataset.osrc || im.getAttribute('src') || '';
    jobs.push({
      /* CP25:存 editor 內座標;繪頁時加上「該頁左緣」(紙本版左右頁鏡像,
         電子版/A4 恆 27mm)→ 疊繪與文字層天然同位移。 */
      xEd: (r.left - edRect.left) / z,
      y: (r.top - edRect.top) / z,              // 頁面座標系:editor 頂 = 第 0 頁頂
      w: r.width / z, h: r.height / z,
      alt: im.getAttribute('alt') || '',
      im,                                       // CP12:備援選資料夾後重試取位圖用
      local: !/^(https?:|data:|blob:)/i.test(src),   // CP12:本機 / 相對路徑
      bmp: loadBitmaps ? await imgToBitmap(im) : null,
    });
  }
  return jobs;
}
/* 取「保證不汙染畫布」的位圖:資料夾原檔 → data: → blob: → CORS fetch;
   全部失敗回 null(疊繪時畫佔位框)。絕不 drawImage 可能跨源的 <img> 元素。 */
export let pdfTmpURLs = [];        // CP12:匯出期間暫用的 ObjectURL,匯出結束統一釋放
/* CP12:File → 位圖。優先 createImageBitmap;失敗(舊 Safari 或特殊格式)
   則退回 ObjectURL + <img>.decode() — 兩者都不經畫布,絕無汙染疑慮。 */
export async function fileToBitmap(f){
  try { return await createImageBitmap(f); } catch(_){}
  try {
    const url = URL.createObjectURL(f);
    pdfTmpURLs.push(url);
    const el = new Image();
    el.src = url;
    await el.decode();
    return el;
  } catch(_){}
  return null;
}
export async function imgToBitmap(im){
  const osrc = im.dataset.osrc || im.getAttribute('src') || '';
  try {
    if (osrc && !/^(https?:|data:|blob:)/i.test(osrc)){
      const f = await findFolderFile(osrc);
      if (f){ const b = await fileToBitmap(f); if (b) return b; }
    }
  } catch(_){}
  const cur = im.currentSrc || im.src || '';
  try {
    if (/^data:/i.test(cur)){
      const el = new Image();
      el.src = cur;
      await el.decode();
      return el;
    }
    if (/^blob:/i.test(cur)){
      const b = await (await fetch(cur)).blob();
      return await createImageBitmap(b);
    }
    if (/^https?:/i.test(cur)){
      const b = await (await fetch(cur, { mode: 'cors' })).blob();
      return await createImageBitmap(b);
    }
  } catch(_){}
  /* CP12 最後手段:直接用畫面上的 <img> 本體 — 先在 1×1 畫布試畫並讀回,
     沒拋 SecurityError(未汙染)才採用。涵蓋 http 同源(localhost 架站)
     與允許本機圖入畫布的環境;file:// 下 Chrome 會汙染 → 安靜跳過。 */
  try {
    if (im.complete && im.naturalWidth > 0){
      const t = document.createElement('canvas');
      t.width = t.height = 1;
      const c = t.getContext('2d');
      c.drawImage(im, 0, 0, 1, 1);
      c.getImageData(0, 0, 1, 1);          // 汙染 → 此行丟 SecurityError
      try { return await createImageBitmap(im); } catch(_){ return im; }
    }
  } catch(_){}
  return null;
}
/* 主樣式表改寫成可注入 SVG 的版本(html/body 選擇器 → 包裝層 .PRT) */
export function buildPdfCSS(vectorMode?){
  let css = (document.querySelector('style:not(#katex-css)') || document.querySelector('style')).textContent;
  css += '\n' + (document.getElementById('thesis-caption-gap-css')?.textContent || '');   // 論文模式才啟用的那幾條，複本一律要有
  css = css
    .replace(/html\[data-theme="github"\]/g, '.PRT')
    .replace(/html\[data-theme="night"\]/g, '.PRT-unused-n')
    .replace(/html\[data-theme="moss"\]/g, '.PRT-unused-s')
    .replace(/html\[data-theme="blackout"\]/g, '.PRT-unused-b')
    .replace(/html\[data-theme="blackoutgame"\]/g, '.PRT-unused-bg')
    /* 所有 body.<class> 主題選擇器 → .PRT.<class>(涵蓋 papermode / papernum / twthesis-thesis;
       paper-dark 因複本不掛此類而自動失效 → 匯出恆為白紙) */
    .replace(/body\./g, '.PRT.');
  css += '\n.PRT #editor{margin:0!important;min-height:0!important}' +
         '\n.PRT #editor [data-pdf-counter]::before{content:attr(data-pdf-counter)!important}' +
         '\n.PRT #editor [data-pdf-counter-none]::before{content:none!important}' +
         '\n.PRT *{animation:none!important;transition:none!important;caret-color:transparent}';
  /* CP20:把內嵌 KaTeX 樣式(含 base64 字型的 @font-face)原樣附加,使 SVG 光柵化時
     KaTeX 公式字型可用;不經上面的 body./html 改寫(KaTeX 用 .katex 選擇器)。 */
  const kx = document.getElementById('katex-css');
  if (kx) css += '\n' + kx.textContent;
  /* PDF 附上等寬與論文的英文字型，才會排出和畫面一樣的行。中文由電腦裡的楷體或明／宋體提供，和畫面相同。 */
  const twthesisPdf = document.body.classList.contains('twthesis-thesis');
  const fontIds = ['appfonts-mono'];
  if (twthesisPdf) fontIds.push('appfonts-twthesis-en');
  /* 使用者選到 Noto Serif TC／標楷體等名稱時，動態路由仍以 local() 取用系統字體；
     只有仍屬內嵌資產的 Pagella／Euler 需要額外附加。 */
  const _uf = userFonts();
  const _ufStr = Object.values(_uf).filter(Boolean).join('|');
  if (/TW_THESIS (Pagella|Euler)/i.test(_ufStr) && fontIds.indexOf('appfonts-twthesis-en') < 0) fontIds.push('appfonts-twthesis-en');
  const userRouteStyle = document.getElementById('user-font-routing');
  if (userRouteStyle && userRouteStyle.textContent) css += '\n' + userRouteStyle.textContent;
  for (const fid of fontIds){
    const fe = document.getElementById(fid);
    if (fe) css += '\n' + fe.textContent;
  }
  const equationStyle = document.getElementById('cp174-92-equation-number-layout-style');
  if (equationStyle && equationStyle.textContent) css += '\n' + equationStyle.textContent;
  return css;
}
export function buildEditorCloneHTML(){
  const c = editor.cloneNode(true);
  (c as HTMLElement).removeAttribute('contenteditable');
  (c as HTMLElement).querySelectorAll('[contenteditable]').forEach(x => x.removeAttribute('contenteditable'));
  (c as HTMLElement).querySelectorAll('.block.active, .block.pe-target').forEach(x =>
    x.classList.remove('active', 'pe-target'));
  /* 圖片中性化:同尺寸透明佔位 → foreignObject 內零點陣子資源,版面與畫面 1:1;
     實圖由疊繪層負責。CP13 根修:佔位框必須鎖定「視覺尺寸」= getBoundingClientRect
     的寬高(疊繪層 collectImgJobs 亦用此量測),而非 clientWidth/clientHeight。
     Chrome 對套用 zoom 的 <img> 回傳的 clientWidth/Height 是「未縮放的版面座標」,
     與視覺尺寸可差數倍 → 佔位框過大、其後所有文字被往下擠、跨頁與頁邊距全崩。
     改用 rect 浮點寬高並強制 zoom:1,佔位框即與螢幕上實圖同框、與疊繪落點一致。 */
  const live = editor.querySelectorAll('img');
  (c as HTMLElement).querySelectorAll('img').forEach((im, k) => {
    const ref = live[k];
    if (ref){
      const rr = ref.getBoundingClientRect();
      im.style.width  = rr.width  + 'px';
      im.style.height = rr.height + 'px';
      im.style.maxWidth = 'none';
      im.style.zoom = '1';
    }
    im.setAttribute('src', PDF_BLANK_PX);
    im.removeAttribute('srcset');
  });
  /* CP16 修:序列化字串必為 XML 有效字元 — 剔除 C0 控制字元(除 \t\n\r)。
     否則任何內部屬性(如目錄快取鍵 data-sig)或使用者誤植的控制字元,都會讓
     SVG-as-image 解析失敗(invalid character in attribute value)、整份 PDF 匯出
     退回系統列印。此為疊繪光柵路徑的根本防呆。 */
  return new XMLSerializer().serializeToString(c)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}
