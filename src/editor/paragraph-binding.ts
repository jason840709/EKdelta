/* 一個段落橫跨多行原文時，編輯前先確認對應關係。 */
import { peIndex } from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { activeId, blocks } from '../core/state.ts';
import { Editing } from '../core/services/editing.ts';

/* 渲染文字位移 → 原始碼位移(跳過 Markdown 符號) */
export function paragraphBindingCall(method,...args){
  const api=Editing.paragraphView;
  if(!api||typeof api[method]!=='function')return {handled:false,stale:false,point:null};
  try{
    const result=api[method](...args);
    if(method==='refresh'&&result==null)return {handled:true,stale:false};
    if(result&&typeof result.handled==='boolean')return result;
  }catch(_){}
  return {handled:true,stale:true,point:null};
}
export function paragraphBindingMessage(kind='stale'){
  toast(kind==='crossSourceToken'?TT('這段內容跨越多行，請在原始碼模式編輯。','This content spans several lines. Edit it in source mode.'):
    kind==='crossSource'?TT('此操作目前只能修改同一行。請在原始碼模式加上 Markdown 標記。','This operation currently edits one line at a time. Add Markdown markers in source mode.'):
    TT('內容已更新，請重新選取後再操作。','The content changed. Select it again before continuing.'));
}
export function paragraphRestoreSelection(i,start,end=start,backward=false){
  const a=paragraphBindingCall('sourceToPoint',i,start),b=start===end?a:paragraphBindingCall('sourceToPoint',i,end);
  if(!a.handled&&!b.handled)return {handled:false,restored:false};
  if(!a.handled||!b.handled||a.stale||b.stale||!a.point||!b.point)return {handled:true,restored:false};
  try{
    const sel=getSelection(),first=backward?b.point:a.point,last=backward?a.point:b.point;
    if(sel.setBaseAndExtent)sel.setBaseAndExtent(first.node,first.off,last.node,last.off);
    else {const r=document.createRange();r.setStart(a.point.node,a.point.off);r.setEnd(b.point.node,b.point.off);sel.removeAllRanges();sel.addRange(r);}
    return {handled:true,restored:true};
  }catch(_){return {handled:true,restored:false};}
}
export function paragraphCommitPaperHost(i,raw){
  const fileId=typeof activeId!=='undefined'?activeId:null;
  if(typeof peIndex!=='undefined'&&peIndex>=0&&typeof Editing.commitPaperEdit==='function'&&Editing.commitPaperEdit()===false)return false;
  return String(blocks[i]??'')===raw&&(fileId==null||fileId===activeId);
}
