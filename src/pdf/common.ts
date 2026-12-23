/* PDF 匯出共用的小工具。 */
export function downloadBlob(name, blob){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ============================================================
   CP8 — 相容點陣 PDF「自製產生器」:列印引擎重排無法保證所見即所得
   (已兩度失敗),改為把畫面本身變成 PDF:
   每一頁 → SVG <foreignObject>(內嵌完整樣式與版面)→ 光柵化到
   canvas(2x)→ JPEG → 以手寫的 PDF 結構(每頁一張 DCTDecode 影像
   XObject)組裝下載。畫面即像素、像素即 PDF,零外部相依。
   ============================================================ */
export const raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
/** 排到下一個工作，不等下一格畫面；瀏覽器有空檔就能更新畫面、處理使用者的操作。 */
export const nextTask = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** 等到目前的畫面真的更新過一次：先排進下一格，畫完後的第一個工作就回來。 */
export const painted = () => new Promise<void>(r => requestAnimationFrame(() => { nextTask().then(r); }));
/** 長工作用：連續做滿 40 毫秒才讓出一次主執行緒，其餘時間不停下來。 */
export function taskBreather(slice = 40){
  let since = performance.now();
  return async () => { if (performance.now() - since < slice) return; await nextTask(); since = performance.now(); };
}
/* ---- CP11:圖片改走「疊繪層」----
   病因:把數十 MB 的圖片 base64 塞進每頁 SVG 的 dataURL,foreignObject 內的
   巨大 data 圖在 SVG-as-image 情境會靜默解碼失敗、外層 onload 也不等內層圖
   → 文字有、圖片白。根治:文字層光柵時圖片一律換成**同尺寸透明佔位**
   (版面 1:1 不變),點陣圖由引擎量測位置後,以乾淨位圖 drawImage 直接
   疊繪到頁面畫布;跨頁自動裁切。取不到乾淨位圖者畫佔位框並計數提示。 */
export let pdfPlaceholders = 0;
export const PDF_BLANK_PX =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
/* CP104:每個 raster page-local #editor 內嵌一個位於版心左側安全邊界的
   高辨識色哨兵。它與正文同屬 foreignObject 內容子樹；若 Chromium 只畫出
   外層頁碼 chrome、漏畫內容子樹，哨兵也必然消失。成功辨識後在 JPEG 編碼前
   以白色抹除，因此成品不可見，也不會污染墨跡統計。 */
export const PDF_RASTER_SENTINEL = Object.freeze({ x:-14, y:4, size:8, r:17, g:223, b:239 });
export function appendPdfRasterSentinel(shell){
  const m = document.createElement('i');
  m.dataset.pdfSentinel = 'cp104';
  m.setAttribute('aria-hidden', 'true');
  const q = PDF_RASTER_SENTINEL;
  m.style.cssText = `position:absolute!important;left:${q.x}px!important;top:${q.y}px!important;` +
    `width:${q.size}px!important;height:${q.size}px!important;display:block!important;` +
    `margin:0!important;padding:0!important;border:0!important;border-radius:0!important;` +
    `background:rgb(${q.r},${q.g},${q.b})!important;opacity:1!important;z-index:2147483647!important;` +
    `box-shadow:none!important;transform:none!important;filter:none!important`;
  shell.insertBefore(m, shell.firstChild);
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setPdfPlaceholders(value) { pdfPlaceholders = value; return value; }
