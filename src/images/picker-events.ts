/* 選擇圖片檔案的按鈕。 */
import { toast } from '../core/i18n.ts';
import { $, editor } from '../core/state.ts';
import { pdfImgFiles, pdfImgPickResolve, setPdfImgFiles, setPdfImgPickResolve } from './pdf-sources.ts';
import { reResolveBrokenImgs } from './resolve.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
    // askPdfImgDir 等待選取結果的回呼
$('#pdf-imgdir').addEventListener('change', e => {
  const list = [...(e.target.files || [])];
  e.target.value = '';                              // 允許重選同一資料夾
  const cb = pdfImgPickResolve; setPdfImgPickResolve(null);
  if (!list.length){ if (cb) cb(false); return; }
  setPdfImgFiles(new Map());
  for (const f of list)
    pdfImgFiles.set((f.webkitRelativePath || f.name).toLowerCase(), f);
  editor.querySelectorAll('img').forEach(im => delete im.dataset.folderTried);
  toast('已載入圖片資料夾(' + pdfImgFiles.size + ' 個檔案)');
  reResolveBrokenImgs();                              // CP14:主動修復編輯畫面的壞圖
  if (cb) cb(true);
});
$('#pdf-imgdir').addEventListener('cancel', () => {  // 使用者關閉了選取視窗
  const cb = pdfImgPickResolve; setPdfImgPickResolve(null);
  if (cb) cb(false);
});
}
