import { EKParagraphView } from '../../markdown/paragraph-view.js';
import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  paperEditContextValid,
  peIndex,
  tableEdit,
} from '../../core/edit-state.ts';
import { activeFile } from '../../core/i18n.ts';
import { activeIndex, blocks, editor, inPaperMode, settings } from '../../core/state.ts';
import { getRawText, pendingLocalEditSource } from '../../document/current-text.ts';
import {
  cp162PaperProjectionForbidden,
  cp191IsPaginationStrut,
  cp191PaperGroups,
  cp191View,
} from './view.ts';
import { structuredSelectionOffsets } from '../local-text.ts';
import {
  offsetInBlock,
  paperCodeTokenInfo,
  paperMappedDomToRaw,
  paperMappedPlainNodesBetween,
  paperMappedRawToDomPoint,
  paperMappedTopTokens,
  paperNestedTokenBases,
  paperStyleInnerBounds,
  plainSegVisMap,
} from '../rendered-mapping.ts';
import { cp190InlineBuffer, cp191PolicyKey } from '../../markdown/containers/inline.ts';
import {
  cp162Applying,
  cp162Ast,
  cp162LineSegment,
  cp162Suspending,
} from '../../markdown/containers/parse.ts';
import { markdownParagraphHardbreaks, markdownParagraphInline } from '../../markdown/inline-render.ts';
import { markdownCodeSpanInfo, markdownInlineSyntax } from '../../markdown/inline-syntax.ts';
import { mathRangesOf, styleRangesOf } from '../../markdown/math-render.ts';
import { renderBlockHTML } from '../../markdown/render.ts';
import { blockType } from '../../markdown/smart-typography.ts';

const cp190CodeSnapshots=new WeakMap();
export function cp190BindCodeSnapshots(host){
  for(const el of host.querySelectorAll('[data-cp190-inline-code]')){
    try{
      const spec=JSON.parse(el.getAttribute('data-cp190-inline-code')||'null');if(!Array.isArray(spec))continue;
      const rows=[...new Set(spec.map(p=>p[0]))].map(i=>[i,blocks[i]]);
      const file=typeof activeFile==='function'?activeFile()?.id:null;
      cp190CodeSnapshots.set(el,{rows,file});
    }catch(_){}
  }
}
function cp190CodeElementInfo(el){
  if(!el||!editor.contains(el))return null;
  const snapshot=cp190CodeSnapshots.get(el),file=typeof activeFile==='function'?activeFile()?.id:null;
  if(!snapshot||snapshot.file!==file||snapshot.rows.some(([i,raw])=>blocks[i]!==raw))return null;
  try{
    const spec=JSON.parse(el.getAttribute('data-cp190-inline-code')||'null');if(!Array.isArray(spec)||!spec.length)return null;
    const parts=spec.map(p=>({i:p[0],a:p[1],text:(blocks[p[0]]??'').slice(p[1],p[2])}));
    const buffer=cp190InlineBuffer(parts),code=markdownCodeSpanInfo(buffer.text,0);
    return code&&code.end===buffer.text.length&&code.text===el.textContent?{buffer,code}:null;
  }catch(_){return null;}
}
export function cp190CodePointToRaw(node,off){
  const el=(node.nodeType===1?node:node.parentElement)?.closest?.('[data-cp190-inline-code]');
  const info=cp190CodeElementInfo(el);if(!info)return null;
  try{const r=document.createRange();r.selectNodeContents(el);r.setEnd(node,off);return info.buffer.toSource(info.code.toRaw(r.toString().length));}catch(_){return null;}
}
export function cp190CodeRawToDom(i,off){
  for(const el of editor.querySelectorAll('[data-cp190-inline-code]')){
    const info=cp190CodeElementInfo(el);if(!info)continue;
    const raw=info.buffer.fromSource(i,off);if(raw==null)continue;
    let left=info.code.toVisible(raw);const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;
    while((n=w.nextNode())){if(left<=n.data.length)return {node:n,off:left};left-=n.data.length;}
    return {node:el,off:el.childNodes.length};
  }
  return null;
}
export let cp191PaperDiagnostics=[];
export function cp191ModeKey(){return JSON.stringify({theme:settings.theme,source:!!settings.srcmode,mode:settings.cp170Mode||'',paper:typeof inPaperMode==='function'&&inPaperMode(),split:!!settings.cp171?.splitOpen});}
function cp191PlainMap(raw, host){
  return EKParagraphView.composePlainMap(raw,seg=>plainSegVisMap(seg,host),markdownParagraphHardbreaks(raw));
}
function cp191MapOptions(binding){return binding.plan.mode==='md'?{plainMap:raw=>cp191PlainMap(raw,binding.host)}:null;}
export function cp191ValidateRegistry(binding){
  try{
    if(binding.options?.virtualHost)return cp191ValidateRegistry({host:binding.options.virtualHost,plan:binding.plan});
    const host=binding.host,plan=binding.plan;
    for(const [attr,ranges]of [['si',plan.styles],['mi',plan.maths]]){
      if(host.querySelectorAll('[data-'+attr+']').length!==ranges.length)return false;
      for(let k=0;k<ranges.length;k++)if(host.querySelectorAll('[data-'+attr+'="'+k+'"]').length!==1)return false;
    }
    const check=(h,raw,si=0,mi=0)=>{
      const styles=styleRangesOf(raw),maths=mathRangesOf(raw),top=paperMappedTopTokens(h,raw,si,mi);
      if((styles.length||maths.length)&&!top.length)return false;
      let from=0,prev=null;
      const run=(end,next)=>{const map=binding.plan.mode==='md'?cp191PlainMap(raw.slice(from,end),h):plainSegVisMap(raw.slice(from,end)),nodes=paperMappedPlainNodesBetween(h,top,prev,next);return map.total===nodes.reduce((n,x)=>n+x.data.length,0);};
      for(const t of top){
        if(!run(t.start,t))return false;
        if(t.attr==='si'){
          const r=styles[t.idx],code=paperCodeTokenInfo(raw,r),inner=paperStyleInnerBounds(raw,r);
          if(code){if(code.text!==t.el.textContent)return false;}
          else if(inner){const bases=paperNestedTokenBases(raw,inner,si,mi,t.idx);if(!check(t.el,raw.slice(inner.start,inner.end),bases.si,bases.mi))return false;}
        }
        from=t.end;prev=t;
      }
      return run(raw.length,null);
    };
    return check(host,plan.text);
  }catch(_){return false;}
}
function cp191HardbreakPoint(binding,node,off){
  if(!binding.plan.hardbreaks.length)return null;
  const brs=binding.host.querySelectorAll('br.md-hardbreak');
  for(let k=0;k<brs.length&&k<binding.plan.hardbreaks.length;k++){
    const br=brs[k],raw=binding.plan.hardbreaks[k],parent=br.parentNode,index=Array.prototype.indexOf.call(parent.childNodes,br);
    if(node===parent&&(off===index||off===index+1))return off===index?raw.start:raw.end;
    try{const p=document.createRange(),a=document.createRange();p.setStart(node,off);p.collapse(true);a.setStartBefore(br);a.collapse(true);if(p.compareBoundaryPoints(0,a)===0)return raw.start;a.setStartAfter(br);a.collapse(true);if(p.compareBoundaryPoints(0,a)===0)return raw.end;}catch(_){}
  }
  return null;
}
export function cp191MapPoint(binding,node,off){
  if(binding.options?.slice){const p=binding.options.slice.toVirtual(node,off);return p?cp191MapPoint({host:binding.options.virtualHost,plan:binding.plan},p.node,p.off):null;}
  const exact=cp191HardbreakPoint(binding,node,off);if(exact!=null)return exact;
  const q=paperMappedDomToRaw(binding.host,binding.plan.text,node,off,0,0,undefined,cp191MapOptions(binding));
  const brs=binding.host.querySelectorAll('br.md-hardbreak');
  for(let k=0;k<brs.length&&k<binding.plan.hardbreaks.length;k++)if(q>=binding.plan.hardbreaks[k].end){
    try{const p=document.createRange(),b=document.createRange(),gap=document.createRange();p.setStart(node,off);p.collapse(true);b.setStartBefore(brs[k]);b.collapse(true);if(p.compareBoundaryPoints(0,b)<0){gap.setStart(node,off);gap.setEndBefore(brs[k]);if(!gap.toString().length)return binding.plan.hardbreaks[k].start;}}catch(_){}
  }
  return q;
}
export function cp191MapOffset(binding,off){
  if(binding.options?.slice){const p=cp191MapOffset({host:binding.options.virtualHost,plan:binding.plan},off);return p?.node?binding.options.slice.fromVirtual(p.node,p.off):null;}
  const brs=binding.host.querySelectorAll('br.md-hardbreak');
  for(let k=0;k<binding.plan.hardbreaks.length&&k<brs.length;k++){
    const r=binding.plan.hardbreaks[k];if(off>=r.start&&off<=r.end){const br=brs[k],parent=br.parentNode,index=Array.prototype.indexOf.call(parent.childNodes,br);return {node:parent,off:index+(off===r.end?1:0)};}
  }
  return paperMappedRawToDomPoint(binding.host,binding.plan.text,off,0,0,cp191MapOptions(binding));
}
export function cp191LocalCodeProtection(range){
  if(settings.srcmode||!range||!cp162Ast)return null;
  let i=-1,a=0,z=0,current=null;
  if(typeof mathEditEl!=='undefined'&&mathEditEl&&mathEditInfo&&mathEditEl.contains(range.startContainer)&&mathEditEl.contains(range.endContainer)){
    const info=mathEditInfo;if(typeof editContextValid!=='function'||!editContextValid(info,info.i))return {handled:true,stale:true,code:false};
    const selected=typeof structuredSelectionOffsets==='function'?structuredSelectionOffsets(mathEditEl,info):null;
    if(!selected)return {handled:true,stale:true,code:false};
    i=info.i;a=info.start+selected.start;z=info.start+selected.end;
    current=typeof pendingLocalEditSource==='function'?pendingLocalEditSource():null;
  }else if(activeIndex>=0&&editor.children[activeIndex]?.contains(range.startContainer)&&editor.children[activeIndex]?.contains(range.endContainer)){
    i=activeIndex;const own=editor.children[i];a=offsetInBlock(own,range.startContainer,range.startOffset);z=offsetInBlock(own,range.endContainer,range.endOffset);current={i,text:getRawText(own)};
  }else return null;
  const rows=blocks.slice();if(current&&current.i===i)rows[i]=current.text;
  let hit=false,handled=false;
  const walk=n=>{
    if(n.type==='paragraph'&&(n.lines||[]).some(l=>l.record.index===i)){
      const parts=n.lines.map(l=>{const s=cp162LineSegment(l),raw=rows[s.blockIndex]??'',old=l.record.raw,end=s.localEnd===old.length?raw.length:s.localEnd;return {i:s.blockIndex,a:s.localStart,text:raw.slice(s.localStart,end)};});
      const plan=EKParagraphView.createPlan(parts),x=plan.fromSource(i,a),y=plan.fromSource(i,z);if(x==null||y==null)return;handled=true;
      const syntax=markdownInlineSyntax(plan.text);if(syntax.fallback)return;
      for(const t of syntax.tokens){if(t.kind!=='code'||plan.sourcePieces(t.start,t.end).length<2)continue;if(x===y?x>=t.start&&x<t.end:x<t.end&&y>t.start)hit=true;}
    }
    for(const child of n.children||[])walk(child);
  };
  walk(cp162Ast);return handled?{handled:true,stale:false,code:hit}:null;
}
/* Paper keeps the original flat owner and paragraph shell. Only confirmed
   top-level paragraphs with cross-row inline semantics are candidates. */
const CP191_PAPER_INLINE=new Set(['strong','b','em','i','u','ins','del','s','small','big','span','font','abbr','kbd','mark','sub','sup','samp','var']);
function cp191PaperNeedsPlan(plan){
  if(new Set(plan.segments.map(s=>s.i)).size<2)return false;
  if(plan.styles.some(r=>plan.sourcePieces(r.start,r.end).length>1))return true;
  const stack=[];
  for(const t of plan.tokens){
    if(t.kind!=='html-tag'||!CP191_PAPER_INLINE.has(t.name)||t.selfClosing)continue;
    if(t.closing){const at=stack.map(x=>x.name).lastIndexOf(t.name);if(at<0)continue;const open=stack[at];stack.length=at;if(plan.sourcePieces(open.start,t.end).length>1)return true;}
    else stack.push(t);
  }
  return false;
}
function cp191PaperHost(i){
  const owner=editor.children[i],host=owner?.firstElementChild;
  if(!owner||owner.classList.contains('active')||owner.childElementCount!==1||!host?.matches('p.md-p'))return null;
  if([...host.classList].some(c=>c.startsWith('twthesis-')&&c!=='twthesis-heading-first'||c==='fn-line')||host.querySelector('.twthesis-cap-label,.twthesis-refnum,.task-check'))return null;
  return host;
}
function cp191PaperRestore(group){
  if(!group)return;
  for(const p of group.parts){
    cp191View?.unregister(p.host);
    if(editor.children[p.i]===p.owner&&p.owner.contains(p.host))p.owner.innerHTML=renderBlockHTML(blocks[p.i]??'');
  }
  cp191PaperGroups.delete(group.id);
}
export function cp191ClearPaper(){for(const group of [...cp191PaperGroups.values()])cp191PaperRestore(group);cp191PaperDiagnostics=[];}
/* 編輯區馬上要整個換掉：只取消登記，不把段落畫回去。 */
export function cp191ForgetPaper(){for(const g of cp191PaperGroups.values())for(const p of g.parts)cp191View?.unregister(p.host);cp191PaperGroups.clear();cp191PaperDiagnostics=[];}
export function cp191SuspendPaperForBlock(i){const group=[...cp191PaperGroups.values()].find(g=>g.parts.some(p=>p.i===i));if(!group)return false;cp191PaperRestore(group);return true;}
function cp191PaperGroupFresh(g){
  return g.mode===cp191ModeKey()&&g.policy===cp191PolicyKey()&&g.file===(typeof activeFile==='function'?activeFile()?.id:null)&&g.parts.every(p=>blocks[p.i]===p.raw&&editor.children[p.i]===p.owner&&p.owner.contains(p.host));
}
export function cp191PaperCanApply(){
  if(cp162Applying||cp162Suspending||settings.srcmode||activeIndex>=0)return false;
  if(typeof mathEditEl!=='undefined'&&mathEditEl||typeof tableEdit!=='undefined'&&tableEdit)return false;
  if(typeof peIndex!=='undefined'&&peIndex>=0&&!(typeof paperEditContextValid==='function'&&paperEditContextValid()))return false;
  return !!(editor?.children&&editor.children.length===blocks.length);
}
export function cp191ApplyPaper(){
  if(!cp191View||!cp162Ast||!cp162PaperProjectionForbidden()||!cp191PaperCanApply())return false;
  let changed=false;cp191PaperDiagnostics=[];
  const candidates=new Set(cp162Ast.children.filter(n=>n.type==='paragraph').map(n=>n.id));
  for(const g of [...cp191PaperGroups.values()])if(!candidates.has(g.id)||!cp191PaperGroupFresh(g)){cp191PaperRestore(g);changed=true;}
  for(const n of cp162Ast.children){
    if(n.type!=='paragraph'||cp191PaperGroups.has(n.id))continue;
    const parts=n.lines.map(l=>{const s=cp162LineSegment(l);return {i:s.blockIndex,a:s.localStart,text:l.text};});
    if(new Set(parts.map(p=>p.i)).size<2)continue;
    const joined=markdownParagraphInline(parts,{mode:'paper',policyKey:cp191PolicyKey()});
    if(!joined||joined.plan.fallback){cp191PaperDiagnostics.push({id:n.id,reason:'budget-or-unavailable'});continue;}
    const plan=joined.plan;if(!cp191PaperNeedsPlan(plan))continue;
    const unsupported=plan.tokens.some(t=>t.kind==='html-literal'&&plan.sourcePieces(t.start,t.end).length>1||t.kind==='html-tag'&&!CP191_PAPER_INLINE.has(t.name)&&!['img','br','wbr'].includes(t.name));
    if(unsupported){cp191PaperDiagnostics.push({id:n.id,reason:'unsupported-html'});continue;}
    const rows=[...new Set(plan.segments.map(s=>s.i))],hosts=rows.map(i=>cp191PaperHost(i));
    if(hosts.some(h=>!h)||rows.some(i=>blockType(blocks[i]??'')!=='p')){cp191PaperDiagnostics.push({id:n.id,reason:'special-owner'});continue;}
    const virtual=document.createElement('div');virtual.innerHTML=joined.html;
    if(!cp191ValidateRegistry({host:virtual,plan})){cp191PaperDiagnostics.push({id:n.id,reason:'registry-mismatch'});continue;}
    const rendered=[],claimedIds=new Set();let reason=null;
    for(let k=0;k<rows.length;k++){
      const i=rows[k],segments=plan.segments.filter(s=>s.i===i),a=segments[0].bufferStart,z=segments[segments.length-1].bufferEnd;
      const start=cp191MapOffset({host:virtual,plan},a),end=cp191MapOffset({host:virtual,plan},z);
      if(!start?.node||!end?.node){reason='unmapped-boundary';break;}
      const slice=EKParagraphView.cloneSlice(virtual,start,end,{isTransparentNode:cp191IsPaginationStrut,claimId:id=>{if(claimedIds.has(id))return false;claimedIds.add(id);return true;}});
      if(!slice.fragment.textContent.trim()&&!slice.fragment.querySelector('img,[data-mi]')){reason='empty-part';break;}
      rendered.push({i,host:hosts[k],owner:editor.children[i],raw:blocks[i],slice,a,z});
    }
    if(reason){cp191PaperDiagnostics.push({id:n.id,reason});continue;}
    const group={id:n.id,plan,virtual,parts:rendered,file:typeof activeFile==='function'?activeFile()?.id:null,mode:cp191ModeKey(),policy:cp191PolicyKey()};
    for(const p of rendered){
      p.host.replaceChildren(p.slice.fragment);p.slice.attach(p.host);p.host.setAttribute('data-cp191-paper-part',n.id);
      cp191View.register(p.host,plan,{sourceIndex:p.i,bufferStart:p.a,bufferEnd:p.z,virtualHost:virtual,slice:p.slice});
    }
    cp191PaperGroups.set(n.id,group);changed=true;
  }
  return changed;
}
