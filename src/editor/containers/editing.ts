import { structuredRerenderBounds } from '../rerender-range.ts';
import { caretOffsetIn } from '../../core/caret.ts';
import { mathEditEl } from '../../core/edit-state.ts';
import { Workbench } from '../../core/services/workbench.ts';
import {
  activeIndex,
  blocks,
  composing,
  editor,
  inPaperMode,
  setSuppressSel,
  settings,
  suppressSel,
} from '../../core/state.ts';
import { getRawText } from '../../document/current-text.ts';
import { mouseGesture } from '../activation.ts';
import {
  activate,
  commitMathEdit,
  deactivate,
  insertBlockAfter,
  onEdited,
  removeBlockAt,
  rerender,
} from '../block-lifecycle.ts';
import { cp162C2ContextForPoint, cp162C2EditContext, setCp162C2EditContext } from './edit-context.ts';
import {
  cp162DeleteRange,
  cp162EditProjectedPoint,
  cp162PointToRaw,
  cp162SelectionRawRange,
  cp162Suspend,
  cp162SuspendForBlock,
} from './projection.ts';
import { cp191Dispatch } from './view.ts';
import { markUndoPlace, pushUndo } from '../history.ts';
import { Editing } from '../../core/services/editing.ts';
import { structuredCurrentRaw, structuredSelectionOffsets } from '../local-text.ts';
import { caretFromPoint, paperClientPoint } from '../rendered-mapping.ts';
import { schedulePaginate } from '../../layout/schedule.ts';
import { splitMarks } from '../../markdown/format/cut.ts';
import { htmlToMd } from '../../markdown/paste-html.ts';
import { renderBlockHTML } from '../../markdown/render.ts';
import { structuredBlockParts, structuredNormalizeOrderedRegion, toggleTaskMarker } from '../../markdown/structured-lines.ts';

function cp162C2State(info){
  if(info&&mathEditEl){const sr=structuredSelectionOffsets(mathEditEl,info);if(!sr||sr.start!==sr.end)return null;return {i:info.i,raw:structuredCurrentRaw(info),pos:info.start+sr.start,structured:true,info};}
  if(activeIndex<0)return null;const s=getSelection();if(!s||!s.rangeCount||!s.isCollapsed)return null;const el=editor.children[activeIndex];return {i:activeIndex,raw:getRawText(el),pos:caretOffsetIn(el),structured:false,info:null};
}
function cp162C2Prepare(st){
  setCp162C2EditContext(null);
  if(st.structured){blocks[st.i]=st.raw;commitMathEdit();}
  else{blocks[st.i]=st.raw;deactivate(false);}
  pushUndo();markUndoPlace({i:st.i,off:st.pos});cp162Suspend();
}
function cp162C2Set(i,raw){blocks[i]=raw;const el=editor.children[i];if(el){el.className='block';el.innerHTML=renderBlockHTML(raw);}}
function cp162C2Insert(i,raw){insertBlockAfter(i,raw);}
function cp162C2Finish(i,off,ctx){
  onEdited();Workbench.updateBlockInfo();schedulePaginate();
  const part=structuredBlockParts(blocks[i]??'');
  if(part)Editing.openStructuredEdit(i,off,true);else activate(i,off);
  setCp162C2EditContext(ctx?{...ctx,i}:null);
  return true;
}
function cp162C2ListPrefix(ctx,sameNumber=false){
  const raw=blocks[ctx.listItemStart]??'',m=raw.match(/^([ \t]*)([-+*]|(\d+)([.)]))([ \t]+)(\[([ xX])\]([ \t]+))?/);
  if(!m)return null;
  const indent=m[1],ws=m[5]||' ',task=!!m[6];
  if(m[3]){const n=Math.max(1,+m[3]||1)+(sameNumber?0:1);return indent+n+(m[4]||'.')+ws;}
  return indent+m[2]+ws+(task?'[ ]'+(m[8]||' '):'');
}
function cp162C2HasLaterOrderedSibling(ctx){
  if(ctx.listKind!=='ol'||ctx.listItemEnd<0)return false;
  for(let i=ctx.listItemEnd+1;i<blocks.length;i++){const p=structuredBlockParts(blocks[i]??'');if(!p||!p.isList)break;if(p.depth===(ctx.listItemMeta?.indentColumns||0)/2)return true;}
  return false;
}
function cp162C2NormalizeOrdered(anchor){const b=structuredNormalizeOrderedRegion(anchor);if(b)structuredRerenderBounds(b);}
function cp162C2EnterList(st,ctx){
  if(!ctx||ctx.ownerType!=='list_item'||!ctx.paragraphLines?.length)return false;
  const line=ctx.paragraphLines[ctx.paragraphLinePos];if(!line||st.i!==line.i||st.pos<line.start)return false;
  const pos=Math.max(0,Math.min(st.raw.length-line.start,st.pos-line.start)),content=st.raw.slice(line.start),[head,tail]=splitMarks(content,pos,pos),prefix=st.raw.slice(0,line.start);
  const firstLine=ctx.paragraphLinePos===0&&st.i===ctx.listItemStart;
  const emptyFirstSplit=firstLine&&pos===0;
  const sameNumber=firstLine&&!cp162C2HasLaterOrderedSibling(ctx);
  const nextPrefix=cp162C2ListPrefix(ctx,sameNumber);if(nextPrefix==null)return false;
  cp162C2Prepare(st);
  let target;
  if(pos===0&&!firstLine){cp162C2Set(st.i,nextPrefix+tail);target=st.i;}
  else{cp162C2Set(st.i,prefix+head);cp162C2Insert(st.i,nextPrefix+tail);target=st.i+1;}
  if(ctx.listKind==='ol'&&!sameNumber)cp162C2NormalizeOrdered(target);
  return cp162C2Finish(target,nextPrefix.length,{synthetic:'list-item',listPrefix:nextPrefix});
}
function cp162C2QuotePrefix(ctx){const p=ctx.quotePrefix||'> ';return p.endsWith(' ')?p:p+' ';}
function cp162C2EnterQuote(st,ctx){
  if(!ctx||ctx.ownerType!=='blockquote'||!ctx.paragraphLines?.length)return false;
  const line=ctx.paragraphLines[ctx.paragraphLinePos];if(!line||st.i!==line.i||st.pos<line.start)return false;
  const q=cp162C2QuotePrefix(ctx),sep=q.trimEnd();
  const pos=Math.max(0,Math.min(st.raw.length-line.start,st.pos-line.start));
  const currentContent=st.raw.slice(line.start),[head,tail]=splitMarks(currentContent,pos,pos);
  cp162C2Prepare(st);
  for(const x of ctx.paragraphLines){const raw=x.i===st.i?st.raw:(blocks[x.i]??'');cp162C2Set(x.i,q+raw.slice(x.start));}
  let target;
  if(pos===0&&ctx.paragraphLinePos>0){cp162C2Set(st.i,sep);cp162C2Insert(st.i,q+tail);target=st.i+1;}
  else{cp162C2Set(st.i,q+head);cp162C2Insert(st.i,sep);cp162C2Insert(st.i+1,q+tail);target=st.i+2;}
  return cp162C2Finish(target,q.length,{synthetic:'quote-new-paragraph',quotePrefix:q,separatorIndex:target-1});
}
function cp162C2ExitSyntheticQuote(st,ctx){
  if(!ctx||ctx.synthetic!=='quote-new-paragraph')return false;const q=cp162C2QuotePrefix(ctx);
  if(st.raw.slice(q.length).length||st.pos<q.length)return false;
  cp162C2Prepare(st);const sep=ctx.separatorIndex;
  if(sep>=0&&sep<blocks.length)cp162C2Set(sep,'');cp162C2Set(st.i,'');
  return cp162C2Finish(st.i,0,null);
}
function cp162C2ExitSyntheticList(st,ctx){
  if(!ctx||ctx.synthetic!=='list-item')return false;const p=structuredBlockParts(st.raw);if(!p||!p.isList||p.content.length)return false;
  cp162C2Prepare(st);cp162C2Set(st.i,'');cp162C2Insert(st.i,'');return cp162C2Finish(st.i+1,0,null);
}
export function cp162C2HandleEnter(info,shift){
  if(shift||!cp162C2EditContext||settings.srcmode||(typeof inPaperMode==='function'&&inPaperMode()))return false;
  const st=cp162C2State(info),ctx=cp162C2EditContext;if(!st||st.i!==ctx.i)return false;
  if(cp162C2ExitSyntheticQuote(st,ctx)||cp162C2ExitSyntheticList(st,ctx))return true;
  if(ctx.ownerType==='blockquote')return cp162C2EnterQuote(st,ctx);
  if(ctx.ownerType==='list_item')return cp162C2EnterList(st,ctx);
  return false;
}
function cp162C2MergeSoftLine(st,ctx,forward=false){
  const lines=ctx.paragraphLines||[],pos=ctx.paragraphLinePos;if(!lines.length)return false;
  const a=forward?lines[pos]:lines[pos-1],b=forward?lines[pos+1]:lines[pos];if(!a||!b)return false;
  if((forward&&st.i!==a.i)||(!forward&&st.i!==b.i))return false;
  const aRaw=a.i===st.i?st.raw:(blocks[a.i]??''),bRaw=b.i===st.i?st.raw:(blocks[b.i]??'');
  const caret=aRaw.length,content=bRaw.slice(b.start);
  cp162C2Prepare(st);cp162C2Set(a.i,aRaw+content);removeBlockAt(b.i);
  return cp162C2Finish(a.i,caret,null);
}
function cp162C2CurrentMarker(raw){return String(raw??'').match(/^([ \t]*)([-+*]|(\d+)([.)]))([ \t]+)(\[([ xX])\]([ \t]+))?/);}
function cp162C2BackspaceListItem(st,ctx){
  if(!ctx||ctx.ownerType!=='list_item'||ctx.paragraphLinePos!==0||st.i!==ctx.listItemStart)return false;
  const m=cp162C2CurrentMarker(st.raw);if(!m||st.pos!==m[0].length)return false;const content=st.raw.slice(m[0].length);
  if(ctx.outerListItemId){cp162C2Prepare(st);cp162C2Set(st.i,m[1]+content);return cp162C2Finish(st.i,m[1].length,null);}
  if(ctx.listItemPos>0){const indent=' '.repeat((m[1]||'').length+(m[2]||'').length+(m[5]||'').length);cp162C2Prepare(st);cp162C2Set(st.i,'');cp162C2Insert(st.i,indent+content);if(ctx.listKind==='ol')cp162C2NormalizeOrdered(st.i+1);return cp162C2Finish(st.i+1,indent.length,null);}
  return false;
}
function cp162C2BackspaceQuoteParagraph(st,ctx){
  if(!ctx||ctx.ownerType!=='blockquote'||ctx.paragraphLinePos!==0)return false;const q=cp162C2QuotePrefix(ctx);if(st.pos!==ctx.lineStart)return false;
  const sep=st.i-1;if(sep<1||!/^\s*>\s*$/.test(blocks[sep]??''))return false;
  let prev=sep-1;while(prev>=0&&/^\s*>\s*$/.test(blocks[prev]??''))prev--;if(prev<0)return false;
  const content=st.raw.slice(ctx.lineStart),caret=(blocks[prev]??'').length;
  cp162C2Prepare(st);cp162C2Set(prev,(blocks[prev]??'')+content);removeBlockAt(st.i);return cp162C2Finish(prev,caret,null);
}
export function cp162C2HandleBoundary(e,info){
  if(!cp162C2EditContext||settings.srcmode||(typeof inPaperMode==='function'&&inPaperMode())||(e.key!=='Backspace'&&e.key!=='Delete'))return false;
  const st=cp162C2State(info),ctx=cp162C2EditContext;if(!st||st.i!==ctx.i)return false;
  const atStart=st.pos===ctx.lineStart,atEnd=st.pos===ctx.lineEnd||st.pos===st.raw.length;
  if(e.key==='Backspace'&&atStart){
    if(ctx.paragraphLinePos>0){e.preventDefault();return cp162C2MergeSoftLine(st,ctx,false);}
    if(cp162C2BackspaceQuoteParagraph(st,ctx)){e.preventDefault();return true;}
    if(cp162C2BackspaceListItem(st,ctx)){e.preventDefault();return true;}
  }
  if(e.key==='Delete'&&atEnd&&ctx.paragraphLinePos+1<(ctx.paragraphLines||[]).length){e.preventDefault();return cp162C2MergeSoftLine(st,ctx,true);}
  return false;
}
/* The legacy document listener was registered with the pre-wrap function object.
   Mouseup normally calls the live binding above, but Chromium may dispatch a fast-click
   selectionchange only after mouseup. A second listener closes that late-event gap. */
function cp162SelectionChangeBridge(){
  if(composing||suppressSel>0||settings.srcmode||(typeof inPaperMode==='function'&&inPaperMode()))return;
  if(typeof mouseGesture!=='undefined'&&mouseGesture)return;
  const sel=getSelection();if(!sel||!sel.rangeCount||!sel.isCollapsed)return;
  const bound=cp191Dispatch('pointToSource',sel.anchorNode,sel.anchorOffset);if(bound.handled){if(!bound.stale)cp162EditProjectedPoint(bound.point);return;}
  const p=cp162PointToRaw(sel.anchorNode,sel.anchorOffset);if(p)cp162EditProjectedPoint(p);
}
/* A projected child is visually nested inside the root block, so the legacy click router
   resolves it as the root source line. Hold selectionchange during a projected text gesture,
   then resolve the native caret point against CP162 source fragments on mouseup. */
export let cp162MouseCapture=null;

/* CSS kept renderer-only: no generated marker is serialized. */
let style;

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCp162MouseCapture(value) { cp162MouseCapture = value; return value; }

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let containerEdit;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP162_CONTAINER_EDIT__=containerEdit=Object.freeze({
 checkpoint:'CP162C2',version:'1.0.7',policy:'ekdeta-original-node-split-upstream-exact-raw',
 contextFor:(i,off)=>cp162C2ContextForPoint({i,off}),begin:(i,off)=>cp162EditProjectedPoint({i,off}),
 get context(){return cp162C2EditContext?JSON.parse(JSON.stringify(cp162C2EditContext)):null;}
});
document.addEventListener('selectionchange',cp162SelectionChangeBridge);
editor.addEventListener('mousedown',e=>{
  if(e.button!==0||settings.srcmode||(typeof inPaperMode==='function'&&inPaperMode()))return;
  const t=e.target&&(e.target as HTMLElement).closest?(e.target as HTMLElement).closest('.cp162-container-root'):null;if(!t)return;
  if((e.target as HTMLElement).closest('a,input,button,img,video,audio,.md-math,.md-link'))return;
  cp162MouseCapture={x:e.clientX,y:e.clientY,edit:mathEditEl,active:activeIndex};setSuppressSel(suppressSel + 1);
},true);
document.addEventListener('mouseup',e=>{
  if(!cp162MouseCapture)return;const cap=cp162MouseCapture;cp162MouseCapture=null;
  const release=()=>requestAnimationFrame(()=>{setSuppressSel(Math.max(0,suppressSel-1));});
  const sel=getSelection();if(sel&&sel.rangeCount&&!sel.isCollapsed){release();return;}
  /* 這次點擊 activation.ts 已經開好了。畫面跟著動過，同樣的座標底下可能換成別的字，不能再換算一次 */
  if(mathEditEl?mathEditEl!==cap.edit:activeIndex>=0&&activeIndex!==cap.active){e.preventDefault();release();return;}
  const cp: any=typeof paperClientPoint==='function'?paperClientPoint(e.clientX,e.clientY):(typeof caretFromPoint==='function'?caretFromPoint(e.clientX,e.clientY):null);
  const node=cp&&(cp.node||cp.offsetNode),off=cp&&(cp.off!=null?cp.off:cp.offset);
  const p=node?cp162PointToRaw(node,off):null;
  if(p){e.preventDefault();cp162EditProjectedPoint(p);}release();
},true);

/* Plain copy / cut / paste on a rendered recursive projection. */
editor.addEventListener('copy',e=>{try{const rr=cp162SelectionRawRange();if(!rr||!rr.text)return;e.clipboardData.setData('text/plain',rr.text);e.preventDefault();e.stopImmediatePropagation();}catch(_){ }},true);
editor.addEventListener('cut',e=>{try{const rr=cp162SelectionRawRange();if(!rr||!rr.text)return;e.clipboardData.setData('text/plain',rr.text);e.preventDefault();e.stopImmediatePropagation();cp162DeleteRange(rr,'');}catch(_){ }},true);
editor.addEventListener('paste',e=>{try{const rr=cp162SelectionRawRange();if(!rr)return;if(rr.own)return;/* input/paste.ts */let text=e.clipboardData.getData('text/plain')||'';const html=e.clipboardData.getData('text/html');if(html&&typeof htmlToMd==='function'){try{text=htmlToMd(html)||text;}catch(_){}}if(!text)return;/* 沒有可用文字就保留選取的內容 */e.preventDefault();e.stopImmediatePropagation();cp162DeleteRange(rr,text.replace(/\r\n?/g,'\n'));}catch(_){ }},true);

/* Projected task checkbox maps to the canonical source block, not the root block. */
editor.addEventListener('click',e=>{const c=(e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('.cp162-task-check');if(!c)return;e.preventDefault();e.stopImmediatePropagation();const i=+(c as HTMLElement).dataset.cp162SourceIndex;if(!(i>=0&&i<blocks.length))return;pushUndo();cp162SuspendForBlock(i);blocks[i]=toggleTaskMarker(blocks[i]);rerender(i);onEdited();},true);

/* Paper/TW_THESIS click route: resolve nested source child before the legacy root-block handler. */
editor.addEventListener('click',e=>{
  if(!(typeof inPaperMode==='function'&&inPaperMode())||settings.srcmode)return;
  const sel=getSelection();if(sel&&!sel.isCollapsed)return;
  const cp=typeof paperClientPoint==='function'?paperClientPoint(e.clientX,e.clientY):null;
  const p=cp?cp162PointToRaw(cp.node,cp.off):cp162PointToRaw(e.target,0);if(!p)return;
  e.preventDefault();e.stopImmediatePropagation();cp162SuspendForBlock(p.i);if(typeof Editing.openPaperEdit==='function')Editing.openPaperEdit(p.i,p.off);
},true);
style=document.createElement('style');style.id='cp162-container-style';style.textContent=`
.block.cp162-source-shadow{display:none!important}
.block.cp162-container-root{min-width:0}
.cp162-container-root .cp162-paragraph{margin-top:.35em;margin-bottom:.35em}
.cp162-container-root .cp162-list{margin:.2em 0;padding-left:1.9em}
.cp162-container-root .cp162-list .cp162-list{margin:.15em 0;padding-left:1.55em}
.cp162-container-root .cp162-list-item>.cp162-paragraph:first-child,
.cp162-container-root .cp162-list-item>.cp162-heading:first-child,
.cp162-container-root .cp162-list-item>.cp162-blockquote:first-child{margin-top:0}
.cp162-container-root .cp162-list-item>.cp162-paragraph:last-child,
.cp162-container-root .cp162-list-item>.cp162-heading:last-child,
.cp162-container-root .cp162-list-item>.cp162-blockquote:last-child{margin-bottom:0}
.cp162-container-root .cp162-heading{margin:.35em 0}
.cp162-container-root .cp162-list-item>.cp162-heading{display:block}
.cp162-container-root .cp162-blockquote{margin:.45em 0}
.cp162-container-root .cp162-blockquote>.cp162-paragraph:first-child{margin-top:0}
.cp162-container-root .cp162-blockquote>.cp162-paragraph:last-child{margin-bottom:0}
.cp162-container-root .cp162-blank{min-height:.8em;margin:0}
.cp162-container-root .cp162-task-body{display:inline;min-width:0}
.cp162-container-root .cp162-task-body>.cp162-paragraph:first-child{display:inline;margin:0}
.cp162-container-root .cp162-task-body>.cp162-paragraph:not(:first-child){margin-left:0}
.cp162-container-root .cp162-task-check{vertical-align:middle;margin-right:.45em}
.cp162-container-root .cp162-softbreak{white-space:pre}
.cp162-container-root .cp162-source-fragment{min-width:0}
.cp162-container-root .cp162-atomic-host{display:contents}
.cp162-container-root .cp162-setext-heading{margin:.35em 0}
.cp162-container-root .cp162-indented-code{margin:.45em 0}
.cp162-container-root .cp162-alert{margin:.55em 0;padding:.65em .8em;border-left:4px solid currentColor;border-radius:4px}
.cp162-container-root .cp162-alert .md-alert-title{font-weight:700;margin-bottom:.3em;text-transform:uppercase}
.cp162-container-root .cp162-alert .md-alert-body>:first-child{margin-top:0}
.cp162-container-root .cp162-alert .md-alert-body>:last-child{margin-bottom:0}
`;
document.head.appendChild(style);
}
