/* 清單與引言裡的文字片段：每一片都記得自己在原文的哪裡。 */
import { escapeHtml } from '../../core/settings-rules.ts';
import { settings } from '../../core/state.ts';
import { inlineMD } from '../composite-containers.ts';
import { cp162LineSegment } from './parse.ts';
import { cp162DLinkDefParts, cp162DNormRef } from '../definitions.ts';
import { markdownParagraphInline } from '../inline-render.ts';
import { setMathSeq, setStyleSeq } from '../math-render.ts';
import { markdownOptions } from '../profile-options.ts';

export function cp162NodeAttrs(n){return ` data-cp162-node-id="${n.id}" data-cp162-node-type="${n.type}"`; }
function cp162Inline(text){
  const raw=String(text==null?'':text); try{setMathSeq(0);setStyleSeq(0);}catch(_){}
  const h=typeof inlineMD==='function'?inlineMD(raw):escapeHtml(raw); return h||'<span class="struct-empty-anchor" data-struct-empty-line="1">​</span>';
}
export function cp162Frag(line,cls='',literal=false){
  const seg=cp162LineSegment(line),text=line.text;
  return `<span class="cp162-source-fragment${cls?' '+cls:''}${literal?' cp190-literal':''}" data-cp162-source-index="${seg.blockIndex}" data-cp162-source-start="${seg.localStart}" data-cp162-source-end="${seg.localEnd}" data-cp162-node-offset="${line.sliceStart}">${literal?escapeHtml(text):cp162Inline(text)}</span>`;
}
export function cp162Softbreak(a,b){
  const sa=cp162LineSegment(a),sb=cp162LineSegment(b);
  const attrs=`data-cp162-break-left-index="${sa.blockIndex}" data-cp162-break-left-off="${sa.localEnd}" data-cp162-break-right-index="${sb.blockIndex}" data-cp162-break-right-off="${sb.localStart}"`;
  if(/[ \u00A0]{2,}$/.test(String(a&&a.text||'')))return `<br class="md-hardbreak cp162-softbreak" ${attrs}>`;
  return `<span class="md-softbreak cp162-softbreak" ${attrs}>\n</span>`;
}
export function cp190InlineBuffer(parts){
  const pieces=[];let text='';
  for(const part of parts){
    if(pieces.length)text+='\n';
    const start=text.length,value=String(part.text);text+=value;
    pieces.push({i:part.i,a:part.a,b:part.a+value.length,start,end:text.length});
  }
  return {text,pieces,
    toSource(offset){
      const x=Math.max(0,Math.min(text.length,Number(offset)||0));
      let lo=0,hi=pieces.length;while(lo<hi){const mid=(lo+hi)>>1;if(pieces[mid].end<x)lo=mid+1;else hi=mid;}
      const q=pieces[lo]||pieces[pieces.length-1];return q?{i:q.i,off:q.a+Math.max(0,Math.min(q.b-q.a,x-q.start))}:null;
    },
    fromSource(i,off){const q=pieces.find(q=>q.i===i&&off>=q.a&&off<=q.b);return q?q.start+off-q.a:null;}
  };
}
export const cp191PendingPlans=new Map();
/* 每個段落都要一份；語法選項沒變時是同一個物件，另外兩項直接比對。 */
let cp191Policy={options:null,meta:false,profile:'',key:''};
export function cp191PolicyKey(){
  let options={};try{options=markdownOptions()||{};}catch(_){}
  const meta=settings.mdMetaPilot===true,profile=settings.markdownProfile||'legacy-current';
  if(cp191Policy.options!==options||cp191Policy.meta!==meta||cp191Policy.profile!==profile)cp191Policy={options,meta,profile,key:JSON.stringify({meta,profile,options})};
  return cp191Policy.key;
}
/* HTML export starts from the requested canonical source, never from live
   editor/Paper DOM. Its synchronous context is restored even when a renderer
   throws; live AST IDs, registries and editing sequences remain unchanged. */
export function cp191ExportReferences(ast){
  const refs=new Map();
  const walk=n=>{
    if(n.type==='definition'&&n.meta?.defKind!=='footnote'){
      for(const line of n.lines||[]){const p=cp162DLinkDefParts(line.text);if(p){const key=cp162DNormRef(p.name);if(key&&!refs.has(key))refs.set(key,p);}}
    }
    for(const child of n.children||[])walk(child);
  };
  walk(ast);return refs;
}
export function cp191ExportInline(raw){
  const result=markdownParagraphInline([{i:0,a:0,text:String(raw)}],{mode:'export',export:true});
  return result&&!result.plan.fallback?result.html:escapeHtml(String(raw));
}
