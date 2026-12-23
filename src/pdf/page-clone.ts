import { isEN } from '../core/i18n.ts';
import { $, editor, settings } from '../core/state.ts';
import { mmPx, paperGeom } from '../layout/geometry.ts';
import { paperPageHeightMM } from '../layout/page-size.ts';
import { exact, paperZoom } from '../layout/pixel-ratio.ts';
import { PDF_BLANK_PX, appendPdfRasterSentinel } from './common.ts';

/** 離畫面太遠的座標，瀏覽器只給得出大概。量某一頁之前先把編輯區暫時移過去，量完移回來；不影響換行與高度，畫面也來不及更新。
    編輯區自己的頂端這時又離得很遠，所以先移到眼前量準，再加上移動的距離（整數像素，沒有誤差）。 */
function bringNear(pageStart: number): { edRect: DOMRect; putBack(): void } {
  const rect = editor.getBoundingClientRect(), reach = paperZoom() === 1 ? 240_000 / (window.devicePixelRatio || 1) : 8000;
  if (Math.abs(rect.top) < reach && Math.abs(rect.top + pageStart) < reach) return { edRect: rect, putBack() {} };
  const home = -Math.round(rect.top), page = -Math.round(rect.top + pageStart);
  editor.style.top = home + 'px';
  const top = editor.getBoundingClientRect().top - home + page;
  editor.style.top = page + 'px';
  return { edRect: new DOMRect(rect.left, top, rect.width, rect.height), putBack() { editor.style.top = ''; } };
}

/* CP85:大型稿的 PDF 文字層改為 page-local clone。
   保留完整 editor clone 的函式供舊測試／小型診斷使用；正式 PDF 迴圈只呼叫
   buildPdfPageBundle(),避免每一頁重複解析整份長文件。 */
/* CP126-DIAG2：使用者實際 PDF 證實，畫面/目錄/頁眉皆為 2.1，只有 page-local
   absolute clone 的正文成為 2.6。原因不是 Markdown，而是 CSS counter scope：
   H1 所在 block 的 counter-reset:psec 無法支配另一個 absolute sibling H2 block。
   這裡只移植「計數文字固化」，不移植 CP127/128 的 stride、幾何預檢或重分頁改寫。 */
export let pdfFrozenCounterLabels = null;
export function pdfUpperAlpha(n){
  let v = Math.max(1, Math.floor(+n || 1)), out = '';
  while (v > 0){ v--; out = String.fromCharCode(65 + (v % 26)) + out; v = Math.floor(v / 26); }
  return out;
}
export function buildPdfCounterLabelMap(){
  const labels = new WeakMap();
  if (settings.paperNum === false || !document.body.classList.contains('papernum')) return labels;
  const twthesis = document.body.classList.contains('twthesis-thesis');
  let pch = 0, psec = 0, psub = 0, pfig = 0, pappch = 0;
  for (const block of editor.children){
    if (getComputedStyle(block).display === 'none') continue;
    const events = block.querySelectorAll(':scope > h1,:scope > h2,:scope > h3,figure.md-fig figcaption');
    for (const el of events){
      if (getComputedStyle(el).display === 'none') continue;
      if (el.matches('h1')){
        psec = 0; psub = 0;
        if (twthesis && el.classList.contains('twthesis-fm')) labels.set(el, null);
        else if (twthesis && block.classList.contains('twthesis-app')){
          pappch++; labels.set(el, pdfUpperAlpha(pappch));
        } else {
          pch++; labels.set(el, String(pch));
        }
      } else if (el.matches('h2')){
        psec++; psub = 0;
        const chapter = twthesis && block.classList.contains('twthesis-app') ? pdfUpperAlpha(pappch) : String(pch);
        labels.set(el, `${chapter}.${psec}${twthesis ? ' ' : '　'}`);
      } else if (el.matches('h3')){
        psub++;
        const chapter = twthesis && block.classList.contains('twthesis-app') ? pdfUpperAlpha(pappch) : String(pch);
        labels.set(el, `${chapter}.${psec}.${psub}${twthesis ? ' ' : '　'}`);
      } else if (el.matches('figcaption')){
        pfig++;
        labels.set(el, twthesis ? `Figure ${pfig}:  ` :
          (isEN() ? `Fig. ${pfig}:  ` : `圖 ${pfig}.:  `));
      }
    }
  }
  return labels;
}
export function freezePdfCloneCounters(clone, live){
  const labels = pdfFrozenCounterLabels || buildPdfCounterLabelMap();
  const sel = ':scope > h1,:scope > h2,:scope > h3,figure.md-fig figcaption';
  const le = live.querySelectorAll(sel), ce = clone.querySelectorAll(sel);
  ce.forEach((cp, k) => {
    const ref = le[k];
    if (!ref || !labels.has(ref)) return;
    const value = labels.get(ref);
    if (value === null) cp.dataset.pdfCounterNone = '1';
    else cp.dataset.pdfCounter = value;
    if (cp.matches('figcaption')) cp.style.setProperty('counter-increment', 'none', 'important');
  });
  if (clone.querySelector(':scope > h1,:scope > h2,:scope > h3')){
    clone.style.setProperty('counter-increment', 'none', 'important');
    clone.style.setProperty('counter-reset', 'none', 'important');
  }
}
/* 分批列印時會暫時換成另一種算法，見 print-dialog.ts */
export let pdfCounterStateBefore = function(pageStart, edRect){
  if (window.__cp177PdfCounterStates){ const a=window.__cp177PdfCounterStates, p=Math.max(0,Math.min(a.length-1,Math.floor((+pageStart||0)/(paperPageHeightMM()*mmPx())))); if (a[p]) return a[p]; }
  let pch = 0, psec = 0, psub = 0, pfig = 0, pappch = 0;
  for (const block of editor.children){
    const br = block.getBoundingClientRect();
    if (br.top - edRect.top >= pageStart) break;
    const events = block.querySelectorAll(':scope > h1,:scope > h2,:scope > h3,figure.md-fig figcaption');
    for (const el of events){
      const r = el.getBoundingClientRect();
      if (r.top - edRect.top >= pageStart) continue;
      if (getComputedStyle(el).display === 'none') continue;
      if (el.matches('h1')){
        /* .twthesis-app 的後置規則覆寫 generic pch increment，只加 pappch。 */
        if (!el.classList.contains('twthesis-fm')){
          if (block.classList.contains('twthesis-app')) pappch++;
          else pch++;
        }
        psec = 0; psub = 0;
      } else if (el.matches('h2')){
        psec++; psub = 0;
      } else if (el.matches('h3')){
        psub++;
      } else if (el.matches('figcaption')){
        pfig++;
      }
    }
  }
  return { pch, psec, psub, pfig, pappch };
};
export function neutralizePdfCloneImages(clone, live){
  const ci = clone.querySelectorAll('img');
  const li = live.querySelectorAll('img');
  ci.forEach((im, k) => {
    const ref = li[k];
    if (ref){
      const rr = ref.getBoundingClientRect();
      im.style.width = exact(rr.width) + 'px';
      im.style.height = exact(rr.height) + 'px';
      im.style.maxWidth = 'none';
      im.style.zoom = '1';
    }
    im.setAttribute('src', PDF_BLANK_PX);
    im.removeAttribute('srcset');
  });
}
/* CP89:向量列印不經 canvas，保留原始 <img>。同樣鎖定畫面 rect 尺寸，
   但來源改用 live currentSrc／src；data/blob/http/file 都交由列印引擎原生載入。 */
export function preservePdfCloneImages(clone, live, pageStart, pageEnd, edRect){
  const ci = clone.querySelectorAll('img');
  const li = live.querySelectorAll('img');
  let visibleCount = 0;
  ci.forEach((im, k) => {
    const ref = li[k];
    if (!ref) return;
    const rr = ref.getBoundingClientRect();
    im.style.width = exact(rr.width) + 'px';
    im.style.height = exact(rr.height) + 'px';
    im.style.maxWidth = 'none';
    im.style.zoom = '1';
    im.setAttribute('loading', 'eager');
    im.setAttribute('decoding', 'sync');
    im.removeAttribute('srcset');
    let onPage = true;
    if (edRect && Number.isFinite(pageStart) && Number.isFinite(pageEnd)){
      const top = rr.top - edRect.top, bottom = rr.bottom - edRect.top;
      onPage = bottom > pageStart && top < pageEnd;
    }
    im.dataset.pdfPageImage = onPage ? '1' : '0';
    if (onPage) visibleCount++;
    const src = ref.currentSrc || ref.getAttribute('src') || ref.src || '';
    if (ref.complete && ref.naturalWidth > 0 && src) im.setAttribute('src', src);
    else setVectorImagePlaceholder(im);
  });
  return visibleCount;
}
/* CP90:page-local clone 離開 live #editor 後，table 的繼承行高／intrinsic width
   可能被列印文件重新計算。把 live rect 寬與 computed line-height 明寫進複本，
   使先前 paginateTableRows 量測出的列高、padding 推移與向量頁框完全同格。 */
/* CP126-DIAG3：修正 page-local absolute clone 的 margin-collapse 差異。
   live .block 只是 position:relative，第一／最後子元素的垂直 margin 可與 block
   收合；PDF clone 把同一個 block 改成 position:absolute，absolute block 建立 BFC，
   原本收合到外面的 heading/paragraph margin 突然被算回 block 內。結果 heading
   會向下移一個 margin-top（TW_THESIS h2 實測 27.6px、h3 19.32px），但下一個 block
   仍按 live 絕對座標放置，形成標題與正文重疊／緊貼。這裡不重排文件、不量測
   iframe，只把每個「原本為 static 的 direct child」固定到 live block 內的實際
   相對座標與寬度，並將 clone 上的 margin 歸零。巢狀內容仍由原 CSS 流式排版，
   因此比逐層幾何凍結窄得多，也不碰 CP126 的 page stride／分頁結果。 */
export function preservePdfCloneDirectChildGeometry(clone, live){
  const lr = live.getBoundingClientRect();
  const lc = [...live.children], cc = [...clone.children];
  cc.forEach((cp, k) => {
    const ref = lc[k];
    if (!ref) return;
    const cs = getComputedStyle(ref);
    if (cs.display === 'none' || cs.position !== 'static') return;
    const rr = ref.getBoundingClientRect();
    cp.style.setProperty('position', 'absolute', 'important');
    cp.style.setProperty('left', exact(rr.left - lr.left) + 'px', 'important');
    cp.style.setProperty('top', exact(rr.top - lr.top) + 'px', 'important');
    cp.style.setProperty('width', exact(rr.width) + 'px', 'important');
    cp.style.setProperty('max-width', 'none', 'important');
    cp.style.setProperty('margin', '0', 'important');
    /* 圖說的寬度剛好等於文字寬。列印時字寬的末位捨入不同，差一點點就把最後一兩個字擠到第二行；畫面上是一行，印出來也要是一行。 */
    if (ref.classList.contains('twthesis-cap') && rr.height < 1.6 * parseFloat(cs.lineHeight)) cp.style.setProperty('white-space', 'nowrap', 'important');
  });
}

export function preservePdfCloneTables(clone, live){
  const ct = clone.querySelectorAll('table.md-table');
  const lt = live.querySelectorAll('table.md-table');
  ct.forEach((table, k) => {
    const ref = lt[k];
    if (!ref) return;
    const rr = ref.getBoundingClientRect();
    const cs = getComputedStyle(ref);
    table.style.setProperty('width', exact(rr.width) + 'px', 'important');
    table.style.setProperty('max-width', 'none', 'important');
    if (cs.lineHeight && cs.lineHeight !== 'normal')
      table.style.setProperty('line-height', cs.lineHeight, 'important');
  });
}
export function pgthPageExportHTML(pageIndex){
  const layer = $('#pgth-bg');
  if (!layer || layer.style.display === 'none' || !layer.children.length) return '';
  const padTop = paperGeom().top * mmPx();
  let out = '';
  for (const el of layer.children){
    if (+el.dataset.pg !== pageIndex || !el.firstChild) continue;
    const x = +el.dataset.xed;
    const inner = new XMLSerializer().serializeToString(el.firstChild)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    const fz = (el.style.getPropertyValue('--fz-pd') ? '--fz-pd:' + el.style.getPropertyValue('--fz-pd') + ';' : '') +
               (el.style.getPropertyValue('--fz-mdd') ? '--fz-mdd:' + el.style.getPropertyValue('--fz-mdd') + ';' : '');
    out += '<div style="position:absolute;left:' + x + 'px;top:' + padTop + 'px;width:' +
           el.style.width + ';overflow:hidden;' + fz + '">' + inner + '</div>';
  }
  return out;
}
/* 下面這些元素需要逐一對照來源（表格寬度、連結、編號、圖片…）。
   大多數段落一個都沒有，一次查完就能略過後面十次查詢。選擇器要涵蓋複製流程裡用到的每一種元素。 */
const PDF_CLONE_SPECIAL = 'table,img,a,h1,h2,h3,figcaption,[contenteditable],[data-twthesis-nav-target]';
export function buildPdfPageBundle(pageIndex, allJobs, imageMode = 'raster') {
  const H = paperPageHeightMM() * mmPx();
  const pageStart = pageIndex * H, pageEnd = pageStart + H;
  const state = pdfCounterStateBefore(pageStart, editor.getBoundingClientRect());
  let textPx = 0;   /* CP103:本頁可見文字面積(扣圖後,版面 px²),供墨跡守衛 */
  let blockCount = 0, imageCount = 0;
  const shell = editor.cloneNode(false);
  const { edRect, putBack } = bringNear(pageStart);
  (shell as HTMLElement).removeAttribute('contenteditable');
  (shell as HTMLElement).removeAttribute('data-isolated');   // 只給畫面上那一份用的排版加速標記
  (shell as HTMLElement).innerHTML = '';
  (shell as HTMLElement).style.setProperty('position', 'relative', 'important');
  (shell as HTMLElement).style.setProperty('width', exact(edRect.width) + 'px', 'important');
  (shell as HTMLElement).style.setProperty('height', H + 'px', 'important');
  (shell as HTMLElement).style.setProperty('min-height', '0', 'important');
  (shell as HTMLElement).style.setProperty('margin', '0', 'important');
  (shell as HTMLElement).style.setProperty('padding', '0', 'important');
  (shell as HTMLElement).style.setProperty('overflow', 'visible', 'important');
  (shell as HTMLElement).style.setProperty('counter-reset',
    `pch ${state.pch} psec ${state.psec} psub ${state.psub} ` +
    `pfig ${state.pfig} pappch ${state.pappch}`, 'important');
  for (const live of ((window.__cp177PdfPageBlocks && window.__cp177PdfPageBlocks[pageIndex]) || editor.children)) {
    const r = live.getBoundingClientRect();
    const top = r.top - edRect.top, bottom = r.bottom - edRect.top;
    if (top >= pageEnd) break;
    if (bottom <= pageStart) continue;
    const c = live.cloneNode(true);
    const special = live.hasAttribute('data-twthesis-nav-target') || !!live.querySelector(PDF_CLONE_SPECIAL);
    c.classList.remove('active', 'pe-target');
    if (special){
      c.querySelectorAll('[contenteditable]').forEach(x => x.removeAttribute('contenteditable'));
      preservePdfCloneTables(c, live);
      preservePdfCloneNavigation(c, live, pageIndex, H, edRect);
    }
    preservePdfCloneDirectChildGeometry(c, live);
    if (special){
      if (imageMode === 'vector')
        imageCount += preservePdfCloneImages(c, live, pageStart, pageEnd, edRect);
      else neutralizePdfCloneImages(c, live);
    }
    /* 文字面積只有點陣輸出拿來檢查有沒有漏畫 */
    if (imageMode !== 'vector' && live.textContent.trim()){
      const visH = Math.min(bottom, pageEnd) - Math.max(top, pageStart);
      let px = visH * r.width;
      for (const im of live.querySelectorAll('img')){
        const ir = im.getBoundingClientRect();
        const iTop = ir.top - edRect.top, iBot = ir.bottom - edRect.top;
        const iv = Math.min(iBot, pageEnd) - Math.max(iTop, pageStart);
        if (iv > 0) px -= iv * ir.width;
      }
      textPx += Math.max(0, px);
    }
    c.style.setProperty('position', 'absolute', 'important');
    c.style.setProperty('left', exact(r.left - edRect.left) + 'px', 'important');
    c.style.setProperty('top', (exact(top) - pageStart) + 'px', 'important');
    c.style.setProperty('width', exact(r.width) + 'px', 'important');
    if (special) freezePdfCloneCounters(c, live);
    shell.appendChild(c);
    blockCount++;
  }
  putBack();
  const extra = pgthPageExportHTML(pageIndex);
  const jobs = (allJobs || []).filter(j => j.y + j.h > pageStart && j.y < pageEnd)
    .map(j => ({ ...j, y: j.y - pageStart }));
  if (imageMode !== 'vector'){
    imageCount = jobs.length;
    appendPdfRasterSentinel(shell);
  }
  const textLen = (shell.textContent || '').trim().length;
  const html = new XMLSerializer().serializeToString(shell)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return { html, jobs, extra, state,
           hasText: textLen > 0, textLen, textPx, blockCount, imageCount,
           hasContent: blockCount > 0 || imageCount > 0 || !!extra };
}

export function overridePdfCounterStateBefore(implementation) { pdfCounterStateBefore = implementation; return implementation; }
export let PDF_MISSING_IMAGE_SVG;

export function setVectorImagePlaceholder(im){
  im.setAttribute('src', PDF_MISSING_IMAGE_SVG);
  im.removeAttribute('srcset');
  im.setAttribute('loading', 'eager');
  im.setAttribute('decoding', 'sync');
  im.dataset.pdfPlaceholder = '1';
}

/* CP123:PDF 目錄跳轉共用幾何。
   CP121 的 href/id 只存在 live rendered DOM；此層在 printLayout 已完成後一次量測：
   (1) 向量頁框只在真正來源頁保留 href、只在真正目的頁保留 id，避免 page-local clone
       因同一 block 跨頁而產生重複 fragment destination；
   (2) 點陣 PDF 將同一份矩形／目的座標轉成 PDF point，供 buildPDF() 寫入 /Link Annotation。
   不修改 blocks、serialize 或 Markdown。 */
export function pdfNavPageIndex(y, pageH, pageCount){
  const n = Math.floor((Math.max(0, +y || 0) + .5) / Math.max(1, pageH));
  return Math.max(0, Math.min(Math.max(1, pageCount) - 1, n));
}
export function pdfNavNodes(root, selector){
  const out = [];
  if (root && root.matches && root.matches(selector)) out.push(root);
  if (root && root.querySelectorAll) out.push(...root.querySelectorAll(selector));
  return out;
}
export function pdfNavTargetPage(el, edRect, pageH, pageCount){
  const r = el.getBoundingClientRect();
  const y = r.top - edRect.top + Math.min(2, Math.max(.5, r.height * .15));
  return pdfNavPageIndex(y, pageH, pageCount);
}
export function pdfNavSourcePage(el, edRect, pageH, pageCount){
  const r = el.getBoundingClientRect();
  return pdfNavPageIndex(r.top - edRect.top + Math.max(.5, r.height / 2), pageH, pageCount);
}
export function preservePdfCloneNavigation(clone, live, pageIndex, pageH, edRect){
  const pageCount = Math.max(1, $('#paper-bg')?.children.length || 1);
  const ts = '[data-twthesis-nav-target][data-twthesis-nav-index]';
  const ls = 'a.twthesis-nav-link[data-twthesis-nav-kind][data-twthesis-nav-index]';
  const liveTargets = pdfNavNodes(live, ts), copyTargets = pdfNavNodes(clone, ts);
  copyTargets.forEach((cp, i) => {
    const ref = liveTargets[i];
    if (!ref) { cp.removeAttribute('id'); return; }
    const destPage = pdfNavTargetPage(ref, edRect, pageH, pageCount);
    cp.dataset.pdfNavDestPage = String(destPage);
    if (destPage === pageIndex && ref.id) cp.id = ref.id;
    else cp.removeAttribute('id');
  });
  const liveLinks = pdfNavNodes(live, ls), copyLinks = pdfNavNodes(clone, ls);
  copyLinks.forEach((cp, i) => {
    const ref = liveLinks[i];
    if (!ref) { cp.removeAttribute('href'); return; }
    const sourcePage = pdfNavSourcePage(ref, edRect, pageH, pageCount);
    cp.dataset.pdfNavSourcePage = String(sourcePage);
    if (sourcePage === pageIndex){
      const href = ref.getAttribute('href');
      if (href) cp.setAttribute('href', href);
    } else cp.removeAttribute('href');
  });
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setPDF_MISSING_IMAGE_SVG(value) { PDF_MISSING_IMAGE_SVG = value; return value; }
export function setPdfFrozenCounterLabels(value) { pdfFrozenCounterLabels = value; return value; }
