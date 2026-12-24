import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  paperEditContextValid,
  peIndex,
} from '../core/edit-state.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { eventSig } from '../core/keymap.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  $,
  activeIndex,
  blocks,
  composing,
  editor,
  inPaperMode,
  scroller,
  settings,
  srcGutterInner,
  srcHighlight,
  srcview,
} from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import {
  losslessActiveNormalized,
  losslessSourceHistoryAllowed,
  losslessSyncActiveText,
} from '../document/lossless-bridge.ts';
import { mdMeta } from '../editor/activation.ts';
import { activate, commitMathEdit, deactivate, onEdited } from '../editor/block-lifecycle.ts';
import { cp162RectForSource } from '../editor/containers/projection.ts';
import { editContextInvalidateForMount } from '../editor/edit-session.ts';
import { pushSourceUndo, rememberBeforeSource } from '../editor/history.ts';
import { Editing } from '../core/services/editing.ts';
import { mountDoc } from '../editor/mount.ts';
import { paragraphBindingCall, paragraphBindingMessage } from '../editor/paragraph-binding.ts';
import {
  blockElOf,
  blockIndexOf,
  offsetInBlock,
  paperPointToRaw,
  paperRawToDomPoint,
  renderedPointToRaw,
} from '../editor/rendered-mapping.ts';
import { openStructuredEdit } from '../editor/structured-edit.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { scheduleRenderedViewCenterX, syncViewZoomGeometry } from '../layout/zoom.ts';
import { markdownDirectTokens } from '../markdown/inline-syntax.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';
import { commitCurrent, persist, saveComposing } from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import {
  srcLineIndexAtOffset,
  srcLineMeta,
  srcDropMirror,
  srcRenderDecorations,
  srcScheduleDecorations,
  srcSyncMirrorGeometry,
  srcSyncScroll,
  srcTrackLayout,
  srcUpdateActiveLine,
} from './mirror.ts';
import { content } from '../editor/hollow.ts';
import { reveal, wakeAround } from '../editor/offscreen.ts';

/* ---------- 檢視切換 ---------- */
/* CP128 原始碼模式研究結論：一般編輯器的原始碼模式進入時以渲染視口中心
   與 selection node 映射到 source line，退出時再把 source cursor／視口中心映回渲染節點。
   本專案不複製其程式碼；以下以原生 textarea + clean-room mirror 實作相同行為原則，
   保留瀏覽器原生 IME、Undo 與既有 srcWrap 快捷鍵。 */
export function srcDomPointForOffset(off){
  const i=srcLineIndexAtOffset(off), line=srcHighlight?.children[i]; if(!line) return null;
  let rem=Math.max(0,(Number(off)||0)-srcLineMeta[i].start);
  const w=document.createTreeWalker(line,NodeFilter.SHOW_TEXT); let n;
  while((n=w.nextNode())){ const len=(n.data||'').replace(/\u200b/g,'').length; if(rem<=len) return {node:n,off:Math.min(rem,n.data.length),line}; rem-=len; }
  return {node:line,off:line.childNodes.length,line};
}
export function srcVisualYForOffset(off){
  const p=srcDomPointForOffset(off); if(!p) return 0;
  try{
    const r=document.createRange(); r.setStart(p.node,p.off); r.collapse(true);
    const rr=r.getBoundingClientRect(), lr=p.line.getBoundingClientRect();
    return (p.line as HTMLElement).offsetTop + (rr.height||rr.width ? rr.top-lr.top : 0);
  }catch(_){ return (p.line as HTMLElement).offsetTop||0; }
}
export function srcJumpToOffset(off, center, selectLine, viewportRatio?){
  const v=Math.max(0,Math.min(Number(off)||0,srcview.value.length));
  let end=v;
  if (selectLine){ const nl=srcview.value.indexOf('\n',v); end=nl<0?srcview.value.length:nl; }
  try{ srcview.focus({preventScroll:true}); }catch(_){ srcview.focus(); }
  srcview.setSelectionRange(v,end);
  srcRenderDecorations();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const y=srcVisualYForOffset(v),ratio=Number.isFinite(Number(viewportRatio))?Math.max(.06,Math.min(.94,Number(viewportRatio))):null;
    srcview.scrollTop=Math.max(0,y-(ratio==null?(center===false?24:srcview.clientHeight/2):srcview.clientHeight*ratio));
    srcSyncScroll(); srcUpdateActiveLine();
  }));
}
export function srcFindHeadingOffset(md,title,ord){
  const text=String(md==null?'':md).replace(/\r\n?/g,'\n'), lines=text.split('\n');
  const FEN=/^(```|~~~)\s*([\w-]*)\s*$/; let fence=false,pos=0,seen=0,want=ord||1;
  for(const line of lines){
    if(FEN.test(line)){fence=!fence;pos+=line.length+1;continue;}
    if(!fence){ const m=line.match(/^(#{1,6})\s+(.*)$/); if(m&&m[2]===title&&++seen===want) return pos; }
    pos+=line.length+1;
  }
  return -1;
}
export function srcBlockStarts(arr){ const a=arr||blocks,out=[];let p=0;for(let i=0;i<a.length;i++){out.push(p);p+=String(a[i]).length+(i<a.length-1?1:0);}return out; }
export function srcOffsetToBlock(off,arr){
  const a=arr||blocks, starts=srcBlockStarts(a); if(!a.length) return {i:0,local:0};
  const v=Math.max(0,Number(off)||0); let lo=0,hi=starts.length-1;
  while(lo<=hi){const m=(lo+hi)>>1;if(starts[m]<=v)lo=m+1;else hi=m-1;}
  const i=Math.max(0,Math.min(a.length-1,hi));return {i,local:Math.max(0,Math.min(String(a[i]).length,v-starts[i]))};
}
export function srcBlockGlobalOffset(i,local,arr?){
  const a=arr||blocks;if(!a.length)return 0;
  const n=Math.max(0,Math.min(a.length-1,Number(i)||0)),starts=srcBlockStarts(a);
  return (starts[n]||0)+Math.max(0,Math.min(String(a[n]||'').length,Number(local)||0));
}
export function srcAnchorRatio(v,fallback?){
  const n=Number(v);return Number.isFinite(n)?Math.max(.06,Math.min(.94,n)):(fallback==null?.5:fallback);
}
export function srcRangeRectAt(node,off){
  try{
    if(!node)return null;
    const r=document.createRange();r.setStart(node,Math.max(0,Math.min(node.nodeType===3?node.data.length:node.childNodes.length,Number(off)||0)));r.collapse(true);
    const rs=r.getClientRects(),q=rs&&rs.length?rs[0]:r.getBoundingClientRect();
    if(q&&(q.width||q.height||Number.isFinite(q.top)))return q;
  }catch(_){}
  return null;
}
export function srcRectViewportRatio(rect){
  if(!rect)return null;
  const sr=scroller.getBoundingClientRect(),y=rect.top+(rect.height>0?Math.min(rect.height,24)/2:0);
  if(rect.bottom<sr.top-1||rect.top>sr.bottom+1||rect.right<sr.left||rect.left>sr.right)return null;
  return srcAnchorRatio((y-sr.top)/Math.max(1,sr.height));
}
export function srcRawLocalFromDomPoint(el,node,off,clientX,clientY){
  try{
    if(mathEditEl&&mathEditInfo&&(node===mathEditEl||mathEditEl.contains(node))){
      const i=mathEditInfo.i;
      if(typeof editContextValid==='function'&&!editContextValid(mathEditInfo,i))return {stale:true};
      return {i,off:Math.max(0,Math.min(String(blocks[i]||'').length,mathEditInfo.start+offsetInBlock(mathEditEl,node,off)))};
    }
    const bound=typeof paragraphBindingCall==='function'?paragraphBindingCall('pointToSource',node,off):null;
    if(bound&&bound.handled)return bound.stale||!bound.point?{stale:true}:bound.point;
    const i=blockIndexOf(el);if(i<0)return null;
    if(el.classList.contains('active'))return {i,off:Math.max(0,Math.min(getRawText(el).length,offsetInBlock(el,node,off)))};
    const raw=String(blocks[i]||'');
    const q=paperPointToRaw(el,raw,node,off,clientX,clientY);
    if(q!=null)return {i,off:Math.max(0,Math.min(raw.length,q))};
    const p=renderedPointToRaw(el,raw,node,off);
    if(p){if(p.off!=null)return {i,off:Math.max(0,Math.min(raw.length,p.off))};if(p.tok)return {i,off:Math.max(0,Math.min(raw.length,p.tok.start))};}
  }catch(_){}
  return null;
}
export function srcCaretPointAt(x,y){
  try{
    if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);if(p)return {node:p.offsetNode,off:p.offset};}
    if(document.caretRangeFromPoint){const r=document.caretRangeFromPoint(x,y);if(r)return {node:r.startContainer,off:r.startOffset};}
  }catch(_){}
  return null;
}
export function srcRenderedViewportAnchor(ratio){
  const want=srcAnchorRatio(ratio,.5),sr=scroller.getBoundingClientRect(),er=editor.getBoundingClientRect();
  const left=Math.max(sr.left+12,er.left+8),right=Math.min(sr.right-12,er.right-8),mid=Math.max(left,Math.min(right,(left+right)/2));
  const xs=[mid,Math.max(left,Math.min(right,left+(right-left)*.32)),Math.max(left,Math.min(right,left+(right-left)*.68))];
  const baseY=sr.top+sr.height*want,steps=[0,14,-14,30,-30,52,-52,82,-82,118,-118,166,-166,226,-226];
  for(const dy of steps){
    const y=Math.max(sr.top+3,Math.min(sr.bottom-3,baseY+dy));
    for(const x of xs){
      const p=srcCaretPointAt(x,y);if(!p||!p.node)continue;
      const el=blockElOf(p.node);if(!el||!editor.contains(el)||el.style.display==='none')continue;
      const source=srcRawLocalFromDomPoint(el,p.node,p.off,x,y);
      if(source&&source.stale)return {stale:true};
      if(source&&source.i>=0)return {kind:'viewport',i:source.i,local:source.off,ratio:srcAnchorRatio((y-sr.top)/Math.max(1,sr.height)),offset:srcBlockGlobalOffset(source.i,source.off)};
    }
  }
  const els=[...editor.children].filter(el=>(el as HTMLElement).style.display!=='none');if(!els.length)return {kind:'viewport',i:0,local:0,ratio:want,offset:0};
  let best=els[0],dist=Infinity;
  for(const el of els){const r=el.getBoundingClientRect(),d=baseY<r.top?r.top-baseY:baseY>r.bottom?baseY-r.bottom:0;if(d<dist){dist=d;best=el;}}
  const i=blockIndexOf(best),r=best.getBoundingClientRect(),raw=String(blocks[i]||''),frac=r.height>1?Math.max(0,Math.min(1,(baseY-r.top)/r.height)):0;
  const local=Math.round(raw.length*frac);
  return {kind:'viewport',i,local,ratio:want,offset:srcBlockGlobalOffset(i,local)};
}
export function srcRenderedFocusAnchor(viewAnchor){
  const sr=scroller.getBoundingClientRect();
  const pe=$('#pe-text');
  if(pe&&peIndex>=0&&document.activeElement===pe&&paperEditContextValid()){
    const el=editor.children[peIndex],r=el&&el.getBoundingClientRect();
    if(r&&r.bottom>=sr.top&&r.top<=sr.bottom){const local=pe.selectionDirection==='backward'?pe.selectionStart:pe.selectionEnd;return {kind:'caret',i:peIndex,local,ratio:srcAnchorRatio(((Math.max(sr.top,Math.min(sr.bottom,r.top+r.height/2)))-sr.top)/Math.max(1,sr.height)),offset:srcBlockGlobalOffset(peIndex,local)};}
  }
  const sel=getSelection();if(!sel||!sel.rangeCount||!sel.focusNode)return viewAnchor;
  const node=sel.focusNode,off=sel.focusOffset,el=blockElOf(node);if(!el||!editor.contains(el))return viewAnchor;
  const rect=srcRangeRectAt(node,off),vr=srcRectViewportRatio(rect);if(vr==null)return viewAnchor;
  const source=srcRawLocalFromDomPoint(el,node,off,rect?rect.left:undefined,rect?rect.top:undefined);
  if(source&&source.stale)return {stale:true};
  if(!source||source.i<0)return viewAnchor;
  return {kind:'caret',i:source.i,local:source.off,ratio:vr,offset:srcBlockGlobalOffset(source.i,source.off)};
}
export function srcCaptureRenderedSwitchAnchor(){
  const viewport=srcRenderedViewportAnchor(.5),focus=srcRenderedFocusAnchor(viewport);
  if(viewport&&viewport.stale||focus&&focus.stale)return {viewport,focus,chosen:{stale:true}};
  return {viewport,focus,chosen:focus&&focus.kind==='caret'?focus:viewport};
}
export function srcResolveRenderedAnchor(anchor){
  if(!anchor)return {kind:'viewport',i:0,local:0,ratio:.5,offset:0};
  const i=Math.max(0,Math.min(Math.max(0,blocks.length-1),Number(anchor.i)||0)),local=Math.max(0,Math.min(String(blocks[i]||'').length,Number(anchor.local)||0));
  return {...anchor,i,local,ratio:srcAnchorRatio(anchor.ratio,.5),offset:srcBlockGlobalOffset(i,local)};
}
export function srcSourceViewportAnchor(ratio){
  const want=srcAnchorRatio(ratio,.5),y=srcview.scrollTop+srcview.clientHeight*want,els=[...srcHighlight.children];let i=Math.max(0,els.length-1);
  for(let k=0;k<els.length;k++){if(y<(els[k] as HTMLElement).offsetTop+(els[k] as HTMLElement).offsetHeight){i=k;break;}}
  return {kind:'viewport',offset:Math.max(0,Math.min(srcview.value.length,srcLineMeta[i]?.start||0)),ratio:want};
}
export function srcSourceFocusAnchor(viewAnchor){
  const off=srcview.selectionDirection==='backward'?srcview.selectionStart:srcview.selectionEnd,y=srcVisualYForOffset(off)-srcview.scrollTop;
  if(y<-2||y>srcview.clientHeight+2)return viewAnchor;
  return {kind:'caret',offset:Math.max(0,Math.min(srcview.value.length,off)),ratio:srcAnchorRatio(y/Math.max(1,srcview.clientHeight),.5)};
}
export function srcRenderedPointRectBase(i,local){
  const bound=typeof paragraphBindingCall==='function'?paragraphBindingCall('sourceToPoint',i,local):null;
  if(bound&&bound.handled)return bound.stale||!bound.point?null:srcRangeRectAt(bound.point.node,bound.point.off);
  const el=editor.children[i];if(!el)return null;content(el);const raw=String(blocks[i]||'');
  try{
    const p=paperRawToDomPoint(el,raw,Math.max(0,Math.min(raw.length,local)));
    if(p&&p.node){const q=srcRangeRectAt(p.node,p.off);if(q&&(q.width||q.height))return q;}
  }catch(_){}
  const r=el.getBoundingClientRect(),frac=raw.length?Math.max(0,Math.min(1,local/raw.length)):0;
  return {top:r.top+r.height*frac,bottom:r.top+r.height*frac,left:r.left,right:r.right,width:r.width,height:0};
}
export function srcScrollRenderedAnchor(anchor){
  const a=srcResolveRenderedAnchor(anchor);wakeAround(a.i);const r=srcRenderedPointRect(a.i,a.local),sr=scroller.getBoundingClientRect();if(!r)return false;
  const y=r.top+(r.height>0?Math.min(r.height,24)/2:0),desired=sr.top+sr.height*a.ratio;
  scroller.scrollTop=Math.max(0,scroller.scrollTop+y-desired);return true;
}
export function srcScrollSelectionToRatio(ratio){
  const sel=getSelection();if(!sel||!sel.rangeCount||!sel.focusNode)return false;const at=srcRangeRectAt(sel.focusNode,sel.focusOffset),r=at&&(at.width||at.height||at.top||at.left)?at:blockElOf(sel.focusNode)?.getBoundingClientRect(),sr=scroller.getBoundingClientRect();if(!r)return false;   // 游標在空白行時，瀏覽器給的是全部為 0 的位置，改用那一段的
  const y=r.top+(r.height>0?Math.min(r.height,24)/2:0),desired=sr.top+sr.height*srcAnchorRatio(ratio,.5);
  scroller.scrollTop=Math.max(0,scroller.scrollTop+y-desired);return true;
}
export let srcRestoreSeq=0;
export function srcRestoreRenderedAnchor(anchor){
  const a=srcResolveRenderedAnchor(anchor),seq=++srcRestoreSeq,isPaper=typeof inPaperMode==='function'&&inPaperMode();
  const apply=()=>{if(seq!==srcRestoreSeq||settings.srcmode)return;if(a.kind==='caret'&&!isPaper&&editor.children[a.i]){const raw=blocks[a.i]??'';if(structuredBlockParts(raw))openStructuredEdit(a.i,a.local,true);else activate(a.i,a.local);requestAnimationFrame(()=>{if(seq===srcRestoreSeq&&!settings.srcmode)srcScrollSelectionToRatio(a.ratio);});}else srcScrollRenderedAnchor(a);};
  /* mountDoc() 返回時一般 block 幾何已可量測，先同步對位，不能把正確位置完全
     押在下一個 rAF；CPU 忙碌或背景分頁時，延後的 rAF 會讓切換後短暫停在舊章節，
     甚至被後續操作視為新的視口。雙 rAF 與 Paper 延遲校準仍保留作 layout 後修正。 */
  apply();
  if(a.kind!=='caret'||isPaper)srcview.blur();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    apply();
    /* 視口導向不應重新啟用任何段落。舊版 editor.focus() 會讓仍留在畫面外的
       DOM Selection 觸發 onSelectionChange，反而把第 1 段或舊段落打開。 */
    if(a.kind!=='caret'||isPaper)srcview.blur();
  }));
  if(isPaper)setTimeout(()=>{if(seq===srcRestoreSeq&&!settings.srcmode)srcScrollRenderedAnchor(a);},500);
}
export let srcHistoryFile = null;
export function srcAdoptHistoryFile(file){
  if (file === srcHistoryFile) return;
  if (srcHistoryFile && srcview.parentNode){
    // Chromium 對同值設定 .value 不會清原生 undo；新舊 Markdown 的
    // 換行位元組不同卻可能投影成完全相同的文字。復掛同一顆節點，保留
    // 監聽器、屬性與 mirror，不碰同檔換模式、尋找欄或未提交的編輯框。
    const parent = srcview.parentNode, next = srcview.nextSibling;
    srcview.remove();
    parent.insertBefore(srcview, next);
  }
  srcHistoryFile = file;
}
export function cmdSrcMode(){
  if (typeof saveComposing === 'function' && saveComposing()) return false;
  if (!settings.srcmode){
    /* CP143:先擷取「目前可見內容」與可見游標，再提交局部編輯。舊版無條件信任
       activeIndex；使用者只要滾動、沒有重新點擊，過期游標就會把 Source Mode 拉回
       先前章節。現在只有仍在視口內的游標可優先，否則以視口中央的真實 DOM 點為準。 */
    const captured=srcCaptureRenderedSwitchAnchor();
    if(captured.chosen&&captured.chosen.stale){paragraphBindingMessage();return false;}
    if (typeof Editing.commitPaperEdit === 'function') Editing.commitPaperEdit();
    if (commitMathEdit() === false) return false;
    exitTableEdit();
    deactivate(true);
    commitCurrent();
    if(typeof editContextInvalidateForMount==='function')editContextInvalidateForMount('source-enter');
    const anchor=srcResolveRenderedAnchor(captured.chosen);
    srcAdoptHistoryFile(activeFile());
    srcview.value = losslessActiveNormalized();
    rememberBeforeSource(srcview.value);
    settings.srcmode = true;
    document.body.classList.add('srcmode');
    $('#btn-src').classList.add('on');
    srcJumpToOffset(anchor.offset,true,false,anchor.ratio);
    if (typeof srcTrackLayout==='function') srcTrackLayout(96);
  } else {
    /* 游標若仍在 Source 視口內就代表目前編輯位置；若使用者只滾動而游標已離屏，
       以目前 Source 視口中央為權威，避免退出後跳回舊游標所在章節。input 後立即
       切換時先同步重建 mirror，不能讓尚未執行的 rAF 裝飾留下過期行高／offset。 */
    srcRenderDecorations();
    const viewport=srcSourceViewportAnchor(.5),anchor=srcSourceFocusAnchor(viewport);
    settings.srcmode = false;
    document.body.classList.remove('srcmode');
    $('#btn-src').classList.remove('on');
    srcDropMirror();
    const f = activeFile();
    if (f) f.content = losslessSyncActiveText(srcview.value, 'source-exit');
    pushSourceUndo(srcview.value);
    mountDoc(srcview.value, true);   // 位置由下面的 srcRestoreRenderedAnchor 對準
    schedulePaginate();
    Workbench.updateCounts(); Workbench.renderSidebar();
    syncViewZoomGeometry();
    scheduleRenderedViewCenterX(true);
    const q=srcOffsetToBlock(anchor.offset,blocks);
    srcRestoreRenderedAnchor({kind:anchor.kind,i:q.i,local:q.local,ratio:anchor.ratio,offset:anchor.offset});
    requestAnimationFrame(() => scheduleRenderedViewCenterX(true));
  }
  persist();
}
export let srcNativeHistoryInputSeq=0;
export function srcNativeHistoryTarget(){
  const ae=document.activeElement;
  if (ae && ae!==srcview){
    const tag=String(ae.tagName||'').toLowerCase(),type=String((ae as HTMLInputElement).type||'text').toLowerCase();
    const textInput=tag==='textarea'||(tag==='input'&&!/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(type));
    if (textInput || (ae as HTMLElement).isContentEditable) return ae;
  }
  return srcview;
}
export function srcRunNativeHistory(kind){
  const op=kind==='redo'?'redo':'undo';
  if (!settings.srcmode || !srcview) return false;
  const target=srcNativeHistoryTarget(),isSource=target===srcview;
  const before=isSource?srcview.value:('value' in target?String(target.value):String(target.textContent||''));
  const start=isSource?srcview.selectionStart:null,end=isSource?srcview.selectionEnd:null;
  const direction=isSource?(srcview.selectionDirection||'none'):null,inputSeq=srcNativeHistoryInputSeq;
  try{
    try{(target as HTMLElement).focus({preventScroll:true});}catch(_){(target as HTMLElement).focus();}
    if (isSource && start!=null) srcview.setSelectionRange(start,end,direction);
    // 選單可能先拿走焦點；先回到來源欄，再詢問目前可執行的原生步驟。
    if (isSource && typeof losslessSourceHistoryAllowed === 'function' && !losslessSourceHistoryAllowed(op)){
      toast(TT('這一步屬於其他文件，未套用','This step belongs to another document and was not applied.'));
      return false;
    }
    if (document.execCommand) document.execCommand(op);
  }catch(_){}
  const after=isSource?srcview.value:('value' in target?String(target.value):String(target.textContent||''));
  if (after!==before){
    if (isSource){
      /* Chromium 通常會同步發 input(historyUndo/historyRedo)；若宿主沒有發，
         這裡補齊 dirty／語法鏡像，不重複建立另一套歷史。 */
      if (srcNativeHistoryInputSeq===inputSeq){ onEdited(); srcScheduleDecorations(); }
      srcUpdateActiveLine();
    }
    if (typeof Workbench.tbUpdateHistory==='function') Workbench.tbUpdateHistory();
    return true;
  }
  toast(op==='undo'?'沒有可復原的步驟':'沒有可重做的步驟');
  if (typeof Workbench.tbUpdateHistory==='function') Workbench.tbUpdateHistory();
  return false;
}
/* 原始碼模式:格式／儲存／切換仍走 app shortcut；Undo/Redo 明確轉送到
   textarea 原生歷史，避免 Electron 選單或工具列誤入一般 Markdown undoStack。 */
export const SRC_SAFE_SIGS = new Set([
  'M-KeyB','M-KeyI','M-KeyU','M-KeyE','MS-Backquote','MS-KeyX','CS-Backquote','AS-Digit5',
  'MS-KeyH','MC-KeyM','M-KeyK','M-KeyS','M-Slash','MS-KeyL','MA-Digit0',
  'M-KeyZ','MS-KeyZ','MS-KeyS','M-KeyJ',   /* CP104:另存副本與跳至選取在原始碼模式同樣安全 */
]);
/* CP104(T9 第二輪):⌘J 跳至選取(官方 §30.2)。渲染模式:優先捲動目前 selection
   焦點節點所在元素至視窗中央;無選取則退回作用中區塊,再退回文件頂。
   原始碼模式:以游標前行數 × 行高估算,置中 textarea 捲動(textarea 無 Range 幾何)。 */
export function cmdJumpToSelection(){
  if (settings.srcmode){
    srcJumpToOffset(srcview.selectionStart || 0, true, false);
    return;
  }
  const sel = getSelection();
  let el = null;
  if (sel && sel.rangeCount && sel.focusNode){
    const n = sel.focusNode;
    el = n.nodeType === 3 ? n.parentElement : n;
    if (el && !editor.contains(el) && !el.closest('#pe-text, .math-edit')) el = null;
  }
  if (!el && activeIndex >= 0 && editor.children[activeIndex]) el = editor.children[activeIndex];
  if (!el) el = editor.firstElementChild;
  if (el) reveal(el, { block:'center', behavior:'smooth' });
}
/* 1.2.7：窄於 700 像素（手機）時，一般模式的檔案欄平常收起；按側邊欄按鈕時從左邊滑出、
   蓋在編輯區上，選了檔案或點回編輯區就收回。不改使用者存的「側邊欄」設定。
   國際論文的左右／上下排列另由 22.js 處理（ekd-split-narrow）。 */
export function ekdNarrowSync(){
  const body = document.body; if (!body) return;
  const narrow = window.innerWidth < 700;
  if (body.classList.contains('ekd-narrow') !== narrow){ body.classList.toggle('ekd-narrow', narrow); body.classList.remove('ekd-sb-peek'); }
  if (narrow){ const tb = document.getElementById('titlebar'); if (tb) document.documentElement.style.setProperty('--ekd-sb-top', Math.round(tb.getBoundingClientRect().bottom) + 'px'); }
}
export function cmdSidebar(){
  if (document.body.classList.contains('ekd-narrow') && !document.body.classList.contains('cp171-split')){
    ekdNarrowSync(); document.body.classList.toggle('ekd-sb-peek'); return;
  }
  settings.sidebar = !settings.sidebar;
  document.body.classList.toggle('no-sidebar', !settings.sidebar);
  $('#btn-sidebar').classList.toggle('on', settings.sidebar);
  /* CP161.1：側邊欄有 0.2 秒 margin 動畫，普通 Markdown 的 editor 寬度常維持
     不變，因此只監看 editor 的 ResizeObserver 不一定會收到通知。於動畫起點、下一幀
     與結束後各重建一次顯示縮放幾何，確保任何倍率下 viewport 中心都不被側欄推歪。 */
  if (typeof syncViewZoomGeometry === 'function'){
    syncViewZoomGeometry();
    scheduleRenderedViewCenterX(true);
    requestAnimationFrame(() => { syncViewZoomGeometry(); scheduleRenderedViewCenterX(true); });
    setTimeout(() => { syncViewZoomGeometry(); scheduleRenderedViewCenterX(true); }, 240);
  }
  /* Source Mode 的 sidebar 已改為原子切換。先讀一次 sidebar 幾何強制套用
     class 變更，再同步 mirror；如此在 cmdSidebar() 返回前就沒有「新 textarea
     寬度／舊 mirror 寬度」的可互動空窗。後續短交易只負責 scroll／gutter 收尾。 */
  if (settings.srcmode){
    const __sb=$('#sidebar'); if (__sb) void __sb.offsetWidth;
    if (typeof srcSyncMirrorGeometry === 'function') srcSyncMirrorGeometry(false);
  }
  if (typeof srcTrackLayout === 'function') srcTrackLayout(96);
  persist();
}
export function cmdFocusMode(){
  settings.focus = !settings.focus;
  document.body.classList.toggle('focusmode', settings.focus);
  toast(settings.focus ? '焦點模式:開' : '焦點模式:關');
  persist();
}
export function cmdTypewriter(){
  settings.typewriter = !settings.typewriter;
  toast(settings.typewriter ? '打字機模式:開' : '打字機模式:關');
  persist();
}
/* T8 v1.1(CP102):md-meta 語法顯隱試點的選單開關 — 委派 __T8_MDMETA__.setEnabled
   (persist+重掛當前檔即時生效);paper 主題下渲染閘門使其不生效,但設定仍保存。
   切換會重掛整份文件,先把未提交的行內編輯/表格編輯/原始碼塊落地,防 stale 宿主。 */
export function cmdMdMetaPilot(){
  if (mathEditEl) commitMathEdit();
  exitTableEdit();
  deactivate(true);
  const on = mdMeta
    ? mdMeta.setEnabled(settings.mdMetaPilot !== true)
    : false;
  toast(on ? TT('md-meta 語法顯隱：開（實驗）','md-meta reveal: on (experimental)')
           : TT('md-meta 語法顯隱：關','md-meta reveal: off'));
  Workbench.buildMenubar();
}

/* Source viewport must resolve a hidden shadow block through its projected fragment. */
export function srcRenderedPointRect(i,local){return cp162RectForSource(i,local)||srcRenderedPointRectBase(i,local);}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
scroller.addEventListener('wheel',()=>{srcRestoreSeq++;},{passive:true});
scroller.addEventListener('pointerdown',()=>{srcRestoreSeq++;},{passive:true});
window.__CP143_SOURCE_VIEWPORT__=Object.freeze({
  checkpoint:'CP143',version:'0.9.124',policy:'visible-caret-else-viewport',
  captureRendered:srcCaptureRenderedSwitchAnchor,
  renderedViewport:srcRenderedViewportAnchor,
  sourceViewport:srcSourceViewportAnchor,
  sourceFocus:srcSourceFocusAnchor,
});
srcview.addEventListener('input', () => { srcNativeHistoryInputSeq++; onEdited(); srcScheduleDecorations(); });
srcview.addEventListener('scroll', srcSyncScroll, {passive:true});
srcview.addEventListener('click', srcUpdateActiveLine);
srcview.addEventListener('keyup', srcUpdateActiveLine);
srcview.addEventListener('select', srcUpdateActiveLine);
srcview.addEventListener('pointerdown',()=>{ if(settings.srcmode) srcSyncMirrorGeometry(false); },{capture:true});
new ResizeObserver(()=>{ if(settings.srcmode) srcTrackLayout(80); }).observe(srcview);
window.__CP171_SOURCE_MODE_HISTORY_GEOMETRY__=Object.freeze({
  checkpoint:'CP171',version:'1.1.7.5',scope:'all-source-modes',
  historyOwner:'mode-not-transient-focus',mirror:'fractional-padding-box-each-layout-frame',
  fontOwner:'src-shell-shared-font-metrics',syntaxPaint:'plain-text-css-custom-highlight',
  canonicalMarkdownChanged:false,revtexEmitterChanged:false,
  syncNow:()=>srcSyncMirrorGeometry(true),track:ms=>srcTrackLayout(ms)
});
srcview.addEventListener('keydown', e => {
  if (composing || e.keyCode === 229) return;
  if (SRC_SAFE_SIGS.has(eventSig(e))){
    /* CP127.1:原始碼文字框已自行處理安全快捷鍵。若不阻止冒泡，⌘/ 退出後
       settings.srcmode 已變 false，document 層會把同一事件再執行一次，立刻重新進入。 */
    e.stopPropagation();
    Workbench.handleShortcut(e);
  }
});
window.addEventListener('resize', ekdNarrowSync);
document.addEventListener('DOMContentLoaded', ekdNarrowSync);
document.addEventListener('click', e => {
  const body = document.body;
  if (!body.classList.contains('ekd-sb-peek')) return;
  const t = e.target;
  if ((t as HTMLElement).closest && ((t as HTMLElement).closest('.file-item, .outline-item') || (!(t as HTMLElement).closest('#sidebar') && !(t as HTMLElement).closest('#btn-sidebar')))) body.classList.remove('ekd-sb-peek');
}, true);
}
