import { setCaretRange } from '../../core/caret.ts';
import { mathEditEl, mathEditInfo, peIndex, tableEdit } from '../../core/edit-state.ts';
import { activeIndex, blocks, editor, inPaperMode, setSuppressSel, settings, suppressSel } from '../../core/state.ts';
import { cp162Audit } from '../../document/containers.ts';
import { pendingLocalEditSource, serialize } from '../../document/current-text.ts';
import { losslessSyncActiveText } from '../../document/lossless-bridge.ts';
import { cp162C2ContextForPoint, setCp162C2EditContext } from './edit-context.ts';
import {
  cp190BindCodeSnapshots,
  cp190CodePointToRaw,
  cp190CodeRawToDom,
  cp191ApplyPaper,
  cp191ClearPaper,
  cp191ForgetPaper,
} from './paragraph-plans.ts';
import {
  cp162PaperProjectionForbidden,
  cp191BindParagraphs,
  cp191Dispatch,
  cp191PaperGroups,
  cp191UnbindWithin,
  cp191View,
} from './view.ts';
import { assembleRawCopy } from '../copy-source.ts';
import { decorateTwThesis } from '../decorate-thesis.ts';
import { markUndoPlace, pushUndo } from '../history.ts';
import { replaceInSource, selectionInSource, sourceOf } from '../selection-source.ts';
import { content } from '../hollow.ts';
import { mergeGuess, wake } from '../offscreen.ts';
import { Editing } from '../../core/services/editing.ts';
import { blockElOf, offsetInBlock, paperRawToDomPoint, renderedPointToRaw } from '../rendered-mapping.ts';
import { schedulePaginate } from '../../layout/schedule.ts';
import { cp191PendingPlans } from '../../markdown/containers/inline.ts';
import {
  cp162Applying,
  cp162Ast,
  cp162Clamp,
  cp162DetachedProjection,
  cp162DirtyWindow,
  cp162FallbackCount,
  cp162Frame,
  cp162LastBlocks,
  cp162LastDirtyWindow,
  cp162LastUpdate,
  cp162Parse,
  cp162Projection,
  cp162Suspending,
  cp162UpdateAst,
  setCp162Applying,
  setCp162Ast,
  setCp162Frame,
  setCp162LastBlocks,
  setCp162LastDirtyWindow,
  setCp162LastStats,
  setCp162LastUpdate,
  setCp162Projection,
  setCp162Suspending,
} from '../../markdown/containers/parse.ts';
import { cp162HasDeepSemantics, cp162RenderNode } from '../../markdown/containers/render.ts';
import { markdownOptions } from '../../markdown/profile-options.ts';
import { withReferencePass } from '../../markdown/reference-pass.ts';
import { renderBlockHTML } from '../../markdown/render.ts';
import { structuredBlockParts } from '../../markdown/structured-lines.ts';

export function cp162CanApply(){
  if(cp162Applying||cp162Suspending||settings.srcmode||activeIndex>=0)return false;
  if(typeof mathEditEl!=='undefined'&&mathEditEl)return false;
  if(typeof tableEdit!=='undefined'&&tableEdit)return false;
  if(typeof peIndex!=='undefined'&&peIndex>=0)return false;
  return !!(editor&&editor.children&&editor.children.length===blocks.length);
}
/* 從第 a 段到第 b 段的元素。editor.children[i] 在 DOM 變動後要從頭數起，逐段取會愈長愈慢；沿著兄弟走就不必。 */
function cp162Rows(a,b){const out=[];let el=editor.children[a];for(let i=a;i<=b;i++){out.push(el);el=el&&el.nextElementSibling;}return out;}
function cp162RestoreBlock(i,el=editor.children[i]){
  if(!el)return;wake(el);
  el.classList.remove('cp162-container-root','cp162-source-shadow');
  delete (el as HTMLElement).dataset.cp162Root;delete (el as HTMLElement).dataset.cp162ShadowOf;delete (el as HTMLElement).dataset.cp162RangeEnd;
  cp191UnbindWithin(el);el.removeAttribute('aria-hidden');el.innerHTML=renderBlockHTML(blocks[i]??'');
}
function cp162DetachProjection(p,cache,rows=cp162Rows(p.start,p.end),first=p.start){
  setCp162Suspending(true);
  try{
    const root=rows[p.start-first],host=root&&root.firstElementChild?root.firstElementChild:null;
    cp191UnbindWithin(host);if(cache&&host)host.remove();
    withReferencePass(()=>{for(let i=p.start;i<=p.end;i++)cp162RestoreBlock(i,rows[i-first]);});
    const saved=cache&&host?{...p,host}:null;if(saved)cp162DetachedProjection.set(p.nodeId,saved);return saved;
  }finally{setCp162Suspending(false);}
}
function cp162ClearProjection(){
  if(cp162Projection.length){
    const rows=[...editor.children];
    withReferencePass(()=>{for(const p of cp162Projection)cp162DetachProjection(p,false,rows,0);});
    setCp162Projection([]);delete editor.dataset.cp162ContainerAst;
  }
  cp162DetachedProjection.clear();
}
/* 整份文件馬上要換掉時用：只收掉登記，不把每一段畫回原樣（畫完也是立刻丟棄）。
   呼叫的人必須緊接著清空編輯區。 */
export function cp162Discard(){
  if(cp191PaperGroups.size)cp191ForgetPaper();
  if(cp162Frame){cancelAnimationFrame(cp162Frame);setCp162Frame(0);}
  for(const p of cp162Projection)cp191UnbindWithin(editor.children[p.start]);
  setCp162Projection([]);delete editor.dataset.cp162ContainerAst;cp162DetachedProjection.clear();
}
export function cp162SuspendForBlock(i){
  if(cp162Frame){cancelAnimationFrame(cp162Frame);setCp162Frame(0);}
  const p=cp162Projection.find(x=>i>=x.start&&i<=x.end);if(!p)return false;
  cp162DetachProjection(p,true);setCp162Projection(cp162Projection.filter(x=>x!==p));
  if(!cp162Projection.length)delete editor.dataset.cp162ContainerAst;return true;
}
function cp162DomKey(node){return node&&node.nodeType===1?node.getAttribute('data-cp162-node-id'):null;}
function cp162DomCompatible(a,b){
  if(!a||!b||a.nodeType!==b.nodeType)return false;if(a.nodeType===3||a.nodeType===8)return true;
  if(a.nodeType!==1)return true;return a.tagName===b.tagName&&!cp162DomKey(a)&&!cp162DomKey(b);
}
function cp162SyncAttrs(dst,src){
  for(const a of [...dst.attributes])if(!src.hasAttribute(a.name))dst.removeAttribute(a.name);
  for(const a of [...src.attributes])if(dst.getAttribute(a.name)!==a.value)dst.setAttribute(a.name,a.value);
  if(dst instanceof HTMLInputElement){dst.checked=src.checked;dst.value=src.value;}
}
function cp162CollectKeyed(root){const m=new Map();if(root&&cp162DomKey(root))m.set(cp162DomKey(root),root);for(const el of root&&root.querySelectorAll?root.querySelectorAll('[data-cp162-node-id]'):[])m.set(cp162DomKey(el),el);return m;}
/* 內容、屬性、順序都相同的一整塊不必逐一走訪；只剩勾選框的狀態不在屬性裡，要另外對齊。
   長清單改一項時，其餘幾百項都走這裡。 */
function cp162MorphSame(dst,src,stats){
  if(dst instanceof HTMLInputElement||!dst.isEqualNode(src))return false;
  stats.preservedHosts+=dst.querySelectorAll('[data-cp162-node-id]').length;
  const from=src.querySelectorAll('input');dst.querySelectorAll('input').forEach((el,k)=>{el.checked=from[k].checked;el.value=from[k].value;});
  return true;
}
function cp162MorphDom(dst,src,keyed,stats){
  if(dst.nodeType!==src.nodeType){const n=src.cloneNode(true);dst.replaceWith(n);stats.created++;return n;}
  if(dst.nodeType===3||dst.nodeType===8){if(dst.nodeValue!==src.nodeValue)dst.nodeValue=src.nodeValue;return dst;}
  if(dst.nodeType!==1)return dst;
  if(dst.tagName!==src.tagName){const n=src.cloneNode(true);dst.replaceWith(n);stats.created++;return n;}
  if(cp162MorphSame(dst,src,stats))return dst;
  cp162SyncAttrs(dst,src);const fresh=[...src.childNodes];let cursor=dst.firstChild;
  for(const f of fresh){
    let target=null,key=cp162DomKey(f);
    if(key){const old=keyed.get(key);if(old&&old!==dst&&old.tagName===f.tagName&&!old.contains(dst)){target=old;stats.preservedHosts++;}}
    if(!target&&cursor&&cp162DomCompatible(cursor,f))target=cursor;
    if(!target){target=f.cloneNode(true);stats.created++;dst.insertBefore(target,cursor);}else{
      if(target!==cursor)dst.insertBefore(target,cursor);target=cp162MorphDom(target,f,keyed,stats);
    }
    cursor=target.nextSibling;
  }
  while(cursor){const next=cursor.nextSibling;cursor.remove();stats.removed++;cursor=next;}return dst;
}
function cp162FreshHost(n){
  const t=document.createElement('template');t.innerHTML=cp162RenderNode(n,0).trim();
  if(t.content.childElementCount===1)return t.content.firstElementChild;
  const w=document.createElement('div');w.className='cp162-render-host';w.setAttribute('data-cp162-node-id',n.id);w.setAttribute('data-cp162-node-type',n.type);w.append(t.content);return w;
}
function cp162MorphHost(oldHost,freshHost,stats){
  if(!oldHost||oldHost.tagName!==freshHost.tagName||cp162DomKey(oldHost)!==cp162DomKey(freshHost)){stats.created++;return freshHost;}
  const keyed=cp162CollectKeyed(oldHost);stats.preservedHosts++;return cp162MorphDom(oldHost,freshHost,keyed,stats);
}
function cp162ProjectionAffected(n,dirty){
  if(!dirty||!dirty.changed)return false;return n.blockRange.end>=dirty.newStart&&n.blockRange.start<=dirty.newEnd;
}
function cp162ClearOldShadowRange(p,newStart,newEnd){
  if(!p)return;for(let i=p.start;i<=p.end;i++)if(i!==p.start&&(i<newStart||i>newEnd))cp162RestoreBlock(i);
}
/* rows 是整批處理時的段落元素名單（editor.children 的複本）；整批處理的人最後會一次登記全部段落，這裡就不重複登記。 */
export function cp162InstallProjection(n,active,cached,morphStats,rows=null){
  const a=n.blockRange.start,b=n.blockRange.end;if(a<0||b<a||b>=(rows||editor.children).length)return null;
  const own=rows?rows.slice(a,b+1):cp162Rows(a,b);
  let oldHost=null;
  if(active&&active.start===a){oldHost=own[0]&&own[0].firstElementChild;cp162ClearOldShadowRange(active,a,b);}
  else if(active){cp162DetachProjection(active,true);cached=cp162DetachedProjection.get(n.id)||cached;}
  if(!oldHost&&cached&&cached.host)oldHost=cached.host;
  const fresh=cp162FreshHost(n),host=oldHost?cp162MorphHost(oldHost,fresh,morphStats):fresh;
  const root=own[0];if(b>a)mergeGuess(own as HTMLElement[]);root.replaceChildren(host);cp190BindCodeSnapshots(host);if(!rows)cp191BindParagraphs(host);root.classList.remove('cp162-source-shadow');root.classList.add('cp162-container-root');
  (root as HTMLElement).dataset.cp162Root=n.id;(root as HTMLElement).dataset.cp162RangeEnd=String(b);delete (root as HTMLElement).dataset.cp162ShadowOf;root.removeAttribute('aria-hidden');
  for(let i=a+1;i<=b;i++){const el=own[i-a];el.classList.remove('cp162-container-root');el.classList.add('cp162-source-shadow');(el as HTMLElement).dataset.cp162ShadowOf=String(a);delete (el as HTMLElement).dataset.cp162Root;delete (el as HTMLElement).dataset.cp162RangeEnd;el.setAttribute('aria-hidden','true');}
  cp162DetachedProjection.delete(n.id);return {start:a,end:b,nodeId:n.id,type:n.type};
}
function cp130ProjectionBookmark(){
  const s=getSelection();if(!s||!s.rangeCount)return null;
  const a=cp162PointToRaw(s.anchorNode,s.anchorOffset)||cp162NormalPointToRaw(s.anchorNode,s.anchorOffset);
  const f=cp162PointToRaw(s.focusNode,s.focusOffset)||cp162NormalPointToRaw(s.focusNode,s.focusOffset);
  return a&&f?{anchor:a,focus:f}:null;
}
function cp130RestoreProjectionBookmark(bookmark){
  if(!bookmark)return false;
  const point=p=>{
    const q=cp162RawToDomPoint(p.i,p.off);if(q&&q.node)return q;
    const el=editor.children[p.i];if(!el||el.classList.contains('cp162-source-shadow'))return null;content(el);
    try{return paperRawToDomPoint(el,String(blocks[p.i]??''),p.off);}catch(_){return null;}
  };
  const a=point(bookmark.anchor),f=point(bookmark.focus);if(!a?.node||!f?.node)return false;
  try{
    setSuppressSel(suppressSel + 1);
    getSelection().setBaseAndExtent(a.node,a.off,f.node,f.off);
    return true;
  }catch(_){return false;}
  finally{requestAnimationFrame(()=>{setSuppressSel(Math.max(0,suppressSel-1));});}
}
export function cp162Apply(){
  setCp162Frame(0);
  /* CP162R1 — Paper／TW_THESIS pagination owns a flat direct-child measurement DOM.
     CP162A incorrectly replaced that DOM with one recursive host plus display:none
     source shadows. The paginator then measured a different flow tree, shifting page
     breaks, TOC/LOF/LOT folios and every later physical page. Keep the compatibility
     AST available, but never install its visual projection in any Paper/TW_THESIS mode. */
  if(cp162PaperProjectionForbidden()){
    const hadProjection=cp162Projection.length>0;
    if(hadProjection)cp162ClearProjection();
    const dirty=cp162DirtyWindow(cp162LastBlocks,blocks);
    if(!cp162Ast||dirty.changed)setCp162Ast(cp162Parse(blocks,{strict:false}));
    setCp162LastBlocks(blocks.slice());setCp162LastDirtyWindow(dirty);
    setCp162LastStats({...(cp162Ast&&cp162Ast.stats?cp162Ast.stats:{}),projectionMs:0,projections:0,
      parseMode:'paper-isolated',paperProjectionIsolated:true,astReused:!dirty.changed,
      dirtyWindow:dirty,updatedProjectionRoots:0,untouchedProjectionRoots:0,
      preservedDomHosts:0,createdDomNodes:0,removedDomNodes:0,fallback:null});
    delete editor.dataset.cp162ContainerAst;
    const inlineChanged=cp191ApplyPaper();
    if(hadProjection||inlineChanged){
      if(typeof decorateTwThesis==='function')decorateTwThesis();
      if(typeof schedulePaginate==='function')schedulePaginate();
    }
    return false;
  }
  if(cp191PaperGroups.size)cp191ClearPaper();
  if(!cp162CanApply())return false;
  const bookmark=cp130ProjectionBookmark();
  setCp162Applying(true);const t0=performance.now();
  try{
    const dirty=cp162DirtyWindow(cp162LastBlocks,blocks);
    if(dirty.changed&&typeof losslessSyncActiveText==='function')losslessSyncActiveText(serialize(),'cp162-local-reparse');
    let update;
    if(!dirty.changed&&cp162Ast)update={ast:cp162Ast,mode:'reuse',dirty,stableNodes:cp162Ast.stats?cp162Ast.stats.nodes:0,localBlocks:0,stableDirtyNodes:0,stableDirtyUnchanged:0,stableDirtyChangedShells:0,fallback:null};
    else update=cp162UpdateAst(cp162Ast,cp162LastBlocks,blocks,dirty,{strict:markdownOptions().strictMarkdown===true});
    setCp162Ast(update.ast);setCp162LastDirtyWindow(update.dirty||dirty);if(update.mode!=='reuse')setCp162LastUpdate(update);setCp162LastBlocks(blocks.slice());
    const desired=[];for(const n of cp162Ast.children)if(cp162HasDeepSemantics(n))desired.push(n);
    const desiredIds=new Set(desired.map(n=>n.id)),activeById=new Map(cp162Projection.map(p=>[p.nodeId,p]));
    const projections=[],morphStats={preservedHosts:0,created:0,removed:0,updatedRoots:0,untouchedRoots:0};
    /* 這一批只改各段裡面的內容，段落本身不增不減，所以名單可以一路用到最後。 */
    const rows=[...editor.children];
    withReferencePass(()=>{
      for(const p of cp162Projection)if(!desiredIds.has(p.nodeId))cp162DetachProjection(p,false,rows,0);
      for(const n of desired){
        const active=activeById.get(n.id)||null,cached=cp162DetachedProjection.get(n.id)||null,affected=cp162ProjectionAffected(n,cp162LastDirtyWindow);
        if(active&&!affected&&active.start===n.blockRange.start&&active.end===n.blockRange.end){projections.push(active);morphStats.untouchedRoots++;continue;}
        const p=cp162InstallProjection(n,active,cached,morphStats,rows);if(p){projections.push(p);morphStats.updatedRoots++;}
      }
    });
    setCp162Projection(projections);
    const painted=cp191BindParagraphs(editor,rows);for(const id of cp191PendingPlans.keys())if(!painted.has(id))cp191PendingPlans.delete(id);
    for(const [id] of cp162DetachedProjection)if(!desiredIds.has(id))cp162DetachedProjection.delete(id);
    if(projections.length)editor.dataset.cp162ContainerAst='1';else delete editor.dataset.cp162ContainerAst;
    const audit=cp162Audit(cp162Ast);setCp162LastStats({...cp162Ast.stats,projectionMs:performance.now()-t0,projections:projections.length,audit,dirtyWindow:cp162LastDirtyWindow,parseMode:update.mode,lastChangeMode:cp162LastUpdate?cp162LastUpdate.mode:null,astReused:update.mode==='reuse',stableNodes:update.stableNodes,stableDirtyNodes:update.stableDirtyNodes||0,stableDirtyUnchanged:update.stableDirtyUnchanged||0,stableDirtyChangedShells:update.stableDirtyChangedShells||0,localBlocks:update.localBlocks,blockDelta:update.blockDelta||0,selectiveProjection:true,preservedDomHosts:morphStats.preservedHosts,updatedProjectionRoots:morphStats.updatedRoots,untouchedProjectionRoots:morphStats.untouchedRoots,createdDomNodes:morphStats.created,removedDomNodes:morphStats.removed,fallback:update.fallback||null,fallbackCount:cp162FallbackCount});
    if(typeof decorateTwThesis==='function')decorateTwThesis();
    if(typeof schedulePaginate==='function')schedulePaginate();
    cp130RestoreProjectionBookmark(bookmark);
    return true;
  }catch(err){console.error('[CP162C1] projection failed',err);cp162ClearProjection();return false;}
  finally{setCp162Applying(false);}
}
export function cp162Schedule(){if(cp162Frame)return;setCp162Frame(requestAnimationFrame(()=>{setCp162Frame(0);cp162Apply();}));}
export function cp162Suspend(){if(cp191PaperGroups.size)cp191ClearPaper();if(cp162Frame){cancelAnimationFrame(cp162Frame);setCp162Frame(0);}cp162ClearProjection();}
export function cp162Invalidate(){cp162Suspend();if(cp191View)cp191View.clear();cp191PendingPlans.clear();setCp162Ast(null);setCp162LastBlocks([]);}
export function cp162Projected(){return !!(editor&&editor.dataset.cp162ContainerAst==='1'&&cp162Projection.length);}
function cp162FragmentFor(index,local){
  const q=`.cp162-source-fragment[data-cp162-source-index="${index}"]`,all=[...editor.querySelectorAll(q)];
  if(!all.length)return null;const off=Number(local)||0;
  return all.find(x=>off>=+(x as HTMLElement).dataset.cp162SourceStart&&off<=+(x as HTMLElement).dataset.cp162SourceEnd)||all[0];
}
export function cp162PointToRawBase(node,off){
  const bound=cp191Dispatch('pointToSource',node,off);if(bound.handled)return bound.stale?null:bound.point;
  if(!node||!editor.contains(node))return null;
  const codePoint=cp190CodePointToRaw(node,off);if(codePoint)return codePoint;
  const el=node.nodeType===1?node:node.parentElement;
  let br=el&&el.closest?el.closest('.cp162-softbreak'):null;
  if(br&&editor.contains(br)){
    let before=true;try{const r=document.createRange();r.selectNodeContents(br);r.setEnd(node,off);before=r.toString().length*2<=br.textContent.length;}catch(_){}
    return before?{i:+br.dataset.cp162BreakLeftIndex,off:+br.dataset.cp162BreakLeftOff}:{i:+br.dataset.cp162BreakRightIndex,off:+br.dataset.cp162BreakRightOff};
  }
  let frag=el&&el.closest?el.closest('.cp162-source-fragment'):null;
  if(frag&&editor.contains(frag)){
    const i=+frag.dataset.cp162SourceIndex,s=+frag.dataset.cp162SourceStart,e=+frag.dataset.cp162SourceEnd,raw=(blocks[i]??'').slice(s,e);
    if(frag.classList.contains('cp190-literal')){try{const r=document.createRange();r.selectNodeContents(frag);r.setEnd(node,off);return {i,off:s+Math.min(raw.length,r.toString().length)};}catch(_){return null;}}
    const p=typeof renderedPointToRaw==='function'?renderedPointToRaw(frag,raw,node,off):null;
    if(p){if(p.tok)return {i,off:s+p.tok.start,tok:{start:s+p.tok.start,end:s+p.tok.end}};if(p.off!=null)return {i,off:s+p.off};}
    try{const r=document.createRange();r.selectNodeContents(frag);r.setEnd(node,off);return {i,off:s+Math.min(raw.length,r.toString().length)};}catch(_){return {i,off:s};}
  }
  const root=el&&el.closest?el.closest('.cp162-container-root'):null;if(!root)return null;
  const frags=[...root.querySelectorAll('.cp162-source-fragment')];if(!frags.length)return null;
  try{
    for(const f of frags){const r=document.createRange();r.selectNode(f);const c=r.comparePoint(node,off);if(c<0)return {i:+f.dataset.cp162SourceIndex,off:+f.dataset.cp162SourceStart};if(c===0){const i=+f.dataset.cp162SourceIndex;return {i,off:+f.dataset.cp162SourceStart};}}
  }catch(_){}
  const f=frags[frags.length-1];return {i:+f.dataset.cp162SourceIndex,off:+f.dataset.cp162SourceEnd};
}
export function cp162NormalPointToRaw(node,off){
  const bound=cp191Dispatch('pointToSource',node,off);if(bound.handled)return bound.stale?null:bound.point;
  const el=typeof blockElOf==='function'?blockElOf(node):null;if(!el)return null;const i=[...editor.children].indexOf(el);if(i<0)return null;
  if(el.classList.contains('active'))return {i,off:offsetInBlock(el,node,off)};
  const raw=blocks[i]??'';if(raw.includes('\n'))return null;
  const p=renderedPointToRaw(el,raw,node,off);if(!p)return null;
  return p.tok?{i,off:p.tok.start,tok:p.tok}:{i,off:p.off};
}
export function cp162SelectionRawRange(){
  /* 精確的範圍；粗體只選一半時，拿到的就是那一半，不擴大成整段粗體。 */
  const own=selectionInSource();if(own)return {iS:own.i,offS:own.from,iE:own.j,offE:own.to,text:sourceOf(own),own};
  const sel=getSelection();if(!sel||!sel.rangeCount||sel.isCollapsed)return null;const r=sel.getRangeAt(0);
  /* 整個選在編輯框裡：框裡可能有還沒寫回的字，位置要用框裡現在的內容算。用舊的原稿換算會差那幾個字，剪錯地方。
     粗體、連結、公式裡面不在此列：貼上要壓成一行，否則標記會被換行拆壞，由 input/paste.ts 處理 */
  const pending=mathEditEl&&mathEditInfo?.isPlain&&mathEditEl.contains(r.startContainer)&&mathEditEl.contains(r.endContainer)?pendingLocalEditSource():null;
  if(pending){
    const at=(node,off)=>{const q=document.createRange();q.selectNodeContents(mathEditEl);q.setEnd(node,off);return mathEditInfo.start+q.toString().replace(/\u200b/g,'').length;};
    const offS=at(r.startContainer,r.startOffset),offE=at(r.endContainer,r.endOffset);
    return {iS:pending.i,offS,iE:pending.i,offE,text:pending.text.slice(offS,offE)};
  }
  let a=cp162PointToRaw(r.startContainer,r.startOffset)||cp162NormalPointToRaw(r.startContainer,r.startOffset);
  let b=cp162PointToRaw(r.endContainer,r.endOffset)||cp162NormalPointToRaw(r.endContainer,r.endOffset);
  if(!a||!b)return null;
  const key=x=>x.i*100000000+x.off;if(key(a)>key(b)){const t=a;a=b;b=t;}
  const s=a.tok?a.tok.start:a.off,e=b.tok?b.tok.end:b.off;
  return {iS:a.i,offS:s,iE:b.i,offE:e,text:typeof assembleRawCopy==='function'?assembleRawCopy(a.i,s,b.i,e):null};
}
export function cp162RawGlobal(i,off){let n=0;for(let k=0;k<i;k++)n+=(blocks[k]??'').length+1;return n+off;}
export function cp162SetRawSelection(i,s,e){const el=editor.children[i];if(!el)return false;setCaretRange(el,s,e);return true;}
export function cp162EditProjectedPoint(p){
  if(!p||p.i<0||p.i>=blocks.length)return false;
  /* 前一個編輯框裡的字還沒寫回原稿：先寫回再開新的，否則會隨畫面重畫消失 */
  if(mathEditEl){if(Editing.commitMathEdit()===false)return false;}else if(activeIndex>=0&&activeIndex!==p.i)Editing.deactivate(true);
  const ctx=typeof cp162C2ContextForPoint==='function'?cp162C2ContextForPoint(p):null;cp162SuspendForBlock(p.i);
  const raw=blocks[p.i]??'',part=typeof structuredBlockParts==='function'?structuredBlockParts(raw):null;
  let ok=false;if(part&&typeof Editing.openStructuredEdit==='function')ok=!!Editing.openStructuredEdit(p.i,p.off,false);
  /* A nested Tab-indented item may render as code after its projection is
     detached, so a list-specific host is unavailable. Keep the resolved
     source location and open its raw block instead of falling through to
     the legacy click router, whose old DOM now points at the parent item. */
  if(!ok){Editing.activate(p.i,p.off);ok=true;}
  setCp162C2EditContext(ok?ctx:null);return ok;
}
export function cp162DeleteRange(rr,insert){
  if(!rr)return false;insert=String(insert==null?'':insert);
  if(rr.own){cp162Suspend();const p=replaceInSource(rr.own,insert);if(!inPaperMode())Editing.activate(p.i,p.off);return true;}
  if(mathEditEl&&Editing.commitMathEdit()===false)return false;   // 位置是以編輯框現在的內容算的，先寫回
  pushUndo();markUndoPlace({i:rr.iS,off:rr.offS});cp162Suspend();Editing.deactivate(true);
  if(rr.iS===rr.iE){blocks[rr.iS]=(blocks[rr.iS]??'').slice(0,rr.offS)+insert+(blocks[rr.iS]??'').slice(rr.offE);Editing.rerender(rr.iS);Editing.activate(rr.iS,rr.offS+insert.length);}
  else{
    const next=(blocks[rr.iS]??'').slice(0,rr.offS)+insert+(blocks[rr.iE]??'').slice(rr.offE);blocks[rr.iS]=next;
    for(let k=rr.iE;k>rr.iS;k--)Editing.removeBlockAt(k);Editing.rerender(rr.iS);Editing.activate(rr.iS,rr.offS+insert.length);
  }
  Editing.onEdited();return true;
}
function cp162RawToDomPoint(i,local){
  const bound=cp191Dispatch('sourceToPoint',i,local);if(bound.handled)return bound.stale?null:bound.point;
  const codePoint=cp190CodeRawToDom(i,local);if(codePoint)return codePoint;
  const frag=cp162FragmentFor(i,local);if(!frag)return null;const s=+(frag as HTMLElement).dataset.cp162SourceStart,e=+(frag as HTMLElement).dataset.cp162SourceEnd;
  const q=cp162Clamp(local,s,e)-s,raw=(blocks[i]??'').slice(s,e);
  if(!frag.classList.contains('cp190-literal')&&typeof paperRawToDomPoint==='function'){try{return paperRawToDomPoint(frag,raw,q);}catch(_){}}
  let left=q;const w=document.createTreeWalker(frag,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){if(left<=n.data.length)return {node:n,off:left};left-=n.data.length;}return {node:frag,off:frag.childNodes.length};
}
export function cp162RectForSource(i,local){
  const p=cp162RawToDomPoint(i,local);if(!p)return null;try{const r=document.createRange();r.setStart(p.node,p.off);r.collapse(true);let q=r.getBoundingClientRect();if(q&&(q.width||q.height))return q;const f=cp162FragmentFor(i,local);return f?f.getBoundingClientRect():null;}catch(_){return null;}
}

export function cp162PointToRaw(node,off){
  const el=node&&(node.nodeType===1?node:node.parentElement),host=el&&el.closest?el.closest('.cp162d-atomic-host'):null;
  if(host&&editor.contains(host)){const i=+host.dataset.cp162SourceIndex;if(i>=0)return {i,off:0,atomic:host.dataset.cp162AtomicType};}
  return cp162PointToRawBase(node,off);
}
