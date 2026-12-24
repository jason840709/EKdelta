/* 匯出與拖放圖片的事件。 */
import { toast } from '../core/i18n.ts';
import { uid } from '../core/settings-rules.ts';
import { files } from '../core/state.ts';
import { switchFile } from './files.ts';
import { handleImageFiles, insertImageMD } from '../images/insert.ts';
import { placeAtPoint } from '../input/image-place.ts';
import { commitCurrent } from '../storage/workspace.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

/* 拖放:圖片檔 → 存檔插入;.md → 開啟;網頁圖片 → 插入 URL(CP6 擴充) */
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => {
  e.preventDefault();
  const list = [...(e.dataTransfer.files || [])];
  const imgs = list.filter(f => /^image\//.test(f.type));
  if (imgs.length){
    handleImageFiles(imgs, '拖入的圖片', placeAtPoint(e.clientX, e.clientY));
    return;
  }
  const file = list[0];
  if (file && /\.(md|markdown|txt)$/i.test(file.name)){
    const reader = new FileReader();
    reader.onload = () => {
      commitCurrent();
      const f = { id: uid(), name: file.name, content: String(reader.result) };
      files.push(f); switchFile(f.id);
      toast('已開啟 ' + file.name);
    };
    reader.readAsText(file);
    return;
  }
  const uri = (e.dataTransfer.getData('text/uri-list') || '').split('\n')[0].trim();
  if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|svg|bmp)(\?\S*)?$/i.test(uri)){
    insertImageMD(uri, '網頁圖片', placeAtPoint(e.clientX, e.clientY));
  }
});
}
