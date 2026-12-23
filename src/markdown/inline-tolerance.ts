import { escapeHtml } from '../core/settings-rules.ts';
import { inPaperMode, settings } from '../core/state.ts';
import {
  cp190ProseReplace,
  cp190ReserveStash,
  cp190StashNext,
  cp191ExportContext,
} from './containers/parse.ts';
import { cp162DNormRef, cp162DReferenceDefs, inlineMDLayer2 } from './definitions.ts';
import { normalizeImgPath, sanitizeURL } from './html-sanitize.ts';
import { mathRangesOf } from './math-render.ts';
import { mayHoldLink, survivesParsing } from './canonical-html.ts';
import { markdownOptions } from './profile-options.ts';

/* CP162E2 multi-flavor clipboard and drop alignment: end */

/* CP163B — Common inline Markdown tolerance.
   Scope is ordinary rendered Markdown only. Paper/TW_THESIS, source mode and thesis
   table/pagination paths keep the V123 renderer byte-for-byte. */

const CP163B_TOKEN_L='\uE340',CP163B_TOKEN_R='\uE341';
function cp163BOrdinary(){return !!cp191ExportContext||!settings.srcmode&&!(typeof inPaperMode==='function'&&inPaperMode());}
function cp163BWordChar(ch){return !!ch&&/[\p{L}\p{N}]/u.test(ch);}
function cp163BToken(stash,kind,value){cp190StashNext(stash);const i=stash.push({kind,value})-1;return CP163B_TOKEN_L+i+CP163B_TOKEN_R;}
function cp163BReferenceImage(raw,stash){
  if(!raw.includes('![')||typeof cp162DReferenceDefs!=='function'||typeof cp162DNormRef!=='function')return raw;
  const defs=cp162DReferenceDefs();if(!defs||!defs.size)return raw;
  return cp190ProseReplace(raw,/!\[([^\]\n]+)\]\[([^\]\n]*)\]/g,(m,label,id)=>{
    const key=cp162DNormRef(id||label),d=defs.get(key);if(!d)return m;
    return cp163BToken(stash,'refimg',{label,key,d});
  });
}
function cp163BProtectMalformedStar(raw,stash){
  if(!raw.includes('**'))return raw;
  return cp190ProseReplace(raw,/(^|[^*])\*(?=\S)([^*\n]*?\S)\*\*(?!\*)/g,(m,pre,body)=>
    pre+cp163BToken(stash,'literal','*')+body+'**');
}
function cp163BProtectIntrawordUnderscore(raw,stash){
  /* 1.1.7.1 / CP171: Inline TeX must remain byte-for-byte intact.  The
     Markdown-compatible intraword-underscore guard applies only to ordinary
     prose; otherwise valid subscripts such as $C_1$ are replaced by
     private-use placeholders before KaTeX sees them and render as red parse
     errors.  mathRangesOf() is the shared source of truth for this boundary. */
  if(!raw.includes('_'))return raw;
  let mathRanges=null;
  return cp190ProseReplace(raw,/_+/g,(run,off,whole)=>{
    mathRanges??=typeof mathRangesOf==='function'?mathRangesOf(raw):[];
    if(mathRanges.some(r=>off>=r.start&&off+run.length<=r.end))return run;
    const prev=whole[off-1]||'',next=whole[off+run.length]||'';
    return cp163BWordChar(prev)&&cp163BWordChar(next)?cp163BToken(stash,'literal',run):run;
  });
}
function cp163BProtectHardBreak(raw,stash){
  if(!raw.includes('\n'))return raw;
  return cp190ProseReplace(raw,/[ \u00A0]{2,}\n/g,()=>cp163BToken(stash,'hardbreak','  \n'));
}
function cp163BReferenceImageHTML(x){
  const d=x.d||{},url=String(d.url||'').trim();
  const src=escapeHtml(sanitizeURL(typeof normalizeImgPath==='function'?normalizeImgPath(url):url,true));
  const title=d.title?` title="${escapeHtml(d.title)}"`:'';
  return `<img class="md-img md-ref-img" data-ref="${escapeHtml(x.key||'')}" draggable="false" src="${src}" alt="${escapeHtml(x.label||'')}"${title}>`;
}
function cp163BRestore(html,stash){
  if(!stash.length)return String(html);
  return String(html).replace(new RegExp(CP163B_TOKEN_L+'(\\d+)'+CP163B_TOKEN_R,'g'),(m,n)=>{
    const x=stash[+n];if(!x)return m;
    if(x.kind==='hardbreak')return '<br class="md-hardbreak">';
    if(x.kind==='refimg')return cp163BReferenceImageHTML(x.value||{});
    return escapeHtml(String(x.value==null?'':x.value));
  });
}
function cp163BTrimCandidate(text){
  let core=String(text||''),tail='';
  while(core&&/[.,;:!?'"，。；：！？、]$/.test(core)){tail=core.slice(-1)+tail;core=core.slice(0,-1);}
  const pairs=[['(',')'],['[',']'],['{','}']];
  for(const [op,cl] of pairs){
    const count=s=>[...s].reduce((n,c)=>n+(c===op?1:c===cl?-1:0),0);
    while(core.endsWith(cl)&&count(core)<0){tail=cl+tail;core=core.slice(0,-1);}
  }
  return {core,tail};
}
function cp163BAnchor(doc,display,href,kind){
  const a=doc.createElement('a');a.className='md-a md-autolink';a.dataset.autolink=kind;
  a.setAttribute('href',sanitizeURL(href,false));a.textContent=display;return a;
}
function cp163BLinkifyTextNode(node){
  const text=node.nodeValue||'';
  const re=/<(?:(?:https?|ftp):\/\/[^\s<>]+|www\.[^\s<>]+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})>|(?:https?|ftp):\/\/[^\s<]+|www\.[^\s<]+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  let m,last=0,changed=false;const frag=node.ownerDocument.createDocumentFragment();
  while((m=re.exec(text))){
    if(m.index>last)frag.append(text.slice(last,m.index));
    const angle=m[0][0]==='<'&&m[0].endsWith('>');
    const raw=angle?m[0].slice(1,-1):m[0];const t=angle?{core:raw,tail:''}:cp163BTrimCandidate(raw);
    if(!t.core){frag.append(m[0]);last=re.lastIndex;continue;}
    const email=!/^(?:https?|ftp):\/\//i.test(t.core)&&!/^www\./i.test(t.core)&&/@/.test(t.core);
    const href=email?'mailto:'+t.core:t.core;
    frag.append(cp163BAnchor(node.ownerDocument,t.core,href,email?'email':(/^www\./i.test(t.core)?'www':'url')));
    if(t.tail)frag.append(t.tail);
    changed=true;last=re.lastIndex;
  }
  if(!changed)return false;if(last<text.length)frag.append(text.slice(last));node.replaceWith(frag);return true;
}
function cp163BLinkifyHTML(html,source=null){
  if(typeof html==='string'&&survivesParsing(html,source===null||mayHoldLink(source)))return html;
  const t=document.createElement('template');t.innerHTML=String(html||'');
  const walker=document.createTreeWalker(t.content,NodeFilter.SHOW_TEXT),nodes=[];
  while(walker.nextNode()){
    const n=walker.currentNode,p=n.parentElement;
    if(p&&p.closest('a,code,pre,script,style,textarea,.katex,.mjx,.md-meta,.md-content'))continue;
    if(/(?:https?|ftp):\/\/|\bwww\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(n.nodeValue||''))nodes.push(n);
  }
  nodes.forEach(cp163BLinkifyTextNode);return t.innerHTML;
}
export function inlineMDLayer3(src){
  if(!cp163BOrdinary())return inlineMDLayer2(src);
  const stash=[],source=String(src==null?'':src);let raw=source;cp190ReserveStash(stash,raw,CP163B_TOKEN_L,CP163B_TOKEN_R);
  raw=cp163BReferenceImage(raw,stash);
  raw=cp163BProtectHardBreak(raw,stash);
  raw=cp163BProtectMalformedStar(raw,stash);
  raw=cp163BProtectIntrawordUnderscore(raw,stash);
  let html=inlineMDLayer2(raw);html=cp163BRestore(html,stash);const noAuto=markdownOptions().noAutoLink===true;html=noAuto?html:cp163BLinkifyHTML(html,source);return html;
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP163B_INLINE_COMPAT__=Object.freeze({
  checkpoint:'CP163B',version:'1.0.11.1',build:'CP163B-EKDETA-COMMON-INLINE-TOLERANCE-MATH-SAFE',
  policy:'ordinary-markdown-only-autolink-intraword-hardbreak-reference-image-math-ranges-protected-paper-twthesis-isolated',
  linkify:cp163BLinkifyHTML,trimCandidate:cp163BTrimCandidate,
  get nativeMacAcceptance(){return false;}
});
}
