import { TT, activeFile, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, editor, inPaperMode } from '../core/state.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { imgDirHandle } from '../images/image-state.ts';
import { mmPx, printLayout, setPrintLayout } from '../layout/geometry.ts';
import {
  paperCssPageSize,
  paperPageHeightMM,
  paperPageHeightPt,
  paperPageWidthMM,
  paperPageWidthPt,
} from '../layout/page-size.ts';
import { paperTimer } from '../layout/schedule.ts';
import { thesisFontsReady } from '../layout/thesis-fonts.ts';
import { restoreViewZoomAfterLayout, suspendViewZoomForLayout } from '../layout/zoom.ts';
import { painted, raf2, taskBreather } from './common.ts';
import {
  buildPdfCounterLabelMap,
  overridePdfCounterStateBefore,
  pdfCounterStateBefore,
  pdfFrozenCounterLabels,
  setPdfFrozenCounterLabels,
} from './page-clone.ts';
import { buildPdfCSS } from './raster.ts';
import {
  cleanupVectorPrintFrame,
  collectPdfNavLinks,
  lastPdfDiagnostic,
  pdfDiagFailure,
  pdfDiagPrintSnapshot,
  pdfDiagRecord,
  pdfDiagStart,
  preparePdfSourceImages,
  restVectorPrintContent,
  setVectorPrintCleanupTimer,
  setVectorPrintFrame,
  showPdfDiagnosticDialog,
  twthesisChineseDigitalTransparentPdf,
  validateVectorPrintDocument,
  vectorPrintFrame,
  vectorPrintFrameCSS,
  vectorPrintPageHTML,
  waitVectorPrintReady,
} from './vector.ts';
import { dirHandle, ensureReadPerm } from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { paginatePaper } from '../thesis/revtex/pages.ts';

/* ============================================================
   CP103(0.9.92)— 根修:「列印(系統對話框)」空白頁 bug。
   舊實作:setTheme('paper')＋僅 2 個 rAF 就直接 window.print()。但 setTheme
   進 paper／twthesis／twthesis2 時,實際分頁是 applyTheme() 內 schedulePaginate() 排的
   220ms 去抖動 setTimeout,2 個 rAF(約 16–33ms)遠不夠——已用 Playwright
   實測重現:naive 序列跑完的瞬間 #paper-bg 恰為 0 個 sheet、editor.style.
   minHeight 是空字串,亦即 paginatePaper() 根本還沒真正跑過就把這個(尚未分頁
   的)畫面交給瀏覽器列印。

   更關鍵的第二層根因(即使等到 220ms 之後、分頁已穩定再印,問題依然存在):
   本畫面的「紙本模擬」是用 JS 算好每頁高度後,對 #editor 內各區塊逐塊灌
   padding-top 撐出間距、#paper-bg 疊一層背景／頁碼供螢幕視覺呈現——但瀏覽器
   原生列印分頁引擎並不認得「這段 padding＝頁與頁的分界」,它有自己的斷頁
   判斷。以 Playwright page.pdf() 直接對「已完全穩定、零時序競爭」的畫面
   實測:JS 端認定 17 頁,原生列印卻只切出 12 頁,多出的 5 頁全部留白——
   證明問題不只是時序,是「把畫面模擬直接丟給原生列印」這條路線本質上就不
   可靠。

   正式的「匯出 PDF(向量／可搜尋)」路線(exportPDFVector 本身)完全不吃這個
   問題:它不依賴原生分頁引擎去猜斷頁點,而是自己把每一頁都組成獨立、
   210×297mm、break-after:page 強制斷頁的完整 HTML 區段,內容以量測後的
   絕對座標放入各自頁框——同一份壓力測試下 42/42 頁內容完整,即使在文件剛
   掛載、完全沒有穩定時間的狀況下也一樣。

   修法:「列印(系統對話框)…」選單項不再自行拼一套簡化流程,直接呼叫
   exportPDFVector——兩個入口共用同一條已證實可靠的管線,不再有兩套「印出來
   的東西長怎樣」各自為政、其中一套會空白的情況。
   ============================================================ */
export async function exportPDFVectorBase(){
  if (vectorPrintFrame){ toast(TT('已有 PDF 列印視窗正在準備或開啟','A PDF print window is already being prepared or open')); return false; }
  if (window.__cp177PdfExportBusy){ toast(TT('PDF 正在建立中，請稍候','A PDF export is already in progress')); return false; }
  window.__cp177PdfExportBusy = true;
  try { clearTimeout(paperTimer); } catch(_){}
  window.__lastPdfError = null;
  let parentReset = false, diagPrep = null, diagPages = 0, diagNav = null, diagDoc = null;
  let pageCache = null, counterStates = null, oldCounterHook = null, oldFrozenLabels = pdfFrozenCounterLabels, exportZoomToken = null;
  try {
    pdfDiagStart('vector'); pdfDiagRecord('begin');
    if (dirHandle) await ensureReadPerm(dirHandle);
    if (imgDirHandle) await ensureReadPerm(imgDirHandle);
    if (!inPaperMode()){ Workbench.setTheme('paper'); await raf2(); }
    /* 收尾時真的改到文件，才會有排在下一格畫面的後續工作（例如清單續行對齊），那時照舊多等兩格 */
    const watch = new MutationObserver(() => {}); watch.observe(editor, { childList:true, characterData:true, subtree:true });
    commitPaperEdit(); commitMathEdit(); exitTableEdit(); deactivate(true);
    const edited = watch.takeRecords().length > 0; watch.disconnect();
    toast(TT('正在建立向量 PDF 頁面…','Preparing vector PDF pages…'));
    await painted();   // 先讓提示出現，也讓先前排在這一格的工作做完
    const prep = await preparePdfSourceImages(!edited); diagPrep = prep; pdfDiagRecord('images-ready', { prep });
    if (prep.zeroGeometry) throw new Error(`有 ${prep.zeroGeometry} 張可見圖片尚未完成版面量測；請確認圖片已載入或重新選擇圖片資料夾`);
    await thesisFontsReady();
    exportZoomToken = suspendViewZoomForLayout();
    clearTimeout(paperTimer); setPrintLayout(true); paginatePaper();
    if (document.fonts.status === 'loading') await raf2();   // 分頁和以下的量測都是當場排好版才讀，只有字型還在載入時需要等
    const pages = Math.max(1, $('#paper-bg').children.length); diagPages = pages;
    pdfDiagRecord('paginated', { pages, printLayout:!!printLayout });
    const metas = [...$('#paper-bg').children].map((sheet, i) => ({ n: sheet.dataset.n ?? String(i + 1), side: sheet.dataset.side || '', style: sheet.dataset.style || '', mark: sheet.dataset.mark || '', front: sheet.dataset.front === '1' }));
    const pdfNav = collectPdfNavLinks(metas, paperPageWidthPt(), paperPageHeightPt()); diagNav = pdfNav; window.__lastPdfNavLinks = pdfNav;
    pdfDiagRecord('navigation-collected', { expectedLinks:pdfNav.links.length, expectedTargets:pdfNav.targets.length });

    /* CP177: one geometry pass creates page candidate lists. The bundle helper
       consumes this cache, avoiding a full editor.children scan per page. */
    const H = paperPageHeightMM() * mmPx(), edRect = editor.getBoundingClientRect();
    pageCache = Array.from({length:pages}, () => []);
    for (const live of editor.children){
      const r = live.getBoundingClientRect(), top = r.top - edRect.top, bottom = r.bottom - edRect.top;
      const first = Math.max(0, Math.min(pages - 1, Math.floor(Math.max(0, top) / H)));
      const last = Math.max(first, Math.min(pages - 1, Math.floor(Math.max(0, bottom - 0.01) / H)));
      for (let p = first; p <= last; p++) pageCache[p].push(live);
    }
    window.__cp177PdfPageBlocks = pageCache;
    /* Counter snapshots are computed once in document order. */
    counterStates = Array.from({length:pages}, () => ({pch:0,psec:0,psub:0,pfig:0,pappch:0}));
    const running = {pch:0,psec:0,psub:0,pfig:0,pappch:0}, events = [];
    for (const block of editor.children){
      const br = block.getBoundingClientRect(), bt = br.top - edRect.top;
      for (const el of block.querySelectorAll(':scope > h1,:scope > h2,:scope > h3,figure.md-fig figcaption')){
        const r = el.getBoundingClientRect(); events.push({ y:r.top - edRect.top, el, block });
      }
    }
    events.sort((a,b) => a.y - b.y);
    let ei = 0;
    for (let p=0; p<pages; p++){
      const start = p * H;
      while (ei < events.length && events[ei].y < start){
        const el = events[ei++].el;
        if (getComputedStyle(el).display === 'none') continue;
        if (el.matches('h1')){ if (!el.classList.contains('twthesis-fm')) el.closest('.block')?.classList.contains('twthesis-app') ? running.pappch++ : running.pch++; running.psec=0; running.psub=0; }
        else if (el.matches('h2')){ running.psec++; running.psub=0; }
        else if (el.matches('h3')) running.psub++;
        else if (el.matches('figcaption')) running.pfig++;
      }
      counterStates[p] = {...running};
    }
    oldCounterHook = pdfCounterStateBefore;
    overridePdfCounterStateBefore(function(pageStart){ const p=Math.max(0,Math.min(counterStates.length-1,Math.floor((+pageStart||0)/H))); return counterStates[p] || oldCounterHook.apply(this, arguments); });

    const css = buildPdfCSS(true), vzToken = suspendViewZoomForLayout();
    try { setPdfFrozenCounterLabels(buildPdfCounterLabelMap()); } finally { restoreViewZoomAfterLayout(vzToken); }
    const title = escapeHtml((activeFile()?.name || 'document').replace(/\.(md|markdown|txt)$/i, ''));
    const transparent = twthesisChineseDigitalTransparentPdf(), printBg = transparent ? 'transparent' : '#fff';
    const fr = document.createElement('iframe'); fr.setAttribute('aria-hidden','true'); fr.tabIndex=-1;
    fr.style.cssText='position:fixed;left:-220vw;top:0;width:'+paperPageWidthMM()+'mm;height:'+paperPageHeightMM()+'mm;border:0;opacity:.01;pointer-events:none;background:#fff;z-index:-1';
    document.body.appendChild(fr); setVectorPrintFrame(fr); const doc=fr.contentDocument; diagDoc=doc;
    doc.open(); doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${css.replace(/<\/style>/gi,'')}\n${vectorPrintFrameCSS(printBg)}</style></head><body></body></html>`); doc.close();
    restVectorPrintContent(doc); pdfDiagRecord('print-document-open');
    let writtenCharacters=0;
    /* 先在還沒接上畫面的片段裡排好全部頁面，最後一次接上去：每接一頁就更新一次畫面，
       等於把前面的頁面重複排版，兩百頁光等畫面就要四秒。做久了仍會讓出主執行緒，視窗不會沒有反應。 */
    const sheets=doc.createDocumentFragment(), breathe=taskBreather();
    for (let n=0; n<pages; n++){
      const chunk=vectorPrintPageHTML(n, metas[n]); writtenCharacters+=chunk.length;
      const holder=doc.createElement('div'); holder.innerHTML=chunk;
      while (holder.firstChild) sheets.appendChild(holder.firstChild);
      await breathe();
    }
    doc.body.appendChild(sheets);
    pdfDiagRecord('print-document-written', { htmlLength:writtenCharacters, streaming:true });
    const ready=await waitVectorPrintReady(doc), checked=validateVectorPrintDocument(doc,pages,pdfNav); lastPdfDiagnostic.printDocument=pdfDiagPrintSnapshot(doc,pdfNav);
    pdfDiagRecord(checked.navIssues?.length?'validated-with-navigation-warning':'validated',{checked,ready});
    const done=()=>{ cleanupVectorPrintFrame(); setPrintLayout(false); try { if (inPaperMode()) paginatePaper(); } catch(_){} }; parentReset=true;
    try { fr.contentWindow.addEventListener('afterprint',done,{once:true}); } catch(_){ }
    setVectorPrintCleanupTimer(setTimeout(done,120000));
    const ph=Math.max(ready.placeholders||0,checked.placeholders||0), navWarn=checked.navIssues?.length||0;
    toast(navWarn?TT(`已建立 ${pages} 頁向量版面；${navWarn} 項目錄跳轉差異已記錄但不阻擋輸出，請在列印視窗選「另存為 PDF」`,`Built ${pages} vector pages; ${navWarn} navigation issue(s) were recorded without blocking output. Choose “Save as PDF”.`):TT(`已建立 ${pages} 頁向量版面${ph?`（${ph} 張圖改用可見佔位）`:''}；請在列印視窗選「另存為 PDF」`,`Built ${pages} vector pages${ph?` (${ph} image placeholder(s))`:''}; choose “Save as PDF” in the print dialog`),5200);
    await painted();   // 列印視窗會擋住畫面，先讓上面的提示出現
    fr.contentWindow.focus(); fr.contentWindow.print(); return true;
  } catch(err){
    console.error('[exportPDFVector]',err); const msg=err&&err.message?err.message:String(err); pdfDiagFailure(err,diagDoc,diagNav,{mode:'vector',prep:diagPrep,pages:diagPages,streaming:true}); cleanupVectorPrintFrame(); window.__lastPdfError={mode:'vector',message:msg,at:Date.now(),diagnosticId:lastPdfDiagnostic?.id||''}; toast(TT(`向量 PDF 準備失敗，未開啟列印視窗：${msg}`,`Vector PDF preparation failed; no print dialog was opened: ${msg}`),7000); setTimeout(()=>showPdfDiagnosticDialog(msg),0); return false;
  } finally {
    if (oldCounterHook) { try { overridePdfCounterStateBefore(oldCounterHook); } catch(_){} }
    try { delete window.__cp177PdfPageBlocks; } catch(_){ window.__cp177PdfPageBlocks=null; }
    setPdfFrozenCounterLabels(oldFrozenLabels); window.__cp177PdfExportBusy=false;
    if (exportZoomToken) restoreViewZoomAfterLayout(exportZoomToken);
    if (!parentReset){ setPrintLayout(false); try { if (inPaperMode()) paginatePaper(); } catch(_){} }
  }
}
