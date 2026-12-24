/* 直接在原文上取代、刪除選取範圍的共用函式。 */
import { activeFile } from '../core/i18n.ts';
import {
  blocks,
  editor,
  inPaperMode,
  isTwThesis2Theme,
  isTwThesisEnglishTheme,
  isTwThesisTheme,
  settings,
} from '../core/state.ts';
import { losslessActiveDoc, losslessContentForActive, losslessSyncTimer } from '../document/lossless-bridge.ts';
import { activate, commitMathEdit, deactivate, onEdited } from '../editor/block-lifecycle.ts';
import {
  cp162NormalPointToRaw,
  cp162PointToRaw,
  cp162RawGlobal,
  cp162Schedule,
  cp162SelectionRawRange,
  cp162Suspend,
} from '../editor/containers/projection.ts';
import { pushUndo } from '../editor/history.ts';
import { mountDoc } from '../editor/mount.ts';
import { replaceInSource } from '../editor/selection-source.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { htmlTableToModel } from './paste.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { htmlToMd } from '../markdown/paste-html.ts';
import { buildTableRaw } from '../markdown/table-syntax.ts';

/* ============================================================
   CP162E1 — Markdown-compatible input pathways.
   Compatibility purpose:
   Markdown-loose list/blockquote/table/definition/HTML containers must keep
   their canonical raw ownership when text arrives through IME, paste,
   clipboard cut/copy, drag/drop or find composition. This layer is strictly
   ordinary-Markdown-only; Paper/TW_THESIS/TW_THESIS-English pagination and custom table
   layout remain on their existing flat canonical paths.
   Input event anchors: beforeinput(insertFromPaste/Drop/Composition),
   compositionstart/compositionend node sync, clipboard read flavors, and
   find-input composition gating.
   ============================================================ */
export let cp162EFindComposing=false;
export let cp162ECompositionUndoArmed=false;
export function cp162EOrdinary(){
  return !settings.srcmode && typeof inPaperMode==='function' && !inPaperMode() &&
         !(typeof isTwThesisTheme==='function'&&isTwThesisTheme()) &&
         !(typeof isTwThesis2Theme==='function'&&isTwThesis2Theme()) &&
         !(typeof isTwThesisEnglishTheme==='function'&&isTwThesisEnglishTheme());
}
export function cp162EAtomicField(t){
  if(!(t instanceof Element))return null;
  const h=t.closest('.cp162d-definition-editing [contenteditable="true"],.cp162d-html-editing textarea');
  return h&&editor.contains(h)?h:null;
}
export function cp162EClipboardText(dt){
  if(!dt)return '';
  const plain=dt.getData('text/plain')||'';
  const html=dt.getData('text/html')||'';
  if(html&&typeof htmlToMd==='function'){
    try{
      if(!/<table[\s>]/i.test(html)){const md=htmlToMd(html);if(md&&md!==plain)return md;}
      else if(typeof htmlTableToModel==='function'&&typeof buildTableRaw==='function'){
        const model=htmlTableToModel(html);if(model&&!plain.includes('\t'))return buildTableRaw(model);
      }
    }catch(_){ }
  }
  return plain;
}
export function cp162EInsertAtomic(field,text){
  text=String(text==null?'':text).replace(/\r\n?/g,'\n');
  const area = field instanceof HTMLTextAreaElement;
  if(!area)text=text.replace(/\s*\n+\s*/g,' ');
  // 這兩種獨立欄位由瀏覽器管理復原。直接改 value 或 DOM 會讓下一次復原跳過這筆剪貼。
  if(document.activeElement===field && (area || (field.contains(getSelection()?.anchorNode) && field.contains(getSelection()?.focusNode)))){
    if(document.execCommand(text ? 'insertText' : 'delete', false, text))return;
  }
  if(area){
    const a=field.selectionStart??field.value.length,b=field.selectionEnd??a;
    field.setRangeText(text,a,b,'end');
  }else{
    const sel=getSelection();let r=null;
    if(sel&&sel.rangeCount&&field.contains(sel.anchorNode)&&field.contains(sel.focusNode))r=sel.getRangeAt(0);
    if(!r){r=document.createRange();r.selectNodeContents(field);r.collapse(false);if(sel){sel.removeAllRanges();sel.addRange(r);}}
    r.deleteContents();const n=document.createTextNode(text);r.insertNode(n);r.setStartAfter(n);r.collapse(true);if(sel){sel.removeAllRanges();sel.addRange(r);}
  }
  field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:text?'insertText':'deleteByCut',data:text}));
}
export function cp162EAtomicSelection(field){
  if(field instanceof HTMLTextAreaElement){const a=field.selectionStart??0,b=field.selectionEnd??a;return {text:field.value.slice(a,b),a,b};}
  const sel=getSelection();if(!sel||!sel.rangeCount||sel.isCollapsed||!field.contains(sel.anchorNode)||!field.contains(sel.focusNode))return {text:'',range:null};
  return {text:sel.toString(),range:sel.getRangeAt(0)};
}

export function cp162ECollapsedRawPoint(){
  const sel=getSelection();if(!sel||!sel.rangeCount)return null;const r=sel.getRangeAt(0);
  return cp162PointToRaw(r.startContainer,r.startOffset)||cp162NormalPointToRaw(r.startContainer,r.startOffset);
}
export function cp162ESelectionRange(){
  const rr=cp162SelectionRawRange();if(rr)return rr;const p=cp162ECollapsedRawPoint();
  return p?{iS:p.i,offS:p.tok?p.tok.start:p.off,iE:p.i,offE:p.tok?p.tok.end:p.off,text:''}:null;
}
function cp162EGlobalToBlock(pos){
  let n=Math.max(0,Number(pos)||0);
  for(let i=0;i<blocks.length;i++){const len=(blocks[i]??'').length;if(n<=len)return {i,off:n};n-=len+1;}
  const i=Math.max(0,blocks.length-1);return {i,off:(blocks[i]??'').length};
}
export function cp162EReplaceRawRange(rr,insert,reason){
  if(!rr)return false;insert=String(insert==null?'':insert).replace(/\r\n?/g,'\n');
  // 拖放的座標已經換算好了。先收回局部輸入，再算全文位置，否則前面新增的字會讓落點偏移。
  if(commitMathEdit()===false)return false;
  exitTableEdit();
  deactivate(true);
  cp162Suspend();
  try{
    let after;
    if(rr.own){
      // 先刪後從舊文件插入會讓選到的文字復活。一次取代，再重切多行貼文。
      const point=replaceInSource(rr.own,insert);
      after=cp162RawGlobal(point.i,point.off);
      mountDoc(losslessContentForActive(reason));
    }else{
      pushUndo();
      if(losslessSyncTimer)losslessContentForActive(reason);  // 關閉交易紀錄時，復原快照不會代為同步
      const start=cp162RawGlobal(rr.iS,rr.offS),end=cp162RawGlobal(rr.iE,rr.offE);
      after=start+insert.length;
      const f=activeFile(),doc=losslessActiveDoc();
      if(doc&&f){doc.replaceNormalizedRange(start,end,insert);f.content=doc.serialize();mountDoc(f.content);}
      else{const now=blocks.join('\n'),next=now.slice(0,start)+insert+now.slice(end);if(f)f.content=next;mountDoc(next);}
    }
    const p=cp162EGlobalToBlock(after);if(p&&blocks[p.i]!=null)activate(p.i,p.off);
    onEdited();if(typeof cp162Schedule==='function')cp162Schedule();
    if(typeof schedulePaginate==='function')schedulePaginate();
    return true;
  }catch(err){console.error('[CP162E1] replace failed',reason||'',err);return false;}
}
export function cp162EPointAtClient(x,y,target){
  let r=null;try{r=document.caretRangeFromPoint&&document.caretRangeFromPoint(x,y);}catch(_){ }
  if(!r&&document.caretPositionFromPoint){try{const p=document.caretPositionFromPoint(x,y);if(p){r=document.createRange();r.setStart(p.offsetNode,p.offset);r.collapse(true);}}catch(_){ }}
  if(r&&editor.contains(r.startContainer))return cp162PointToRaw(r.startContainer,r.startOffset)||cp162NormalPointToRaw(r.startContainer,r.startOffset);
  const el=target instanceof Element?target.closest('.cp162-source-fragment,.cp162d-atomic-host'):null;
  if(el){const i=+(el as HTMLElement).dataset.cp162SourceIndex;if(i>=0)return {i,off:+((el as HTMLElement).dataset.cp162SourceEnd||0)};}
  return null;
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCp162ECompositionUndoArmed(value) { cp162ECompositionUndoArmed = value; return value; }
export function setCp162EFindComposing(value) { cp162EFindComposing = value; return value; }
