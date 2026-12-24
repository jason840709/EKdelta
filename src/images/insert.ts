import { inlineSyntax as EKInlineSyntax } from '../markdown/inline/scanner.ts';
import { tableEdit } from '../core/edit-state.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { cleanImageLinkPrefix, cleanImageSubfolder } from '../core/settings-schema.ts';
import { activeIndex, blocks, composing, editor, settings } from '../core/state.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { insertTextAtCaret } from '../editor/insert-text.ts';
import { imgDirHandle, imgURLCache, setImgDirHandle } from './image-state.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { FS_OK, dirHandle, folderPermOK, idbSet, persist } from '../storage/workspace.ts';
import { syncTableFromDOM } from '../tables/exact-table.ts';
import { reveal } from '../editor/offscreen.ts';

export async function ensureImageSubfolder(root, relativePath){
  let dir = root;
  for (const part of cleanImageSubfolder(relativePath).split('/'))
    dir = await dir.getDirectoryHandle(part, { create:true });
  return dir;
}
export function imageLinkJoin(prefix, name){
  const p = cleanImageLinkPrefix(prefix);
  return p ? p + '/' + name : name;
}
export async function pickedImageMarkdownPath(name){
  const explicit = cleanImageLinkPrefix(settings.imgPickedLink);
  if (explicit) return imageLinkJoin(explicit, name);
  /* 同一個已連結專案根目錄內時，File System Access API 可推導真正相對路徑。 */
  if (dirHandle && imgDirHandle && typeof dirHandle.resolve === 'function'){
    try {
      const parts = await dirHandle.resolve(imgDirHandle);
      if (Array.isArray(parts)) return './' + parts.concat(name).join('/');
    } catch(_){ /* 不同根目錄／瀏覽器不支援 → 回到檔名或使用者指定前綴 */ }
  }
  return name;
}
export function storageImageLogicalPath(){ return './' + cleanImageSubfolder(settings.imgSub) + '/'; }

export async function pickImgDir(){
  if (!FS_OK){ toast('此瀏覽器不支援資料夾(需 Chrome / Edge)'); return false; }
  try {
    setImgDirHandle(await showDirectoryPicker({ mode:'readwrite' }));
    await idbSet('imgdir', imgDirHandle);
    settings.imgMode = 'picked';
    persist();
    toast('圖片將存到「' + imgDirHandle.name + '」');
    return true;
  } catch(e){ if (e && e.name !== 'AbortError') toast('選擇失敗:' + e.message); return false; }
}
export async function saveImageBlob(file){
  const ext = (((file.type || '').split('/')[1] || 'png').replace('jpeg', 'jpg')
               .replace(/[^a-z0-9]/gi, '')) || 'png';
  const name = 'img-' + Date.now().toString(36) +
               Math.random().toString(36).slice(2, 5) + '.' + ext;
  const put = async (dir, path) => {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(file); await w.close();
    imgURLCache.set(path.replace(/^\.\//, ''), URL.createObjectURL(file));  // 立即可顯示
    return path;
  };
  try {
    if (settings.imgMode === 'picked' && imgDirHandle && await folderPermOK(imgDirHandle, true))
      return await put(imgDirHandle, await pickedImageMarkdownPath(name));
    if (settings.imgMode !== 'embed' && dirHandle && await folderPermOK(dirHandle, true)){
      const sub = cleanImageSubfolder(settings.imgSub);
      const dir = await ensureImageSubfolder(dirHandle, sub);
      return await put(dir, './' + sub + '/' + name);
    }
  } catch(_){ /* 落地失敗 → 走內嵌備援 */ }
  if (file.size > 1.5 * 1024 * 1024){
    toast('圖片超過 1.5MB:請先於檔案選單「連結儲存資料夾」再貼上');
    return null;
  }
  const dataURL = await new Promise(res => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => res(null);
    r.readAsDataURL(file);
  });
  if (dataURL && settings.imgMode !== 'embed')
    toast('未連結資料夾:圖片以內嵌方式插入(建議連結資料夾存成檔案)');
  return dataURL;
}
/** put：放進指定的位置（見 input/image-place.ts）；沒有就放在正在編輯的地方，也沒有就加在文件最後面。 */
export function insertImageMD(path, altHint, put?: (md: string) => void){
  const api=EKInlineSyntax;
  const encoded=api&&typeof api.encodeImage==='function'?api.encodeImage({label:altHint||'',destination:String(path)}):null;
  if(encoded&&!encoded.ok){toast(TT('圖片說明或路徑含不支援的字元，請先修改。','The image description or path contains unsupported characters. Please edit it first.'));return;}
  const md = encoded?(encoded as { text: string }).text:`![${(altHint || '').replace(/[\[\]\n]/g, '')}](${path})`;
  if (put) return put(md);
  if (tableEdit){ document.execCommand('insertText', false, md); syncTableFromDOM(); onEdited(); return; }   // 嵌入的網頁直接呼叫時，沒有指定位置
  pushUndo();
  if (activeIndex >= 0){ insertTextAtCaret(md); onEdited(); return; }
  blocks.push(md);
  const el = document.createElement('div');
  el.className = 'block';
  el.innerHTML = renderBlockHTML(md);
  editor.appendChild(el);
  onEdited();
  reveal(el, { block: 'center' });
}
export async function handleImageFiles(fileList, altBase, put?: (md: string) => void){
  const arr = [...fileList].filter(f => f && /^image\//.test(f.type));
  if (!arr.length) return;
  const destination = activeFile();
  for (const f of arr){
    const p = await saveImageBlob(f);
    while (composing) await new Promise(r => setTimeout(r, 60));   // 注音、拼音還沒選好字時動到文件，組到一半的字會不見
    // 讀圖或等資料夾授權期間可能已切檔。不可套用另一份稿件的游標。
    if (activeFile() !== destination){
      toast(TT('文件已切換，請回原文件重新插入未完成的圖片。','Document changed. Insert the remaining images in the original document.'));
      return;
    }
    if (p) insertImageMD(p, (f.name || altBase || '').replace(/\.[a-z0-9]+$/i, '') || altBase, put);
  }
}
