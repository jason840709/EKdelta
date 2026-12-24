/* EKdelta paragraph view: canonical UTF-16 source plans and revocable DOM bindings.
 * This module owns no application state and never rewrites source rows. */
export const EKParagraphView = (function(){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,Number(x)||0));
function createPlan(parts,options={}){
 let text='';const segments=[];
 for(const p of parts||[]){if(segments.length)text+='\n';const value=String(p.text==null?'':p.text),start=text.length;text+=value;segments.push({i:Number(p.i),localStart:Number(p.a)||0,localEnd:(Number(p.a)||0)+value.length,bufferStart:start,bufferEnd:text.length});}
 const toSource=offset=>{if(!segments.length)return null;const x=clamp(offset,0,text.length);let lo=0,hi=segments.length;while(lo<hi){const m=(lo+hi)>>1;if(segments[m].bufferEnd<x)lo=m+1;else hi=m;}const s=segments[lo]||segments[segments.length-1];return {i:s.i,off:s.localStart+clamp(x-s.bufferStart,0,s.localEnd-s.localStart)};};
 const fromSource=(i,off)=>{const s=segments.find(s=>s.i===i&&off>=s.localStart&&off<=s.localEnd);return s?s.bufferStart+off-s.localStart:null;};
 const sourcePieces=(a,b)=>{a=clamp(a,0,text.length);b=clamp(b,a,text.length);return segments.filter(s=>s.bufferStart<b&&s.bufferEnd>=a).map(s=>{const x=Math.max(a,s.bufferStart),z=Math.min(b,s.bufferEnd);return {i:s.i,localStart:s.localStart+x-s.bufferStart,localEnd:s.localStart+z-s.bufferStart,bufferStart:x,bufferEnd:z};});};
 return {text,segments,toSource,fromSource,sourcePieces,styles:options.styles||[],maths:options.maths||[],tokens:options.tokens||[],mode:options.mode||null,policyKey:options.policyKey||null,literal:!!options.literal,fallback:!!options.fallback,hardbreaks:options.hardbreaks||[]};
}
/* Compose existing plain-source maps with explicitly invisible syntax spans.
   This does not interpret Markdown or HTML; the renderer supplies those spans. */
function createTextMap(pieces){
 const list=pieces.map(p=>({raw:p.raw,vis:p.vis}));
 return {pieces:list,total:list.reduce((a,p)=>a+p.vis,0),
  toRaw(vis){let r=0,v=0;for(const p of list){if(v+p.vis<=vis){r+=p.raw;v+=p.vis;continue;}const k=vis-v;return p.raw===p.vis?r+k:(k*2>=p.vis?r+p.raw:r);}return r;},
  toVisible(off){let r=0,v=0;for(const p of list){if(off<=r+p.raw){if(!p.vis)return v;const k=clamp(off-r,0,p.raw);return v+(p.raw===p.vis?k:Math.round(k*p.vis/p.raw));}r+=p.raw;v+=p.vis;}return v;}
 };
}
function composePlainMap(raw,baseMap,spans){
 const pieces=[];let from=0;
 for(const r of spans){if(r.start<from||r.end<r.start||r.end>raw.length)continue;pieces.push(...baseMap(raw.slice(from,r.start)).pieces,{raw:r.end-r.start,vis:0});from=r.end;}
 pieces.push(...baseMap(raw.slice(from)).pieces);return createTextMap(pieces);
}
/* Clone a DOM interval with balanced inline ancestors and a two-way node
   correspondence. The complete virtual host remains the semantic mapper;
   partial Paper hosts never pretend to contain the other parts' registries. */
function cloneSlice(host,start,end,options={}){
 const doc=host.ownerDocument;if(!doc||!contains(host,start.node)||!contains(host,end.node))throw new TypeError('slice points must belong to the virtual host');
 const transparent=node=>!!(node&&node.nodeType===1&&typeof options.isTransparentNode==='function'&&options.isTransparentNode(node)===true);
 const selection=doc.createRange();selection.setStart(start.node,start.off);selection.setEnd(end.node,end.off);
 const sa=selection.cloneRange(),sz=selection.cloneRange();sa.collapse(true);sz.collapse(false);
 const fragment=doc.createDocumentFragment(),forward=new WeakMap(),reverse=new WeakMap(),textEntries=[];let liveHost=fragment,visibleLength=0;
 const point=(node,off)=>({node,off});
 const collapsed=p=>{const r=doc.createRange();r.setStart(p.node,p.off);r.collapse(true);return r;};
 const compare=(a,b)=>collapsed(a).compareBoundaryPoints(0,collapsed(b));
 const edges=n=>{const r=doc.createRange();if(n===host)r.selectNodeContents(n);else r.selectNode(n);return {a:point(r.startContainer,r.startOffset),z:point(r.endContainer,r.endOffset)};};
 const remember=(clone,node,lo,hi,a,z)=>{const e={clone,node,lo,hi,a,z};if(node.nodeType===3){e.visibleStart=visibleLength;visibleLength+=hi-lo;textEntries.push(e);}forward.set(clone,e);if(!reverse.has(node))reverse.set(node,[]);reverse.get(node).push(e);return e;};
 const clipped=n=>{const e=edges(n);if(compare(end,e.a)<=0||compare(start,e.z)>=0)return null;return {a:compare(start,e.a)>0?start:e.a,z:compare(end,e.z)<0?end:e.z};};
 function copy(n){
  const window=clipped(n);if(!window)return null;
  if(n.nodeType===3){const lo=n===start.node?start.off:0,hi=n===end.node?end.off:n.data.length;if(hi<=lo)return null;const c=doc.createTextNode(n.data.slice(lo,hi));remember(c,n,lo,hi,point(n,lo),point(n,hi));return c;}
  if(n.nodeType!==1)return null;
  const c=n.cloneNode(false),id=c.getAttribute('id');if(id&&(!options.claimId||!options.claimId(id)))c.removeAttribute('id');for(const child of n.childNodes){const q=copy(child);if(q)c.appendChild(q);}
  if(!c.childNodes.length&&n.childNodes.length)return null;
  if(!c.childNodes.length&&!/^(?:BR|WBR|IMG|INPUT|HR)$/.test(n.tagName))return null;
  remember(c,n,null,null,window.a,window.z);return c;
 }
 for(const child of host.childNodes){const c=copy(child);if(c)fragment.appendChild(c);}
 const rootEntry=remember(fragment,host,null,null,start,end);
 for(const e of textEntries)e.parentClone=e.clone.parentNode;
 function plainWindow(parent,previous,next){
  const pe=forward.get(parent);if(!pe)return null;
  const before=previous?forward.get(previous):null,after=next?forward.get(next):null;
  if(previous&&!before||next&&!after)return null;
  const a=before?before.z:pe.a,z=after?after.a:pe.z,key=parent===liveHost?fragment:parent;
  const entries=textEntries.filter(e=>e.parentClone===key&&compare(e.a,a)>=0&&compare(e.z,z)<=0);
  const children=Array.from(parent.childNodes),lo=previous?children.indexOf(previous)+1:0,hi=next?children.indexOf(next):children.length,nodes=children.slice(lo,hi).filter(n=>!transparent(n));
  if(nodes.some(n=>n.nodeType!==3))return null;
  const expected=entries.reduce((n,e)=>n+e.hi-e.lo,0);if(nodes.reduce((n,t)=>n+t.data.length,0)!==expected)return null;
  return {parent,previous,next,entries,nodes,lo,hi};
 }
 function byVisible(node,off){
  if(!contains(liveHost,node))return null;
  const parent=node.nodeType===3?node.parentNode:node,children=Array.from(parent.childNodes),at=node.nodeType===3?children.indexOf(node):off;
  let previous=null,next=null;
  for(let k=at-1;k>=0;k--)if(children[k].nodeType!==3&&!transparent(children[k])){previous=children[k];break;}
  for(let k=node.nodeType===3?at+1:at;k<children.length;k++)if(children[k].nodeType!==3&&!transparent(children[k])){next=children[k];break;}
  const window=plainWindow(parent,previous,next);if(!window)return null;
  const r=doc.createRange();r.selectNodeContents(parent);if(previous)r.setStartAfter(previous);r.setEnd(node,off);let x=r.toString().length;
  for(const e of window.entries){const n=e.hi-e.lo;if(x<=n)return point(e.node,e.lo+x);x-=n;}
  return null;
 }
 function currentTextPoint(entry,offset){
  const parent=entry.parentClone===fragment?liveHost:entry.parentClone;if(!contains(liveHost,parent))return null;
  const siblings=Array.from(entry.node.parentNode.childNodes),at=siblings.indexOf(entry.node);
  const liveSibling=original=>{for(const e of reverse.get(original)||[])if(e.clone.parentNode===parent)return e.clone;return null;};
  let previous=null,next=null;
  for(let k=at-1;k>=0;k--)if(siblings[k].nodeType!==3){previous=liveSibling(siblings[k]);break;}
  for(let k=at+1;k<siblings.length;k++)if(siblings[k].nodeType!==3){next=liveSibling(siblings[k]);break;}
  const window=plainWindow(parent,previous,next);if(!window)return null;
  let x=0,found=false;for(const e of window.entries){if(e===entry){x+=offset-entry.lo;found=true;break;}x+=e.hi-e.lo;}if(!found)return null;
  for(const t of window.nodes){if(x<=t.data.length)return point(t,x);x-=t.data.length;}
  return x===0?point(parent,window.hi):null;
 }
 function toVirtual(node,off){
  const e=forward.get(node);if(!e)return byVisible(node,off);
  if(node.nodeType===3)return node.data.length===e.hi-e.lo?point(e.node,e.lo+clamp(off,0,e.hi-e.lo)):byVisible(node,off);
  if(off<=0)return e.a;if(off>=node.childNodes.length)return e.z;
  const next=forward.get(node.childNodes[off]);return next?next.a:byVisible(node,off);
 }
 function fromVirtual(node,off){
  const p=point(node,off);if(compare(p,start)<0||compare(p,end)>0)return null;
  const list=reverse.get(node)||[];
  for(const e of list){const c=e.clone===fragment?liveHost:e.clone;
   if(node.nodeType===3&&off>=e.lo&&off<=e.hi)return contains(liveHost,c)&&c.data.length===e.hi-e.lo?point(c,off-e.lo):currentTextPoint(e,off);
   if(node.nodeType!==3){if(compare(p,e.a)===0)return point(c,0);if(compare(p,e.z)===0)return point(c,c.childNodes.length);for(let k=0;k<c.childNodes.length;k++){const q=forward.get(c.childNodes[k]);if(q&&compare(p,q.a)===0)return point(c,k);if(q&&compare(p,q.z)===0)return point(c,k+1);}}
  }
  // A virtual token mapper may return its parent boundary while a clipped
  // fragment begins inside the token. Only exact interval endpoints snap.
  if(compare(p,start)===0)return point(liveHost,0);
  if(compare(p,end)===0)return point(liveHost,liveHost.childNodes.length);
  return null;
 }
 function attach(hostPart){liveHost=hostPart;forward.set(hostPart,rootEntry);return hostPart;}
 return {fragment,toVirtual,fromVirtual,attach,start,end};
}
const unhandled=extra=>Object.assign({handled:false,stale:false,point:null},extra),stale=extra=>Object.assign({handled:true,stale:true,point:null},extra),fresh=(point,extra)=>Object.assign({handled:true,stale:false,point},extra);
const contains=(parent,node)=>!!parent&&!!node&&(parent===node||typeof parent.contains==='function'&&parent.contains(node));
function createRuntime(config){
 const known=new WeakMap(),tokenNodes=new WeakMap(),active=new Set(),bySource=new Map();let sequence=0;
 const state=()=>config.getState?config.getState():{};
 const contextFresh=b=>{const s=state();if(!b.active||['fileId','modeKey','policyKey','epoch'].some(k=>s[k]!==b.snapshot[k]))return false;const root=config.getRoot&&config.getRoot();return contains(root,b.host)&&b.rows.every(r=>!config.getOwner||config.getOwner(r.i)===r.owner);};
 const domText=n=>n.nodeType===3?String(n.data??''):Array.from(n.childNodes||[],domText).join('');
 const sourceFresh=b=>contextFresh(b)&&b.rows.every(r=>String((config.getRows()||[])[r.i]??'')===r.raw)&&b.compiled;
 const isFresh=b=>sourceFresh(b)&&domText(b.host)===b.domText&&b.tokenElements.every(n=>contains(b.host,n))&&(!config.validateBinding||config.validateBinding(b));
 const find=node=>{for(let q=node;q;q=q.parentNode){const b=known.get(q);if(b)return b;}return null;};
 const visit=(node,fn)=>{fn(node);for(const c of node.childNodes||[])visit(c,fn);};
 function tokenFor(b,el){
  if(el.nodeType!==1||typeof el.getAttribute!=='function')return null;
  const si=el.getAttribute('data-si'),mi=el.getAttribute('data-mi');let range=null,kind=null;
  if(si!==null&&/^\d+$/.test(si)){range=b.plan.styles[Number(si)];if(!range)return null;const tag=String(el.tagName||'').toUpperCase();kind=tag==='IMG'?'image':tag==='A'?'link':tag==='CODE'||range.codeInfo||range.code?'code':'style';}
  else if(mi!==null&&/^\d+$/.test(mi)){range=b.plan.maths[Number(mi)];kind='math';}
  if(!range||!Number.isFinite(range.start)||!Number.isFinite(range.end))return null;
  const lexeme=b.plan.tokens.find(t=>t.start===range.start&&t.end===range.end&&(t.kind===kind||kind==='image'&&t.kind==='html-tag'))||range;
  const pieces=b.plan.sourcePieces(range.start,range.end),start=b.plan.toSource(range.start),end=b.plan.toSource(range.end);
  const only=pieces.length===1&&range.start>=pieces[0].bufferStart&&range.end<=pieces[0].bufferEnd?{i:pieces[0].i,start:pieces[0].localStart,end:pieces[0].localEnd}:null;
  return {kind,lexeme,raw:b.plan.text.slice(range.start,range.end),sourceStart:start,sourceEnd:end,pieces,singleSource:only};
 }
 function unregister(host){const b=known.get(host);if(!b||b.host!==host)return false;b.active=false;active.delete(b);for(const s of b.plan.segments){const set=bySource.get(s.i);if(set){set.delete(b);if(!set.size)bySource.delete(s.i);}}return true;}
 function register(host,plan,options={},current=state()){
  unregister(host);const rawRows=config.getRows()||[],indices=[...new Set(plan.segments.map(s=>s.i))],rows=indices.map(i=>({i,raw:String(rawRows[i]??''),owner:config.getOwner?config.getOwner(i):null}));
  const compiled=plan.segments.every(s=>String(rawRows[s.i]??'').slice(s.localStart,s.localEnd)===plan.text.slice(s.bufferStart,s.bufferEnd));
  const b={id:++sequence,host,plan,options,rows,snapshot:{...current},active:true,compiled,codeNodes:[],tokenElements:[],marked:markedCount(host),domText:domText(host)};active.add(b);
  for(const i of indices){if(!bySource.has(i))bySource.set(i,new Set());bySource.get(i).add(b);}
  visit(host,node=>{known.set(node,b);const token=tokenFor(b,node);if(token){tokenNodes.set(node,{binding:b,token});b.tokenElements.push(node);if(token.kind==='code')b.codeNodes.push(node);}});
  return b;
 }
 /* Bulk registration. A binding whose plan, rows, owners, text and token
    elements are all unchanged stays; only its context snapshot is renewed. */
 const markedCount=host=>typeof host.querySelectorAll==='function'?host.querySelectorAll('[data-si],[data-mi]').length:-1;
 function settled(host,plan){
  const b=known.get(host);if(!b||b.host!==host||!b.active||b.plan!==plan||b.marked<0)return null;
  const rawRows=config.getRows()||[];
  if(!b.rows.every(r=>String(rawRows[r.i]??'')===r.raw&&(!config.getOwner||config.getOwner(r.i)===r.owner)))return null;
  return host.textContent===b.domText&&markedCount(host)===b.marked&&b.tokenElements.every(n=>contains(host,n))?b:null;
 }
 function registerAll(list){
  const current=state();
  for(const [host,plan] of list){const b=settled(host,plan);if(b)b.snapshot={...current};else register(host,plan,{},current);}
 }
 function pointToSource(node,off){
  const b=find(node);if(!b)return unhandled();if(!sourceFresh(b))return stale();
  if(config.isLocalEditingNode&&config.isLocalEditingNode(node,b))return unhandled();
  if(!isFresh(b))return stale();
  if(!contains(b.host,node))return stale();
  try{const map=b.options.pointToBuffer||config.mapPoint,x=map&&map(b,node,off);if(!Number.isFinite(x)||x<0||x>b.plan.text.length)return stale();return fresh(b.plan.toSource(x));}catch(_){return stale();}
 }
 function sourceToPoint(i,off){
  const set=bySource.get(i);if(!set||!set.size)return unhandled();let found=false;
  for(const b of [...set].reverse()){const x=b.plan.fromSource(i,off);if(x==null||b.options.sourceIndex!=null&&b.options.sourceIndex!==i||b.options.bufferStart!=null&&x<b.options.bufferStart||b.options.bufferEnd!=null&&x>b.options.bufferEnd)continue;found=true;if(!isFresh(b))return stale();try{const map=b.options.bufferToPoint||config.mapOffset,p=map&&map(b,x);if(!p||!p.node||!Number.isFinite(p.off)||!contains(b.host,p.node))return stale();return fresh(p);}catch(_){return stale();}}
  return found?stale():unhandled();
 }
 function bindingForElement(el){const b=find(el);if(!b)return unhandled({binding:null});if(!isFresh(b))return stale({binding:null});return fresh(null,{binding:{id:b.id,mode:b.plan.mode,policyKey:b.plan.policyKey,text:b.plan.text,segments:b.plan.segments,registry:{styles:b.plan.styles,maths:b.plan.maths,tokens:b.plan.tokens},literal:b.plan.literal}});}
 function tokenAtElement(el){const b=find(el);if(!b)return unhandled({token:null,element:null});if(!isFresh(b))return stale({token:null,element:null});for(let q=el;q&&contains(b.host,q);q=q.parentNode){const t=tokenNodes.get(q);if(t&&t.binding===b)return fresh(null,{token:t.token,element:q});if(q===b.host)break;}return fresh(null,{token:null,element:null});}
 function strictIntersects(range,node){
  try{if(!range.intersectsNode(node))return false;if(range.collapsed){const hit=tokenAtElement(range.startContainer);return hit.element===node;}
   if(range.cloneRange&&node.ownerDocument&&node.ownerDocument.createRange){const a=range.cloneRange(),z=range.cloneRange(),n=node.ownerDocument.createRange(),ns=node.ownerDocument.createRange();a.collapse(true);z.collapse(false);n.selectNode(node);ns.selectNode(node);n.collapse(true);ns.collapse(false);return z.compareBoundaryPoints(0,n)>0&&a.compareBoundaryPoints(0,ns)<0;}return true;
  }catch(_){return false;}
 }
 function rangeProtected(range,options={}){
  const local=config.getLocalRangeProtection&&config.getLocalRangeProtection(range,options);if(local&&local.handled)return local;
  let handled=false;const endpointBindings=new Set([find(range&&range.startContainer),find(range&&range.endContainer)].filter(Boolean));
  for(const b of active){const hit=endpointBindings.has(b)||strictIntersects(range,b.host);if(!hit)continue;handled=true;if(!isFresh(b))return stale({code:false});for(const n of b.codeNodes){if(options.crossSourceOnly&&tokenNodes.get(n)?.token.singleSource)continue;if(strictIntersects(range,n))return fresh(null,{code:true});}}
  return handled?fresh(null,{code:false}):unhandled({code:false});
 }
 const owned=i=>{const set=bySource.get(i);return set&&[...set].reverse().find(b=>b.active);};
 function refresh(i){const b=owned(i);if(!b)return unhandled({scheduled:false});if(!contextFresh(b))return stale({scheduled:false});try{return config.refresh?config.refresh(i,b):stale({scheduled:false});}catch(_){return stale({scheduled:false});}}
 function suspend(i){const b=owned(i);if(!b)return unhandled({element:null});if(!isFresh(b))return stale({element:null});try{return config.suspend?config.suspend(i,b):stale({element:null});}catch(_){return stale({element:null});}}
 /* 復原會讓登記時的版本過期，但沒改到的段落還是原來的樣子。更新版本就好；內容有沒有變，每次換算前仍然逐字核對。 */
 function renew(){const current=state();for(const b of active)b.snapshot={...current};}
 function clear(){for(const b of [...active])unregister(b.host);}
 return Object.freeze({register,registerAll,unregister,clear,pointToSource,sourceToPoint,tokenAtElement,bindingForElement,rangeProtected,refresh,suspend,renew,get size(){return active.size;}});
}
return Object.freeze({version:'1.0.0',createPlan,createRuntime,createTextMap,composePlainMap,cloneSlice});
})();
globalThis.EKParagraphView = EKParagraphView; // 1.3.2 起對外的名稱
