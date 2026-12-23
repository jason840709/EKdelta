import { mathEditEl, tableEdit } from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { editor } from '../core/state.ts';
import { cp162EditProjectedPoint } from '../editor/containers/projection.ts';
import { pushUndo } from '../editor/history.ts';
import { richClipboard } from './rich-clipboard.ts';
import {
  cp162EAtomicField,
  cp162EAtomicSelection,
  cp162EClipboardText,
  cp162ECollapsedRawPoint,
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
  if(cp162EAtomicField(e.target)){e.stopImmediatePropagation();return;}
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
  if(f instanceof HTMLTextAreaElement){f.setRangeText('',q.a,q.b,'end');f.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteByCut'}));}
  else{q.range.deleteContents();f.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteByCut'}));}
},true);
window.addEventListener('paste',e=>{
  const f=cp162EAtomicField(e.target);if(f){e.preventDefault();e.stopImmediatePropagation();cp162EInsertAtomic(f,(e.clipboardData||window.clipboardData)?.getData('text/plain')||'');return;}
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
  if(items.some(x=>x.kind==='file'&&/^image\//.test(x.type))){const p=cp162ECollapsedRawPoint();if(p)cp162EditProjectedPoint(p);return;}
  const rr=cp162ESelectionRange(),text=cp162EClipboardText(e.clipboardData||window.clipboardData);if(!rr||!text)return;
  e.preventDefault();e.stopImmediatePropagation();cp162EReplaceRawRange(rr,text,'paste');
},true);
/* Generic dropped text/HTML follows the same raw transaction. File/image drops
   are merely routed to the correct canonical child, then left to the legacy
   image/file handler. */
window.addEventListener('drop',e=>{
  if(!cp162EOrdinary()||cp162EAtomicField(e.target)||!editor.contains((e.target as any)))return;
  const p=cp162EPointAtClient(e.clientX,e.clientY,e.target);if(!p)return;
  const files=[...((e.dataTransfer||{}).files||[])],uri=e.dataTransfer?.getData('text/uri-list')||'';
  const legacyFile=files.some(f=>/^image\//.test(f.type)||/\.(?:md|markdown|txt)$/i.test(f.name||''));
  if(legacyFile||/^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|svg|bmp)(?:\?\S*)?$/im.test(uri)){cp162EditProjectedPoint(p);return;}
  const text=cp162EClipboardText(e.dataTransfer);if(!text)return;
  e.preventDefault();e.stopImmediatePropagation();cp162EReplaceRawRange({iS:p.i,offS:p.off,iE:p.i,offE:p.off},text,'drop');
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
