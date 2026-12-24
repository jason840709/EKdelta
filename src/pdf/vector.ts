import { APP_VERSION } from '../core/app-info.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, editor, settings } from '../core/state.ts';
import { thesisLayout, thesisSettingsBlock } from '../core/thesis-settings.ts';
import { settleNow } from '../editor/offscreen.ts';
import { markImgBroken, markImgOK, resolveImgFromFolder } from '../images/resolve.ts';
import {
  TW_THESIS2_PRINT,
  TW_THESIS_DIGITAL,
  TW_THESIS_PRINT,
  mmPx,
  paperGeom,
  printLayout,
} from '../layout/geometry.ts';
import {
  paperCssPageSize,
  paperPageHeightMM,
  paperPageHeightPt,
  paperPageWidthMM,
  paperPageWidthPt,
} from '../layout/page-size.ts';
import { restoreViewZoomAfterLayout, suspendViewZoomForLayout } from '../layout/zoom.ts';
import { downloadBlob, raf2 } from './common.ts';
import {
  buildPdfCounterLabelMap,
  buildPdfPageBundle,
  pdfFrozenCounterLabels,
  pdfNavSourcePage,
  pdfNavTargetPage,
  setPDF_MISSING_IMAGE_SVG,
  setPdfFrozenCounterLabels,
  setVectorImagePlaceholder,
} from './page-clone.ts';
import { resumeAll } from '../editor/offscreen.ts';
import { showModal } from '../widgets/modal.ts';

/* ============================================================
   CP89 — 正式 PDF 改為「固定頁框的原生向量列印」。
   不能把 foreignObject／canvas 的像素頁宣稱成一般文字 PDF：那條路雖然
   外觀穩定，但每頁只是一張 JPEG，文字不可搜尋、選取，放大也會鋸齒。

   新正式路徑沿用既有 paginatePaper() 的頁面決策與 page-local clone：
   每頁建立固定 210×297mm、overflow:hidden 的真實 HTML 頁框；內容區塊
   使用畫面量測後的絕對座標，頁碼／頁首頁尾沿用 raster renderer 的逐頁
   幾何，再交給瀏覽器原生列印／另存 PDF。因為沒有 SVG→Canvas→JPEG，
   文字、CSS 線條、KaTeX glyph 會由列印引擎保留為向量／可搜尋內容；圖片
   仍按原始點陣或 SVG 嵌入。舊 raster 產生器保留為明示相容備援。
   ============================================================ */
export let vectorPrintFrame = null, vectorPrintCleanupTimer = 0;
export function twthesisChineseDigitalTransparentPdf(){
  return document.body.classList.contains('twthesis-thesis') &&
         !document.body.classList.contains('twthesis-en-thesis') &&
         !document.body.classList.contains('twthesis-print');
}
export function vectorPdfRootClasses(){
  return `PRT papermode${settings.paperNum !== false ? ' papernum' : ''}` +
    `${document.body.classList.contains('twthesis-thesis') ? ' twthesis-thesis' : ''}` +
    `${document.body.classList.contains('twthesis-en-thesis') ? ' twthesis-en-thesis' : ''}` +
    `${document.body.classList.contains('twthesis-digital-compact') ? ' twthesis-digital-compact' : ''}` +
    `${document.body.classList.contains('twthesis-digital-book') ? ' twthesis-digital-book' : ''}` +
    `${document.body.classList.contains('twthesis2-thesis') ? ' twthesis2-thesis' : ''}` +
    `${document.body.classList.contains('twthesis-print') ? ' twthesis-print' : ''}` +
    `${document.body.classList.contains('twthesis2-print') ? ' twthesis2-print' : ''}`;
}
/* 本函式刻意逐常數鏡射 renderPageJpeg() 的 page chrome；t49 以代表頁
   比較兩條路的 left／folio／running-head 幾何，避免日後只改其中一端。 */
export function vectorPdfPageLayout(meta, n, mmv){
  const twthesisEnglish = document.body.classList.contains('twthesis-en-thesis');
  const chineseTwThesis = document.body.classList.contains('twthesis-thesis') && !twthesisEnglish;
  const oldTwThesisPrint = document.body.classList.contains('twthesis-print') && chineseTwThesis;
  const chineseDigital = chineseTwThesis && !document.body.classList.contains('twthesis-print');
  const chineseDigitalBook = chineseDigital && document.body.classList.contains('twthesis-digital-book');
  const englishPrint = twthesisEnglish && document.body.classList.contains('twthesis-print');
  const twthesis2Thesis = document.body.classList.contains('twthesis2-thesis');
  const twthesis2Print = twthesis2Thesis && document.body.classList.contains('twthesis2-print');
  const printBook = oldTwThesisPrint || englishPrint || twthesis2Print;
  const centeredSheet = !!(meta && (meta.style === 'none' || meta.style === 'approval' ||
                                    meta.style === 'blank' || meta.style === 'empty'));
  const pageGeom = twthesis2Print ? TW_THESIS2_PRINT : TW_THESIS_PRINT;
  const left = printBook
    ? (centeredSheet ? pageGeom.center * mmv
       : (meta && meta.side === 'even' ? pageGeom.outer : pageGeom.inner) * mmv)
    : (twthesis2Thesis ? TW_THESIS2_PRINT.center : 27) * mmv;
  const lbl = (meta == null)
    ? String((document.querySelectorAll('#paper-bg .sheet')[n] as HTMLElement)?.dataset.n ?? (n + 1))
    : String(meta.n ?? '');
  const folioNumerals = englishPrint ? 'lining-nums tabular-nums' : 'oldstyle-nums';
  const runningHeadNumericCss = englishPrint
    ? "font-variant-numeric:lining-nums proportional-nums;font-feature-settings:'lnum' 1,'onum' 0;"
    : 'font-variant-numeric:oldstyle-nums;';
  let chrome = '';
  if ((oldTwThesisPrint || englishPrint) && meta){
    /* CP132:正文前（含審定書）不論紙本奇偶，一律頁底置中；正文才沿用外側 folio。 */
    if (meta.front && lbl){
      chrome = `<div style="position:absolute;left:0;right:0;bottom:${10 * mmv}px;` +
        `text-align:center;font:400 12pt/1 var(--twthesis-font,serif);font-variant-numeric:lining-nums tabular-nums;color:#1a1a1a">${lbl}</div>`;
    } else if ((meta.style === 'plain' || meta.style === 'headings') && lbl){
      const sideCss = meta.side === 'even'
        ? `left:${TW_THESIS_PRINT.outer * mmv}px;text-align:left`
        : `right:${TW_THESIS_PRINT.outer * mmv}px;text-align:right`;
      chrome = `<div style="position:absolute;${sideCss};bottom:${26.3 * mmv}px;` +
        `font:400 12pt/1 var(--twthesis-font,serif);font-variant-numeric:${folioNumerals};` +
        `color:#1a1a1a">${lbl}</div>`;
    }
    if ((oldTwThesisPrint || englishPrint) && meta.style === 'headings'){
      const hl = (meta.side === 'even' ? TW_THESIS_PRINT.outer : TW_THESIS_PRINT.inner) * mmv;
      const ta = meta.side === 'even' ? 'left' : 'right';
      chrome += `<div style="position:absolute;top:${24.75 * mmv}px;left:${hl}px;` +
        `width:${TW_THESIS_PRINT.width * mmv}px;height:${6.4 * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:italic 400 10.95pt/${8.2 * mmv}px var(--twthesis-font,serif);` +
        `${runningHeadNumericCss}color:#1a1a1a;white-space:nowrap;` +
        `overflow:hidden;text-align:${ta}">${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (chineseDigitalBook && meta){
    /* CP133:只有電子版 2 共用 Print 的 semantic page style／running mark。 */
    if ((meta.style === 'plain' || meta.style === 'headings' || meta.style === 'approval') && lbl){
      const nums = meta.front ? 'lining-nums tabular-nums' : 'oldstyle-nums';
      chrome = `<div style="position:absolute;left:0;right:0;bottom:${TW_THESIS_DIGITAL.folioBottom * mmv}px;` +
        `text-align:center;font:400 12pt/1 var(--twthesis-font,serif);` +
        `font-variant-numeric:${nums};color:#1a1a1a">${lbl}</div>`;
    }
    if (meta.style === 'headings'){
      const ta = meta.side === 'even' ? 'left' : 'right';
      chrome += `<div style="position:absolute;top:${TW_THESIS_DIGITAL.headTop * mmv}px;` +
        `left:${TW_THESIS_DIGITAL.left * mmv}px;width:${TW_THESIS_DIGITAL.width * mmv}px;` +
        `height:${TW_THESIS_DIGITAL.headHeight * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:italic 400 10.95pt/${8.2 * mmv}px var(--twthesis-font,serif);` +
        `font-variant-numeric:oldstyle-nums;color:#1a1a1a;white-space:nowrap;` +
        `overflow:hidden;text-align:${ta}">${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (twthesis2Thesis && meta){
    if (meta.style === 'plain' || meta.style === 'headings'){
      const lineLeftMm = twthesis2Print
        ? (meta.side === 'even' ? TW_THESIS2_PRINT.outer : TW_THESIS2_PRINT.inner)
        : TW_THESIS2_PRINT.center;
      chrome += `<div style="position:absolute;left:${lineLeftMm * mmv}px;` +
        `top:${TW_THESIS2_PRINT.footerLine * mmv}px;width:${TW_THESIS2_PRINT.width * mmv}px;height:.4pt;` +
        `background:#1a1a1a"></div>`;
      if (lbl){
        chrome += `<div style="position:absolute;left:0;right:0;bottom:${TW_THESIS2_PRINT.folioBottom * mmv}px;` +
          `text-align:center;font:400 ${TW_THESIS2_PRINT.bodyPt}pt/1 var(--twthesis-font,serif);` +
          `font-variant-numeric:oldstyle-nums;color:#111">${lbl}</div>`;
      }
    }
    if (twthesis2Print && meta.style === 'headings'){
      const hl = (meta.side === 'even' ? TW_THESIS2_PRINT.outer : TW_THESIS2_PRINT.inner) * mmv;
      const ta = meta.side === 'even' ? 'left' : 'right';
      chrome += `<div style="position:absolute;top:${TW_THESIS2_PRINT.headTop * mmv}px;left:${hl}px;` +
        `width:${TW_THESIS2_PRINT.width * mmv}px;height:${(TW_THESIS2_PRINT.headLine-TW_THESIS2_PRINT.headTop) * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:normal 400 ${TW_THESIS2_PRINT.bodyPt}pt/${(TW_THESIS2_PRINT.headLine-TW_THESIS2_PRINT.headTop) * mmv}px var(--twthesis-font,serif);` +
        `color:#111;white-space:nowrap;overflow:hidden;text-align:${ta}">` +
        `${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (lbl){
    chrome = `<div style="position:absolute;left:0;right:0;bottom:${10 * mmv}px;` +
      `text-align:center;font:700 10.5px Georgia,'EKdelta Book',serif;color:#3c3c3c">${lbl}</div>`;
  }
  return { left, chrome };
}

export async function waitPdfImageReady(im, timeoutMs = 15000){
  if (!im) return false;
  const decoded = async () => {
    if (!im.complete || !(im.naturalWidth > 0)) return false;
    try { if (im.decode) await im.decode(); } catch(_){ }
    return !!(im.complete && im.naturalWidth > 0);
  };
  if (im.complete) return decoded();
  let timer = 0;
  const loaded = await new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      clearTimeout(timer);
      im.removeEventListener('load', onLoad);
      im.removeEventListener('error', onError);
      resolve(ok);
    };
    const onLoad = () => finish(true), onError = () => finish(false);
    im.addEventListener('load', onLoad, { once:true });
    im.addEventListener('error', onError, { once:true });
    timer = setTimeout(() => finish(false), timeoutMs);
  });
  return loaded ? decoded() : false;
}

/* CP104:圖片尺寸必須在 paginatePaper() 前穩定。舊路徑在 lazy/decode 尚未完成時
   先分頁，圖片稍後才取得真實高度；分頁幾何、page-local clone 與疊繪 jobs 因而
   可能分屬不同版面快照。此處先把所有圖片切 eager、嘗試資料夾復原並等待 decode，
   再由兩條 PDF 路徑共同重分頁。
   quiet＝呼叫的人確定剛才沒有改動文件；這時只要圖片原本就都載好了，版面已經是最後的樣子，不必再等兩格畫面。 */
export async function preparePdfSourceImages(quiet = false){
  /* 從筆記模式直接列印長文件：遠處段落還帶著筆記版面的固定高度。論文畫面不理會它，但複製到列印文件就會生效，
     把超過那個高度的文字裁掉。三條 PDF 路徑都先經過這裡，複製之前先拿掉。 */
  resumeAll();
  const imgs = [...editor.querySelectorAll('img')];
  const settled = quiet && imgs.every(im => im.complete && im.naturalWidth > 0);
  const rows = await Promise.all(imgs.map(async (im, index) => {
    im.setAttribute('loading', 'eager');
    im.setAttribute('decoding', 'sync');
    if (!im.complete || !(im.naturalWidth > 0)){
      try {
        delete im.dataset.folderTried;
        await resolveImgFromFolder(im);
      } catch(_){ }
    }
    const ready = await waitPdfImageReady(im);
    const src = im.dataset.osrc || im.getAttribute('src') || '';
    const local = !!src && !/^(https?:|data:|blob:)/i.test(src);
    if (ready) markImgOK(im); else if (local) markImgBroken(im);
    const cs = getComputedStyle(im), r = im.getBoundingClientRect();
    const visible = cs.display !== 'none' && cs.visibility !== 'hidden';
    return { index, ready, local, measurable: !visible || (r.width >= 1 && r.height >= 1) };
  }));
  if (!settled) await raf2();
  return {
    total: rows.length,
    ready: rows.filter(x => x.ready).length,
    unresolved: rows.filter(x => !x.ready).length,
    unresolvedLocal: rows.filter(x => !x.ready && x.local).length,
    zeroGeometry: rows.filter(x => !x.measurable).length,
    rows
  };
}
export function collectPdfNavLinks(metas, wPt, hPt){
  const vzToken = suspendViewZoomForLayout();
  try {
  const mmv = mmPx(), pageW = paperPageWidthMM() * mmv, pageH = paperPageHeightMM() * mmv;
  const pageCount = Math.max(1, (metas && metas.length) || $('#paper-bg')?.children.length || 1);
  const WPT = +(wPt || paperPageWidthPt()), HPT = +(hPt || paperPageHeightPt());
  const sx = WPT / pageW, sy = HPT / pageH;
  const edRect = editor.getBoundingClientRect();
  const targets = {};
  for (const el of editor.querySelectorAll('[data-twthesis-nav-target][data-twthesis-nav-index][id^="ty-twthesis-"]')){
    const id = el.id;
    if (!id || targets[id]) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width >= 0 && r.height >= 0)) continue;
    const page = pdfNavTargetPage(el, edRect, pageH, pageCount);
    const layout = vectorPdfPageLayout((metas || [])[page], page, mmv);
    const localY = r.top - edRect.top - page * pageH;
    targets[id] = {
      id, page,
      kind: (el as HTMLElement).dataset.twthesisNavTarget || '',
      index: +((el as HTMLElement).dataset.twthesisNavIndex || 0),
      x: Math.max(0, Math.min(WPT, (layout.left + r.left - edRect.left) * sx)),
      top: Math.max(0, Math.min(HPT, HPT - Math.max(0, localY - 8) * sy))
    };
  }
  const links = [];
  for (const a of editor.querySelectorAll('a.twthesis-nav-link[href^="#ty-twthesis-"]')){
    const raw = (a.getAttribute('href') || '').slice(1);
    let id = raw;
    try { id = decodeURIComponent(raw); } catch(_){ }
    const dest = targets[id];
    if (!dest) continue;
    const r = a.getBoundingClientRect();
    if (!(r.width > .25 && r.height > .25)) continue;
    const sourcePage = pdfNavSourcePage(a, edRect, pageH, pageCount);
    const layout = vectorPdfPageLayout((metas || [])[sourcePage], sourcePage, mmv);
    const x = layout.left + r.left - edRect.left;
    const y = r.top - edRect.top - sourcePage * pageH;
    const x1 = Math.max(0, Math.min(WPT, x * sx));
    const x2 = Math.max(0, Math.min(WPT, (x + r.width) * sx));
    const y1 = Math.max(0, Math.min(HPT, HPT - (y + r.height) * sy));
    const y2 = Math.max(0, Math.min(HPT, HPT - y * sy));
    if (x2 - x1 < .25 || y2 - y1 < .25) continue;
    links.push({
      id, sourcePage, targetPage:dest.page,
      kind:(a as HTMLElement).dataset.twthesisNavKind || dest.kind || '',
      index:+((a as HTMLElement).dataset.twthesisNavIndex || 0),
      rect:[x1, y1, x2, y2],
      dest:[dest.x, dest.top],
      label:(a.getAttribute('aria-label') || a.textContent || '').trim()
    });
  }
  return { v:1, pages:pageCount, widthPx:pageW, heightPx:pageH,
           widthPt:WPT, heightPt:HPT, targets:Object.values(targets), links };
  } finally { restoreViewZoomAfterLayout(vzToken); }
}
/* CP126-DIAG1:PDF 診斷層。這一版刻意不帶入 CP127/CP128/CP129 的分頁／clone 改寫；
   視覺輸出仍是原始 CP126。內部目錄連結屬於附加功能，失敗時只警告，不得讓正文 PDF 完全無法輸出。 */
export const PDF_DIAG_BUILD = 'EKDELTA-2.0.4';
export let lastPdfDiagnostic = null, pdfDiagnosticSequence = 0;
export function pdfDiagTry(fn, fallback=null){ try { return fn(); } catch(_){ return fallback; } }
export function pdfDiagRect(el){
  if (!el || !el.getBoundingClientRect) return null;
  const r = el.getBoundingClientRect();
  return { left:+r.left.toFixed(3), top:+r.top.toFixed(3), width:+r.width.toFixed(3), height:+r.height.toFixed(3),
           right:+r.right.toFixed(3), bottom:+r.bottom.toFixed(3) };
}
export function pdfDiagNavSnapshot(root){
  const all = root ? [...root.querySelectorAll('a.twthesis-nav-link')] : [];
  const qualified = all.filter(a => (a.getAttribute('href') || '').startsWith('#ty-twthesis-'));
  return { allAnchors:all.length, qualifiedHashLinks:qualified.length,
    documentURL:root?.URL || root?.ownerDocument?.URL || '', baseURI:root?.baseURI || root?.ownerDocument?.baseURI || '',
    samples:all.slice(0, 120).map(a => ({ kind:a.dataset.twthesisNavKind || '', index:+(a.dataset.twthesisNavIndex || 0),
      rawHref:a.getAttribute('href'), resolvedHref:a.href || '', hash:pdfDiagTry(() => new URL(a.href || '', a.baseURI || undefined).hash, ''),
      page:+(a.closest('.vpdf-page')?.dataset.pdfPage || 0), label:(a.getAttribute('aria-label') || a.textContent || '').trim(),
      outerHTML:(a.outerHTML || '').slice(0, 800), rect:pdfDiagRect(a) })) };
}
export function pdfDiagMissingImages(){
  return [...editor.querySelectorAll('img')].filter(im => !im.complete || !(im.naturalWidth > 0)).map((im, index) => ({
    index, src:im.dataset.osrc || im.getAttribute('src') || '', alt:im.getAttribute('alt') || '',
    complete:!!im.complete, naturalWidth:+(im.naturalWidth || 0), naturalHeight:+(im.naturalHeight || 0), rect:pdfDiagRect(im)
  })).slice(0, 400);
}
export function pdfDiagLiveSnapshot(mode='manual', phase='snapshot'){
  settleNow();   // 剛開檔時遠處段落的高度還是估計值，報告要記真正的
  const bg = $('#paper-bg'), sheets = bg ? [...bg.children] : [];
  const liveNav = pdfDiagNavSnapshot(editor);
  const liveTargets = [...editor.querySelectorAll('[data-twthesis-nav-target][id^="ty-twthesis-"]')];
  const imgs = [...editor.querySelectorAll('img')], missing = pdfDiagMissingImages();
  const G = pdfDiagTry(() => paperGeom(), null);
  return {
    schema:'ekdeta-html-pdf-diagnostic/v1', build:PDF_DIAG_BUILD, appVersion:APP_VERSION,
    id:`pdfdiag-${Date.now()}-${++pdfDiagnosticSequence}`, createdAt:new Date().toISOString(), mode, phase,
    browser:{ userAgent:navigator.userAgent, vendor:navigator.vendor || '', platform:navigator.platform || '',
      language:navigator.language || '', languages:[...(navigator.languages || [])], devicePixelRatio:window.devicePixelRatio || 1,
      features:{ breakAfterPage:pdfDiagTry(() => CSS.supports('break-after','page'), null),
        pageBreakAfter:pdfDiagTry(() => CSS.supports('page-break-after','always'), null),
        visualViewport:!!window.visualViewport, fontsAPI:!!document.fonts, fileSystemAccess:!!window.showDirectoryPicker } },
    viewport:{ innerWidth:window.innerWidth, innerHeight:window.innerHeight,
      visualScale:window.visualViewport ? window.visualViewport.scale : null,
      visualWidth:window.visualViewport ? window.visualViewport.width : null,
      visualHeight:window.visualViewport ? window.visualViewport.height : null },
    file:{ name:activeFile()?.name || '', markdownLength:(activeFile()?.content || '').length },
    settings:{ theme:settings.theme, dark:!!settings.dark, twthesisPrint:!!settings.twthesisPrint, twthesisDigitalStyle:settings.twthesisDigitalStyle, twthesis2Print:!!settings.twthesis2Print,
      thesisIndentZh:settings.thesisIndentZh, thesisIndentEn:settings.thesisIndentEn, ...(thesisSettingsBlock() ? { document:thesisLayout() } : {}),
      paperNum:!!settings.paperNum, paperFillPages:!!settings.paperFillPages, viewZoom:settings.viewZoom ?? null,
      fontZoom:settings.fontZoom ?? null, twthesisFontZoom:settings.twthesisFontZoom ?? null, twthesis2FontZoom:settings.twthesis2FontZoom ?? null },
    layout:{ printLayout:!!printLayout, mmPx:pdfDiagTry(() => mmPx(), null), paperGeom:G,
      editorRect:pdfDiagRect(editor), editorScrollHeight:editor.scrollHeight, paperBgRect:pdfDiagRect(bg), pageCount:sheets.length },
    counts:{ blocks:editor.children.length, headings:editor.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      images:imgs.length, loadedImages:imgs.length-missing.length, missingImages:missing.length,
      allLiveNavAnchors:liveNav.allAnchors, liveNavLinks:liveNav.qualifiedHashLinks, liveNavTargets:liveTargets.length },
    missingImages:missing, liveNavigation:liveNav,
    navSample:liveNav.samples,
    pages:sheets.slice(0, 400).map((sheet, i) => ({ page:i+1, n:sheet.dataset.n || '', side:sheet.dataset.side || '',
      style:sheet.dataset.style || '', mark:sheet.dataset.mark || '', rect:pdfDiagRect(sheet) })),
    events:[]
  };
}
export function pdfDiagStart(mode){
  lastPdfDiagnostic = pdfDiagLiveSnapshot(mode, 'start');
  window.__lastPdfDiagnostic = lastPdfDiagnostic;
  return lastPdfDiagnostic;
}
export function pdfDiagRecord(phase, details: any={}){
  if (!lastPdfDiagnostic) pdfDiagStart(details.mode || 'manual');
  lastPdfDiagnostic.phase = phase;
  lastPdfDiagnostic.events.push({ at:new Date().toISOString(), phase, ...details });
  window.__lastPdfDiagnostic = lastPdfDiagnostic;
  return lastPdfDiagnostic;
}
export function pdfDiagPrintSnapshot(doc, expectedNav){
  if (!doc) return null;
  const secs = [...doc.querySelectorAll('.vpdf-page')];
  const rows = secs.slice(0, 400).map((sec, i) => {
    const source = sec.querySelector('.vpdf-content > #editor');
    const imgs = source ? [...source.querySelectorAll('img[data-pdf-page-image="1"]')] : [];
    return { page:i+1, expectedBlocks:+(sec.dataset.pdfBlocks || 0), actualBlocks:source ? source.children.length : -1,
      expectedText:+(sec.dataset.pdfText || 0), actualText:source ? (source.textContent || '').trim().length : -1,
      expectedImages:+(sec.dataset.pdfImages || 0), actualImages:imgs.length,
      unloadedImages:imgs.filter(im => !im.complete || !(im.naturalWidth > 0)).length,
      expectedExtra:+(sec.dataset.pdfExtra || 0), actualExtra:sec.querySelector('.vpdf-extra') ? 1 : 0 };
  });
  const exp = expectedNav && Array.isArray(expectedNav.links) ? expectedNav.links : [];
  const nav = pdfDiagNavSnapshot(doc);
  const targets = [...doc.querySelectorAll('[id^="ty-twthesis-"]')];
  return { sections:secs.length, document:{ URL:doc.URL || '', baseURI:doc.baseURI || '', readyState:doc.readyState || '' }, rows,
    nav:{ expectedLinks:exp.length, actualLinks:nav.qualifiedHashLinks, allAnchors:nav.allAnchors,
      expectedTargets:expectedNav && Array.isArray(expectedNav.targets) ? expectedNav.targets.length : 0,
      actualTargets:targets.length, actualSample:nav.samples } };
}
export function pdfDiagFailure(err, doc=null, expectedNav=null, details: any={}){
  if (!lastPdfDiagnostic) pdfDiagStart(details.mode || 'unknown');
  const msg = err && err.message ? err.message : String(err);
  lastPdfDiagnostic.phase = 'failed';
  lastPdfDiagnostic.error = { message:msg, name:err?.name || '', stack:err?.stack || '',
    issues:Array.isArray(err?.pdfIssues) ? err.pdfIssues.slice(0, 400) : [] };
  lastPdfDiagnostic.failureDetails = details;
  lastPdfDiagnostic.printDocument = pdfDiagTry(() => pdfDiagPrintSnapshot(doc, expectedNav), null);
  lastPdfDiagnostic.events.push({ at:new Date().toISOString(), phase:'failed', message:msg });
  window.__lastPdfDiagnostic = lastPdfDiagnostic;
  return lastPdfDiagnostic;
}
export function pdfDiagnosticFilename(){
  const base = (activeFile()?.name || 'document').replace(/\.(md|markdown|txt)$/i, '');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${base}-PDF診斷-${stamp}.json`;
}
export function downloadPdfDiagnosticReport(){
  if (!lastPdfDiagnostic) lastPdfDiagnostic = pdfDiagLiveSnapshot('manual', 'manual-snapshot');
  window.__lastPdfDiagnostic = lastPdfDiagnostic;
  downloadBlob(pdfDiagnosticFilename(), new Blob([JSON.stringify(lastPdfDiagnostic, null, 2)], { type:'application/json;charset=utf-8' }));
  toast(TT('已下載 PDF 診斷報告','PDF diagnostic report downloaded'));
}
export async function copyPdfDiagnosticSummary(){
  if (!lastPdfDiagnostic) lastPdfDiagnostic = pdfDiagLiveSnapshot('manual', 'manual-snapshot');
  const d = lastPdfDiagnostic, e = d.error?.message || 'none';
  const text = [`build=${d.build}`,`version=${d.appVersion}`,`mode=${d.mode}`,`phase=${d.phase}`,
    `browser=${d.browser?.userAgent || ''}`,`pages=${d.layout?.pageCount ?? ''}`,
    `liveNav=${d.counts?.liveNavLinks ?? ''}`,`missingImages=${d.counts?.missingImages ?? ''}`,`error=${e}`].join('\n');
  try { await navigator.clipboard.writeText(text); toast(TT('已複製診斷摘要','Diagnostic summary copied')); }
  catch(_){ toast(TT('瀏覽器不允許自動複製，請下載 JSON 報告','Clipboard unavailable; download the JSON report')); }
}
export function showPdfDiagnosticDialog(message=''){
  if (!lastPdfDiagnostic) lastPdfDiagnostic = pdfDiagLiveSnapshot('manual', 'manual-snapshot');
  const d=lastPdfDiagnostic;
  const warnEvent=[...(d.events || [])].reverse().find(e => Array.isArray(e.checked?.navIssues) && e.checked.navIssues.length);
  const err=message || d.error?.message || (warnEvent
    ? TT(`PDF 正文已繼續輸出，但記錄到 ${warnEvent.checked.navIssues.length} 項目錄跳轉差異；請下載 JSON 供後續分析。`,
         `The PDF body continued to print, but ${warnEvent.checked.navIssues.length} navigation issue(s) were recorded. Download the JSON for analysis.`)
    : TT('目前沒有 PDF 失敗紀錄；可下載當前版面快照。','No PDF failure recorded; you can download the current layout snapshot.'));
  document.body.classList.add('pdf-diag-open');
  /* 1.2.8：給使用者看的是一句結論與兩個按鈕；建置代號與原始 JSON 收進「詳細內容」，回報問題時才需要。 */
  showModal(`<h2>${TT('PDF 匯出診斷','PDF Export Diagnostics')}</h2>` +
    `<p class="ekd-dlg-text">${escapeHtml(err)}</p>` +
    `<div class="ekd-dlg-actions start">` +
    `<button id="pdf-diag-download" class="ekd-btn" type="button">${TT('下載診斷報告（.json）','Download report (.json)')}</button>` +
    `<button id="pdf-diag-copy" class="ekd-btn" type="button">${TT('複製摘要','Copy summary')}</button></div>` +
    `<details class="ekd-dlg-more"><summary>${TT('詳細內容','Details')}</summary>` +
    `<p class="ekd-dlg-meta">${escapeHtml(`Build ${d.build} · ${d.mode} · ${d.phase} · ${d.layout?.pageCount ?? 0} pages`)}</p>` +
    `<pre class="ekd-dlg-pre">${escapeHtml(JSON.stringify({error:d.error || null,counts:d.counts,layout:d.layout,printDocument:d.printDocument ? {sections:d.printDocument.sections,nav:d.printDocument.nav} : null},null,2))}</pre></details>`);
  $('#pdf-diag-download').onclick = downloadPdfDiagnosticReport;
  $('#pdf-diag-copy').onclick = copyPdfDiagnosticSummary;
}
export function showLastPdfDiagnostic(){ showPdfDiagnosticDialog(); }

function groupBy(list, key){
  const out = new Map();
  for (const x of list){ const k = key(x), same = out.get(k); if (same) same.push(x); else out.set(k, [x]); }
  return out;
}
export function validateVectorPrintLinks(doc, expected){
  const bad = [], actual = [...doc.querySelectorAll('a.twthesis-nav-link[href^="#ty-twthesis-"]')];
  const exp = expected && Array.isArray(expected.links) ? expected.links : [];
  if (actual.length !== exp.length) bad.push(`目錄連結 ${actual.length}/${exp.length}`);
  /* 先把來源與目的地各走訪一次、照編號分好，不必每一個連結都把整份文件重找一遍 */
  const sources = groupBy(actual, a => `${a.dataset.twthesisNavKind}|${+(a.dataset.twthesisNavIndex || -1)}`);
  const places = groupBy(exp.length ? [...doc.querySelectorAll('[id]')] : [], x => x.id);
  exp.forEach(row => {
    const matches = sources.get(`${row.kind}|${row.index}`) || [];
    if (matches.length !== 1){ bad.push(`${row.kind}[${row.index}] 來源 ${matches.length}/1`); return; }
    const a = matches[0];
    const src = +(a.closest('.vpdf-page')?.dataset.pdfPage || 0) - 1;
    if (src !== row.sourcePage) bad.push(`${row.kind}[${row.index}] 來源頁 ${src + 1}/${row.sourcePage + 1}`);
    const ts = places.get(row.id) || [];
    if (ts.length !== 1){ bad.push(`${row.id} 目的地 ${ts.length}/1`); return; }
    const dst = +(ts[0].closest('.vpdf-page')?.dataset.pdfPage || 0) - 1;
    if (dst !== row.targetPage) bad.push(`${row.id} 目的頁 ${dst + 1}/${row.targetPage + 1}`);
    if (a.getAttribute('href') !== '#' + row.id) bad.push(`${row.id} href 不一致`);
  });
  const result = { ok:bad.length === 0, links:actual.length, targets:exp.length, issues:bad };
  window.__lastPdfNavValidation = result;
  return result;
}

export function vectorPrintPageHTML(pageIndex, meta){
  const mmv = mmPx(), W = paperPageWidthMM() * mmv, H = paperPageHeightMM() * mmv;
  const bundle = buildPdfPageBundle(pageIndex, [], 'vector');
  const layout = vectorPdfPageLayout(meta, pageIndex, mmv);
  const extra = bundle.extra ? `<div class="vpdf-extra">${bundle.extra}</div>` : '';
  const pageBg = twthesisChineseDigitalTransparentPdf() ? 'transparent' : '#fff';
  return `<section class="vpdf-page" data-pdf-page="${pageIndex + 1}" ` +
    `data-pdf-blocks="${bundle.blockCount}" data-pdf-text="${bundle.textLen}" ` +
    `data-pdf-images="${bundle.imageCount}" data-pdf-extra="${bundle.extra ? 1 : 0}">` +
    `<div class="${vectorPdfRootClasses()}" style="width:${W}px;height:${H}px;` +
    `position:relative;overflow:hidden;background:${pageBg};margin:0;padding:0">` +
    `<div class="vpdf-content" style="position:absolute;left:${layout.left}px;top:0">${bundle.html}${extra}</div>` +
    layout.chrome + `</div></section>`;
}
/* 列印文件的頁框：一個 .vpdf-page 就是一張紙。最後兩行是 Safari 需要的（Chrome 印出來不變）：
   App 的 body 是 flex，Safari 遇到 flex 就不理會強制換頁；297mm 是 1122.52px，比它的一頁（1122px）高，
   每頁多出來的會累積到最後多一頁；目錄跨頁的複本它也會再推一次，要用 contain 擋住。 */
export function vectorPrintFrameCSS(printBg){
  const height = paperPageHeightMM() * 96 / 25.4;
  return `@page{size:${paperCssPageSize()};margin:0}html,body{margin:0!important;padding:0!important;width:auto!important;height:auto!important;background:${printBg}!important;overflow:visible!important}` +
    `body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}` +
    `.vpdf-page{position:relative;width:${paperPageWidthMM()}mm;height:${paperPageHeightMM()}mm;margin:0;overflow:hidden;break-after:page;page-break-after:always;background:${printBg}}` +
    `.vpdf-page:last-child{break-after:auto;page-break-after:auto}` +
    `html,body{display:block!important}.vpdf-page{contain:strict;height:${Math.floor(height)}px}`;
}
export function buildVectorPrintHTML(pages, metas, css){
  const vzToken = suspendViewZoomForLayout();
  const oldFrozen = pdfFrozenCounterLabels;
  try {
  setPdfFrozenCounterLabels(buildPdfCounterLabelMap());
  const title = escapeHtml((activeFile()?.name || 'document').replace(/\.(md|markdown|txt)$/i, ''));
  const transparent = twthesisChineseDigitalTransparentPdf();
  const printBg = transparent ? 'transparent' : '#fff';
  const body = Array.from({ length: pages }, (_, n) => vectorPrintPageHTML(n, metas[n])).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
    `<style>${css.replace(/<\/style>/gi, '')}\n${vectorPrintFrameCSS(printBg)}</style></head><body>${body}</body></html>`;
  } finally {
    setPdfFrozenCounterLabels(oldFrozen);
    restoreViewZoomAfterLayout(vzToken);
  }
}
/* 列印文件接在畫面外，螢幕上看不到，印的時候瀏覽器又會用列印的尺寸重新排版一次；
   所以平常不必排內文，只排頁碼與頁首。這條只在螢幕上有效，列印時完全不存在，也不寫進文件內容。
   需要量位置的地方（診斷報告的目錄連結）照常量得到，瀏覽器會只排那幾頁。 */
export function restVectorPrintContent(doc){
  try {
    const sheet = new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync('@media screen{.vpdf-content{content-visibility:hidden}}');
    doc.adoptedStyleSheets = [sheet];
  } catch(_){ }   // 不支援的瀏覽器照舊整份排版，結果相同
}
/* 印出來要用到的字型：內文和畫面上那一份逐字相同，畫面用到哪些就載入哪些；
   頁碼與頁首由這裡的排版自己帶出來。等的是每一個字型各自載入完成。 */
async function loadVectorPrintFonts(doc){
  const name = f => [f.family, f.weight, f.style, f.stretch, f.unicodeRange].join('|');
  const used = new Set([...document.fonts].filter(f => f.status !== 'unloaded').map(name));
  void doc.body.offsetHeight;
  await Promise.all([...doc.fonts].filter(f => f.status !== 'unloaded' || used.has(name(f))).map(f => f.load().catch(() => null)));
}
export async function waitVectorPrintReady(doc){
  const timeout = ms => new Promise(r => setTimeout(r, ms));
  try {
    if (doc.fonts) await Promise.race([loadVectorPrintFonts(doc), timeout(30000)]);
  } catch(_){ }
  const imgs = [...doc.images];
  let placeholders = 0;
  await Promise.all(imgs.map(async im => {
    let ok = await Promise.race([waitPdfImageReady(im, 15000), timeout(15500).then(() => false)]);
    if (!ok){
      setVectorImagePlaceholder(im);
      placeholders++;
      ok = await waitPdfImageReady(im, 5000);
    }
    if (!ok) throw new Error('向量頁面圖片與佔位圖皆無法解碼');
  }));
  return { images: imgs.length, placeholders };
}

/* CP104:不再只問「整份至少某一頁有字」。每一頁都攜帶來源端 manifest，
   iframe 建好後逐頁比對 block 數、文字長度、該頁相交圖片數與額外表頭層；
   任一頁不一致或圖片未完成解碼即拒絕開列印視窗。 */
export function validateVectorPrintDocument(doc, pages, expectedNav){
  const secs = [...doc.querySelectorAll('.vpdf-page')];
  const bad = [];
  if (secs.length !== pages)
    bad.push(`區段數 ${secs.length}/${pages}`);
  secs.forEach((sec, i) => {
    const pageNo = i + 1;
    const source = sec.querySelector('.vpdf-content > #editor');
    const expBlocks = +(sec.dataset.pdfBlocks || 0);
    const expText = +(sec.dataset.pdfText || 0);
    const expImages = +(sec.dataset.pdfImages || 0);
    const expExtra = +(sec.dataset.pdfExtra || 0);
    if (!source){ bad.push(`第 ${pageNo} 頁缺少內容根節點`); return; }
    const actBlocks = source.children.length;
    const actText = (source.textContent || '').trim().length;
    const pageImgs = [...source.querySelectorAll('img[data-pdf-page-image="1"]')];
    const unloaded = pageImgs.filter(im => !im.complete || !(im.naturalWidth > 0)).length;
    const actExtra = sec.querySelector('.vpdf-extra') ? 1 : 0;
    if (actBlocks !== expBlocks) bad.push(`第 ${pageNo} 頁區塊 ${actBlocks}/${expBlocks}`);
    if (actText !== expText) bad.push(`第 ${pageNo} 頁文字 ${actText}/${expText}`);
    if (pageImgs.length !== expImages) bad.push(`第 ${pageNo} 頁圖片 ${pageImgs.length}/${expImages}`);
    if (unloaded) bad.push(`第 ${pageNo} 頁有 ${unloaded} 張圖片未完成解碼`);
    if (actExtra !== expExtra) bad.push(`第 ${pageNo} 頁表頭層 ${actExtra}/${expExtra}`);
  });
  if (bad.length){
    const err: any = new Error('向量頁面逐頁預檢失敗：' + bad.slice(0, 8).join('；') + (bad.length > 8 ? `；另 ${bad.length - 8} 項` : ''));
    err.pdfIssues = bad; err.pdfPhase = 'page-manifest'; throw err;
  }
  const nav = validateVectorPrintLinks(doc, expectedNav || { links:[] });
  return { pages: secs.length, placeholders: doc.querySelectorAll('img[data-pdf-placeholder="1"]').length,
           navLinks:nav.links, navTargets:nav.targets, navIssues:nav.issues, navOK:nav.ok };
}
export function cleanupVectorPrintFrame(){
  clearTimeout(vectorPrintCleanupTimer); vectorPrintCleanupTimer = 0;
  const fr = vectorPrintFrame; vectorPrintFrame = null;
  try { if (fr) fr.remove(); } catch(_){}
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setVectorPrintCleanupTimer(value) { vectorPrintCleanupTimer = value; return value; }
export function setVectorPrintFrame(value) { vectorPrintFrame = value; return value; }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
setPDF_MISSING_IMAGE_SVG('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">' +
  '<rect width="640" height="360" fill="#efefec"/><rect x="2" y="2" width="636" height="356" fill="none" stroke="#b9b9b6" stroke-width="4"/>' +
  '<path d="M120 270l105-105 70 70 55-55 170 90" fill="none" stroke="#92928f" stroke-width="18" stroke-linejoin="round"/>' +
  '<circle cx="455" cy="105" r="34" fill="#b8b8b4"/><text x="320" y="326" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#666">Image unavailable</text></svg>'));
}
