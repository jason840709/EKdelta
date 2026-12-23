import { download } from '../core/download.ts';
import { activeFile, toast } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { losslessActiveNormalized } from '../document/lossless-bridge.ts';
import { containerAst } from '../editor/containers/setup.ts';
import { MD_EXPORT_CSS } from './tex.ts';
import { imgDirHandle, imgURLCache } from '../images/image-state.ts';
import { askPdfImgDir } from '../images/pdf-sources.ts';
import { findFolderFile } from '../images/resolve.ts';
import { commitCurrent, dirHandle, ensureReadPerm } from '../storage/workspace.ts';

/* CP14:穩妥本地儲存 —— 匯出「單一 HTML(圖片全內嵌 base64)」。
   一個可攜、免資料夾、免授權、不怕雲端驅逐/移動改名的本地檔:圖片位元組
   直接以 data URL 嵌入,file:// 雙擊即開、圖片必顯示。這是論文最穩的封存/交付格式。
   讀不到位元組的本機圖(未連結資料夾且未選過)→ 沿用 PDF 那套三鈕徵詢一次資料夾。 */
export function fileToDataURL(file){
  return new Promise(res => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => res(null);
    r.readAsDataURL(file);
  });
}
export async function imgSrcToDataURL(src){
  if (/^data:/i.test(src)) return src;
  const key = String(src).replace(/^file:\/\//i, '').replace(/^\.\//, '').replace(/^\//, '');
  try { const file = await findFolderFile(key); if (file) return await fileToDataURL(file); } catch(_){}
  if (imgURLCache.has(key)){                                  // 記憶體中已解析的 blob
    try { return await fileToDataURL(await (await fetch(imgURLCache.get(key))).blob()); } catch(_){}
  }
  try { if (/^blob:/i.test(src)) return await fileToDataURL(await (await fetch(src)).blob()); } catch(_){}
  return null;
}
export async function exportHTMLEmbedded(){
  commitCurrent();
  if (dirHandle)    await ensureReadPerm(dirHandle);
  if (imgDirHandle) await ensureReadPerm(imgDirHandle);
  const f = activeFile();
  const tmp = document.createElement('div');
  tmp.innerHTML = containerAst.exportHTMLBody(losslessActiveNormalized());
  const imgs = [...tmp.querySelectorAll('img')];
  const embedAll = async () => {
    let missing = 0;
    for (const im of imgs){
      const src = im.getAttribute('src') || '';
      if (/^data:/i.test(src)) continue;
      const du = await imgSrcToDataURL(src);
      if (du){ im.setAttribute('src', du); im.removeAttribute('srcset'); }
      else if (!/^https?:/i.test(src)) missing++;             // 網路圖保留連結;本機圖缺 = 待補
    }
    return missing;
  };
  toast('正在內嵌圖片…');
  let missing = await embedAll();
  if (missing > 0){
    const act = await askPdfImgDir(missing);                  // 三鈕:選資料夾 / 略過 / 取消
    if (act === 'cancel'){ toast('已取消匯出'); return; }
    if (act === 'picked') missing = await embedAll();
  }
  const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><title>${escapeHtml(f.name)}</title><style>${MD_EXPORT_CSS}</style></head><body>\n${tmp.innerHTML}\n</body></html>`;
  download(f.name.replace(/\.(md|markdown|txt)$/i,'') + '.embedded.html', 'text/html', html);
  toast(missing > 0 ? `已匯出單一檔(${missing} 張本機圖仍缺、以連結保留)` : '已匯出單一檔(圖片全內嵌,可攜)');
}
