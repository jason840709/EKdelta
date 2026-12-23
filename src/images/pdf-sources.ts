import { TT, isEN } from '../core/i18n.ts';
import { $ } from '../core/state.ts';
import { hideModal, showModal } from '../widgets/modal.ts';

/* ---- §6c PDF 圖片備援來源(CP12) ----
   以 file:// 直開本檔時,瀏覽器「顯示」本機圖片沒有問題,但畫布讀取
   一律被汙染 → 匯出引擎拿不到位元組,這就是佔位框的成因。FSA 連結
   資料夾只有 Chrome / Edge 支援,因此補上全瀏覽器(含 Safari / Firefox)
   通用的備援:<input webkitdirectory> 一次選取圖片所在資料夾,取得
   File 物件清單直讀位元組;findFolderFile 在 FSA 找不到時自動改查這份清單。 */
export let pdfImgFiles = null;          // Map<相對路徑(小寫), File> — 本瀏覽階段有效
export let pdfImgPickResolve = null;
/* 在已選清單中依「路徑尾碼由長到短」找檔:
   src=image/a.png 可命中 webkitRelativePath=論文/image/a.png 或 image/a.png,
   絕對路徑(/Users/…/image/a.png)則逐層剝前綴後同樣能對上。 */
export function findPickedFile(path){
  if (!pdfImgFiles || !pdfImgFiles.size) return null;
  let p = String(path || '');
  try { p = decodeURIComponent(p); } catch(_){}
  p = p.replace(/^file:\/\//i, '').replace(/\\/g, '/').toLowerCase();
  const parts = p.split('/').filter(x => x && x !== '.');
  for (let start = 0; start < parts.length; start++){
    const suf = parts.slice(start).join('/');
    for (const [rel, f] of pdfImgFiles)
      if (rel === suf || rel.endsWith('/' + suf)) return f;
  }
  return null;
}
export function pickPdfImgFallback(){ $('#pdf-imgdir').click(); }
/* 匯出途中發現本機圖片取不到位圖 → 徵詢使用者。
   回傳 'picked'(已選資料夾)| 'skip'(以佔位框匯出)| 'cancel'。 */
export function askPdfImgDir(n){
  return new Promise(res => {
    let settled = false;
    const ov = $('#modal-overlay');
    const mo = new MutationObserver(() => {           // Esc / 點遮罩關閉 → 視同取消
      if (!ov.classList.contains('show')) done('cancel');
    });
    const done = v => {
      if (settled) return;
      settled = true; mo.disconnect(); pdfImgPickResolve = null;
      hideModal(); res(v);
    };
    showModal(`<h2>${isEN() ? `${n} image${n > 1 ? 's' : ''} could not be read` : `有 ${n} 張圖片讀不到原檔`}</h2>
      <p class="ekd-dlg-text">${TT("畫面看得到圖片，但瀏覽器不允許網頁直接讀檔；匯出 PDF 需要原檔，請選圖片所在資料夾（選上層也會自動搜尋）。",
        "The page can display these images, but PDF export needs disk access. Select the folder holding them (or a parent folder).")}</p>
      <div class="ekd-dlg-actions">
        <button id="pim-cancel" class="ekd-btn" type="button">${TT('取消','Cancel')}</button>
        <button id="pim-skip" class="ekd-btn" type="button">${TT('用空白框代替','Use placeholders')}</button>
        <button id="pim-pick" class="ekd-btn primary" type="button">${TT('選擇資料夾…','Choose folder…')}</button>
      </div>`);
    $('#modal-close').style.display = 'none';
    mo.observe(ov, { attributes: true, attributeFilter: ['class'] });
    $('#pim-pick').onclick = () => {
      pdfImgPickResolve = ok => done(ok ? 'picked' : 'cancel');
      $('#pdf-imgdir').click();
    };
    $('#pim-skip').onclick = () => done('skip');
    $('#pim-cancel').onclick = () => done('cancel');
  });
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setPdfImgFiles(value) { pdfImgFiles = value; return value; }
export function setPdfImgPickResolve(value) { pdfImgPickResolve = value; return value; }
