/* 在原始碼或論文編輯框裡取代一段文字。 */
import { $, blocks, settings, srcview } from '../core/state.ts';
import { paragraphBindingCall } from '../editor/paragraph-binding.ts';
import { wordRangeAt } from '../markdown/format/ranges.ts';

export function inlineParagraphSelectionContext(sel){
  if(settings.srcmode||!sel||!sel.rangeCount||typeof paragraphBindingCall!=='function')return null;
  const guard=paragraphBindingCall('rangeProtected',sel.getRangeAt(0),{crossSourceOnly:true});
  if(guard.handled&&(guard.stale||guard.code))return {stale:!!guard.stale,protected:!!guard.code};
  const a=paragraphBindingCall('pointToSource',sel.anchorNode,sel.anchorOffset);
  const b=sel.isCollapsed?a:paragraphBindingCall('pointToSource',sel.focusNode,sel.focusOffset);
  if(!a.handled&&!b.handled)return null;
  if(!a.handled||!b.handled||a.stale||b.stale||!a.point||!b.point)return {stale:true};
  if(a.point.i!==b.point.i)return {crossBlock:true};
  const i=a.point.i;
  if(i<0||i>=blocks.length)return {stale:true};
  return {i,raw:String(blocks[i]??''),s:Math.min(a.point.off,b.point.off),e:Math.max(a.point.off,b.point.off),backward:a.point.off>b.point.off};
}
/* srcWrap 保留給圖片、區塊公式等既有插入入口；行內格式命令改走 runInlineTransform。 */
export function srcReplaceRange(a, z, text){
  const v = srcview.value;
  const want = v.slice(0, a) + text + v.slice(z);
  try {
    srcview.focus();
    srcview.setSelectionRange(a, z);
    if (document.execCommand && document.execCommand('insertText', false, text) &&
        srcview.value === want) return true;
  } catch (_e) { }
  srcview.value = want;
  return false;
}
export function peReplaceRange(a, z, text){
  const pe = $('#pe-text');
  if (!pe) return false;
  const v = pe.value;
  const A = Math.max(0, Math.min(v.length, Number.isFinite(a) ? a : 0));
  const Z = Math.max(A, Math.min(v.length, Number.isFinite(z) ? z : A));
  const want = v.slice(0, A) + text + v.slice(Z);
  try {
    pe.focus();
    pe.setSelectionRange(A, Z);
    if (document.execCommand && document.execCommand('insertText', false, text) && pe.value === want) return true;
  } catch (_e) { }
  pe.value = want;
  return false;
}
export function srcWrap(m1, m2){
  let s = srcview.selectionStart, e = srcview.selectionEnd; const v = srcview.value;
  if (s === e){ const w = wordRangeAt(v, s, m1, m2); if (w){ s=w.s; e=w.e; } }
  const native = srcReplaceRange(s, e, m1 + v.slice(s,e) + m2);
  const innerLen=e-s;
  srcview.setSelectionRange(s+m1.length, s+m1.length+innerLen);
  if (!native) srcview.dispatchEvent(new Event('input', {bubbles:true}));
}
