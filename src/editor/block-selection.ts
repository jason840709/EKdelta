/* 段落指令執行前記住選取範圍，之後放回去。 */
import { setCaretRange } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, peIndex } from '../core/edit-state.ts';
import { $, activeIndex, blocks, editor, settings } from '../core/state.ts';
import { Editing } from '../core/services/editing.ts';
import { paragraphBindingCall, paragraphRestoreSelection } from './paragraph-binding.ts';
import { blockElOf, blockIndexOf, offsetInBlock, offsetInEditBox, paperPointToRaw } from './rendered-mapping.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';

/* ---------- 指令:段落層級 ---------- */
/* Paragraph commands preserve container syntax; only the innermost content
   heading or list marker changes. Source offsets are resolved before any DOM
   projection is detached. */
export function paragraphFormatParts(value){
  const raw=String(value==null?'':value);
  let prefix='',rest=raw,guard=0;
  const containers=[];
  while(guard++<32){
    let m=rest.match(/^([ \t]{0,3}>[ \t]?)/);
    if(m){containers.push({kind:'quote',start:prefix.length,end:prefix.length+m[0].length});prefix+=m[0];rest=rest.slice(m[0].length);continue;}
    m=rest.match(/^<!--\s*noindent\s*-->[ \t]*/i);
    if(m){prefix+=m[0];rest=rest.slice(m[0].length);continue;}
    m=rest.match(/^([ \t]*)([-+*]|\d+[.)])([ \t]+)(?:\[([ xX])\]([ \t]+))?/);
    if(m){
      containers.push({kind:m[4]!=null?'task':/^\d/.test(m[2])?'ol':'ul',
        start:prefix.length+m[1].length,end:prefix.length+m[0].length,
        marker:m[2],gap:m[3],checked:m[4],taskGap:m[5]||' '});
      prefix+=m[0];rest=rest.slice(m[0].length);continue;
    }
    break;
  }
  const indent=rest.match(/^[ \t]*/)[0];prefix+=indent;rest=rest.slice(indent.length);
  const h=rest.match(/^(#{1,6})(?!#)(?:[ \t]+|(?=[^#\s])|$)([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/);
  const heading=h?{level:h[1].length,content:h[2]}:null;
  const marker=heading?rest.match(/^(#{1,6})(?!#)(?:[ \t]+|(?=[^#\s])|$)/):null;
  const bodyStart=prefix.length+(marker?marker[0].length:0),bodyEnd=bodyStart+(heading?heading.content.length:rest.length);
  return {raw,prefix,content:rest,heading,containers,bodyStart,bodyEnd};
}
export function blockCommandPoint(node,off){
  if(!node)return null;
  if(mathEditEl&&mathEditInfo&&(node===mathEditEl||mathEditEl.contains(node)))
    return {i:mathEditInfo.i,off:mathEditInfo.start+offsetInEditBox(mathEditEl,node,off)};
  const bound=typeof paragraphBindingCall==='function'?paragraphBindingCall('pointToSource',node,off):null;
  if(bound&&bound.handled)return bound.stale||!bound.point?{stale:true}:bound.point;
  const ast=Editing.containerAst,p=ast&&ast.pointToRaw?ast.pointToRaw(node,off):null;
  if(p)return {i:p.i,off:p.off!=null?p.off:p.tok?p.tok.start:0};
  const host=node.nodeType===1?node:node.parentElement;
  if(host&&host.closest&&host.closest('.cp162-container-root'))return null;
  const el=blockElOf(node),i=el?blockIndexOf(el):-1;if(i<0)return null;
  if(i===activeIndex&&el.classList.contains('active'))return {i,off:offsetInBlock(el,node,off)};
  const raw=blocks[i]??'';
  if(host.closest('.lang-tag'))return {i,off:raw.indexOf('\n')+1};   // 程式碼的語言標籤不是內容，停在上面等於停在第一行程式碼之前
  const pos=paperPointToRaw(el,raw,node,off);
  return pos==null?null:{i,off:pos};
}
export function captureBlockCommandSelection(){
  if(settings.srcmode)return null;
  const pe=$('#pe-text');if(pe&&peIndex>=0&&document.activeElement===pe)return null;
  const sel=getSelection();if(!sel||!sel.rangeCount)return null;
  const a=blockCommandPoint(sel.anchorNode,sel.anchorOffset),b=sel.isCollapsed?a:blockCommandPoint(sel.focusNode,sel.focusOffset);
  if(!a||!b)return null;
  if(a.stale||b.stale)return {stale:true};
  if(a.i!==b.i)return {crossBlock:true};
  return {i:a.i,start:Math.min(a.off,b.off),end:Math.max(a.off,b.off),backward:a.off>b.off,rendered:activeIndex!==a.i};
}
export function blockCommandSetRawRange(el,selection){
  setCaretRange(el,selection.start,selection.end);
  if(selection.backward){
    const sel=getSelection();if(sel&&sel.setBaseAndExtent&&sel.rangeCount){
      const r=sel.getRangeAt(0);sel.setBaseAndExtent(r.endContainer,r.endOffset,r.startContainer,r.startOffset);
    }
  }
}
export function blockCommandRestoreStructuredRange(i,selection){
  if(typeof Editing.openStructuredEdit!=='function'||!structuredBlockParts(blocks[i]??''))return false;
  if(!Editing.openStructuredEdit(i,selection.end,true)||!mathEditEl||!mathEditInfo)return false;
  if(selection.start<mathEditInfo.start||selection.end>mathEditInfo.end){Editing.commitMathEdit();return false;}
  blockCommandSetRawRange(mathEditEl,{...selection,start:selection.start-mathEditInfo.start,end:selection.end-mathEditInfo.start});
  return true;
}
export function restoreBlockCommandSelection(selection){
  if(!selection||selection.crossBlock||!Number.isInteger(selection.i)||selection.i<0||selection.i>=blocks.length)return false;
  const bound=typeof paragraphRestoreSelection==='function'?paragraphRestoreSelection(selection.i,selection.start,selection.end,selection.backward):null;
  if(bound&&bound.handled)return bound.restored;
  Editing.activate(selection.i,selection.end);
  if(selection.rendered&&blockCommandRestoreStructuredRange(selection.i,selection))return true;
  const el=editor.children[selection.i];if(!el)return false;
  blockCommandSetRawRange(el,selection);return true;
}
export function blockCommandSelectionTouchesCode(){
  if(settings.srcmode)return false;
  const pe=$('#pe-text');if(pe&&peIndex>=0&&document.activeElement===pe)return false;
  const sel=getSelection();if(!sel||!sel.rangeCount)return false;
  const protectedRange=typeof paragraphBindingCall==='function'?paragraphBindingCall('rangeProtected',sel.getRangeAt(0),{crossSourceOnly:true}):null;
  if(protectedRange&&protectedRange.handled&&(protectedRange.stale||protectedRange.code))return true;
  for(const node of [sel.anchorNode,sel.focusNode]){
    const h=node&&(node.nodeType===1?node:node.parentElement),pre=h&&(h as HTMLElement).closest?(h as HTMLElement).closest('pre'):null;
    if(pre&&editor.contains(pre))return true;
  }
  if(!sel.isCollapsed&&editor.querySelectorAll){
    const r=sel.getRangeAt(0);
    if(r&&r.intersectsNode)for(const pre of editor.querySelectorAll('pre'))if(pre.getClientRects().length&&r.intersectsNode(pre))return true;
  }
  return false;
}
