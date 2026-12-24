import { editContextStamp, editContextValid, mathEditEl, tableEdit } from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { composing, editor } from '../core/state.ts';
import { currentBlocks } from '../document/current-text.ts';
import { followPoint } from '../editor/follow-point.ts';
import { pushUndo } from '../editor/history.ts';
import { composingHost } from '../storage/workspace.ts';
import { richClipboard } from './rich-clipboard.ts';
import {
  cp162EAtomicField,
  cp162EAtomicSelection,
  cp162EClipboardText,
  cp162ECompositionUndoArmed,
  cp162EFindComposing,
  cp162EInsertAtomic,
  cp162EOrdinary,
  cp162EPointAtClient,
  cp162EReplaceRawRange,
  cp162ESelectionRange,
  setCp162ECompositionUndoArmed,
  setCp162EFindComposing,
} from './raw-range.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
/* Atomic editors already create one session snapshot when opened. Stop the
   legacy editor-level composition/paste handlers from reading their wrapper DOM. */
window.addEventListener('compositionstart',e=>{
  const f=cp162EAtomicField(e.target);if(f){e.stopImmediatePropagation();return;}
  if(!cp162EOrdinary()||!editor.contains((e.target as any))||tableEdit||mathEditEl)return;
  if(!cp162ECompositionUndoArmed){pushUndo();setCp162ECompositionUndoArmed(true);}
},true);
window.addEventListener('compositionupdate',e=>{if(cp162EAtomicField(e.target))e.stopImmediatePropagation();},true);
window.addEventListener('compositionend',e=>{
  if(cp162EAtomicField(e.target)){e.stopPropagation();return;}
  setCp162ECompositionUndoArmed(false);
},true);
window.addEventListener('copy',e=>{
  const f=cp162EAtomicField(e.target);if(!f)return;
  const q=cp162EAtomicSelection(f);if(!q.text)return;
  e.preventDefault();e.stopImmediatePropagation();e.clipboardData?.setData('text/plain',q.text);
},true);
window.addEventListener('cut',e=>{
  const f=cp162EAtomicField(e.target);if(!f)return;
  const q=cp162EAtomicSelection(f);if(!q.text)return;
  e.preventDefault();e.stopImmediatePropagation();e.clipboardData?.setData('text/plain',q.text);
  cp162EInsertAtomic(f,'');
},true);
window.addEventListener('paste',e=>{
  const f=cp162EAtomicField(e.target);if(!f)return;
  e.preventDefault();e.stopImmediatePropagation();
  const text=(e.clipboardData||window.clipboardData)?.getData('text/plain');
  if(text)cp162EInsertAtomic(f,text);   // 沒有可用文字就保留選取的內容
},true);
window.addEventListener('drop',e=>{
  const f=cp162EAtomicField(e.target);if(!f)return;
  const text=cp162EClipboardText(e.dataTransfer);if(!text)return;
  e.preventDefault();e.stopImmediatePropagation();cp162EInsertAtomic(f,text);
},true);
/* Projected container paste: collapsed selections must map to the actual lazy
   continuation/quote child, not to the projection root's first block. */
window.addEventListener('paste',e=>{
  if(!cp162EOrdinary()||cp162EAtomicField(e.target)||!editor.contains((e.target as any)))return;
  const el=e.target instanceof Element?e.target:(e.target as HTMLElement).parentElement;
  if(!el||!el.closest('.cp162-container-root'))return;
  const e2=richClipboard?.payload(e.clipboardData||window.clipboardData);
  if(e2&&['exact','markhtml','self-rich'].includes(e2.flavor))return;
  const items=[...((e.clipboardData||{}).items||[])];
  if(items.some(x=>x.kind==='file'&&/^image\//.test(x.type)))return;   // 圖片由 input/paste.ts 處理
  const rr=cp162ESelectionRange(),text=cp162EClipboardText(e.clipboardData||window.clipboardData);if(!rr||!text)return;
  e.preventDefault();e.stopImmediatePropagation();cp162EReplaceRawRange(rr,text,'paste');
},true);
/* 拖放的文字與 HTML 直接改原稿。圖片與檔案整件交給 documents/export-images.ts，
   不能在這裡先換算一次位置：段落變成原始碼之後字會移動，同一個滑鼠位置就對不上了。 */
window.addEventListener('drop',e=>{
  if(!cp162EOrdinary()||cp162EAtomicField(e.target)||!editor.contains((e.target as any)))return;
  const p=cp162EPointAtClient(e.clientX,e.clientY,e.target);if(!p)return;
  const files=[...((e.dataTransfer||{}).files||[])],uri=e.dataTransfer?.getData('text/uri-list')||'';
  const legacyFile=files.some(f=>/^image\//.test(f.type)||/\.(?:md|markdown|txt)$/i.test(f.name||''));
  if(legacyFile||/^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|svg|bmp)(?:\?\S*)?$/im.test(uri))return;
  const text=cp162EClipboardText(e.dataTransfer);if(!text)return;
  e.preventDefault();e.stopImmediatePropagation();
  const insert = ({ i, off }) => cp162EReplaceRawRange({iS:i,offS:off,iE:i,offE:off},text,'drop');
  const field = cp162EAtomicField(composingHost);
  if (!composing && !field){ insert(p); return; }
  // 現在重掛會拆掉輸入法的文字節點。等組字結束、原文寫回後，依前後文找回放開滑鼠的地方。
  const before = currentBlocks(), stamp = { ctx: editContextStamp(p.i) };
  // 獨立欄位在 window 捕獲階段就結束事件，不能等它傳到 editor。
  const owner = field ? window : editor;
  owner.addEventListener('compositionend', event => {
    if (field && event.target !== field) return;
    if (editContextValid(stamp, p.i)) insert(followPoint(before, currentBlocks(), p.i, p.off));
  }, { once: true, capture: !!field });
},true);
/* Markdown search does not evaluate half-composed IME candidates. */
window.addEventListener('compositionstart',e=>{if(e.target&&(e.target as HTMLElement).id==='fb-input')setCp162EFindComposing(true);},true);
window.addEventListener('input',e=>{if(cp162EFindComposing&&e.target&&(e.target as HTMLElement).id==='fb-input')e.stopImmediatePropagation();},true);
window.addEventListener('compositionend',e=>{if(e.target&&(e.target as HTMLElement).id==='fb-input'){setCp162EFindComposing(false);setTimeout(()=>{try{Workbench.doSearch();}catch(_){ }},100);}},true);

window.__CP162E_INPUT_COMPAT__=Object.freeze({
  checkpoint:'CP162E1',version:'1.0.9',build:'CP162E1-EKDETA-INPUT-PATH-COMPAT',
  policy:'ordinary-markdown-only-paper-twthesis-custom-table-isolation-exact-raw',
  ordinary:cp162EOrdinary,atomicField:cp162EAtomicField,clipboardText:cp162EClipboardText,
  selectionRange:cp162ESelectionRange,replaceRawRange:cp162EReplaceRawRange,pointAtClient:cp162EPointAtClient,
  get findComposing(){return cp162EFindComposing;}
});
}
