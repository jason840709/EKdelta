import { escapeHtml } from '../core/settings-rules.ts';
import { inPaperMode, settings } from '../core/state.ts';
import { markdownHtmlBlockOpen, markdownHtmlTagDelta } from './code-highlight.ts';
import {
  cp162CharsForColumns,
  cp162Explicit,
  cp162FenceClose,
  cp162IndentColumns,
  cp162IndentedPrefix,
  cp162IsBlank,
  cp162IsHr,
  cp162Leading,
  cp162MatchFence,
  cp162MatchHeading,
  cp162MatchIndentedCode,
  cp162MatchList,
  cp162MatchQuote,
  cp162Node,
  cp162ParseParagraphBase,
  cp162ParseSequenceBase,
  cp162SetContent,
  cp162StripChars,
  cp162StripIndentColumns,
  cp162VirtualLines,
  cp190ProseReplace,
  cp190ReserveStash,
  cp190StashNext,
  cp191ExportContext,
} from './containers/parse.ts';
import { cp162IsAtomic, cp162ParseAtomicLayer1 } from './definitions.ts';
import { normalizeImgPath, sanitizeURL } from './html-sanitize.ts';
import { markdownOptions } from './profile-options.ts';
import { currentReferences, referencePass } from './reference-pass.ts';
import { blockType, inlineMDLayer5 } from './smart-typography.ts';

/* CP164 Unicode/smart punctuation/math edges: end */

/* CP165 — Markdown-compatible composite container compatibility.
   Direct purpose: Markdown recursively reparses the stripped contents of list and
   blockquote containers.  Earlier CP162 projections could parse a table/math/
   HTML block when it was already one canonical block (common in lists), but a
   blockquote stores each prefixed line as a separate canonical block.  The
   result was that valid or loose atomic blocks inside quotes/alerts degraded to
   paragraphs.  This layer groups those stripped virtual lines at the same
   recursive parser stage used by Markdown.  It is ordinary-Markdown projection
   only; Paper/TW_THESIS retain the flat canonical paginator and custom table model. */

const CP165_TOKEN_L='\uE570',CP165_TOKEN_R='\uE571';

function cp165Ordinary(){
  return !!cp191ExportContext||!settings.srcmode && !(typeof inPaperMode==='function'&&inPaperMode());
}
function cp165Join(lines,a,b){return lines.slice(a,b).map(x=>String(x&&x.text||'')).join('\n');}

function cp165StripAtomicContainerIndent(line){
  const record=line&&line.record,src=String(record&&record.raw||'');
  if(!src.includes('\n')||!(line.sliceStart>0))return String(line&&line.text||'');
  const removed=cp162IndentColumns(src.slice(0,line.sliceStart));
  return src.split('\n').map(x=>x.slice(cp162CharsForColumns(x,removed))).join('\n');
}
/* A canonical multiline block keeps all physical lines in one record.  When
   nested lists strip their container indentation, the old parser stripped only
   the first physical line and then classified the original 4-space record as
   code.  Markdown classifies after removing the container prefix from every
   physical line. */
export function cp162ParseAtomic(line,ctx){
  if(!(line&&line.record&&line.record.raw.includes('\n')&&line.sliceStart>0))return (cp162ParseAtomicLayer1 as any)(line,ctx);
  const raw=cp165StripAtomicContainerIndent(line),t=blockType(raw),texts=raw.split('\n').map(text=>({text}));
  if(t==='code'){
    const open=cp162MatchFence(texts[0]?.text||'');
    if(open){const closed=texts.length>1&&cp162FenceClose(texts[texts.length-1].text,open),body=texts.slice(1,closed?-1:undefined);const n=cp162Node('fence',[line],{children:[],meta:{lang:open.lang,char:open.char,length:open.length,closed},bodyLines:body,raw});cp162SetContent(n,[line]);return n;}
    const first=cp162MatchIndentedCode(texts[0]?.text||'');
    if(first){
      const removed=cp162IndentColumns(line.record.raw.slice(0,line.sliceStart));
      const physical=cp162VirtualLines(line.record).map(x=>cp162StripIndentColumns(x,removed));
      const margin=ctx?.inListItem&&!ctx.strict?cp162Leading(physical[0].text).columns:0;
      const body=physical.map(x=>{const p=cp162IndentedPrefix(x.text);return p?(margin?cp162StripIndentColumns(x,margin):cp162StripChars(x,p.prefixChars)):x;});
      const n=cp162Node('indented_code',[line],{children:[],bodyLines:body,meta:{indented:true,...(margin?{codeIndentColumns:margin}:{})},raw});
      cp162SetContent(n,body);return n;
    }
  }
  const map={table:'table',html:'html_block',meta:'meta_block',toc:'toc',def_link:'definition',def_footnote:'definition'};
  const n=cp162Node(map[t]||'atomic',[line],{children:[],meta:{blockType:t},raw});
  if(n.type==='definition')n.meta.defKind=t==='def_footnote'?'footnote':'link';
  return n;
}

function cp165NodeForAtomic(lines,a,b,raw,type){
  const used=lines.slice(a,b),map={table:'table',html:'html_block',def_link:'definition',def_footnote:'definition'};
  const node=cp162Node(map[type]||'atomic',used,{children:[],raw,meta:{blockType:type}});
  if(node.type==='definition')node.meta.defKind=type==='def_footnote'?'footnote':'link';
  return node;
}
function cp165Options(){return markdownOptions()||{};}
function cp165MathAt(lines,i){
  const first=String(lines[i]?.text||''),opt=cp165Options();
  let close=null;
  if(/^\s*\\\[\s*$/.test(first)){
    if(opt.noLegacyMath===true)return null;close=/^\s*\\\]\s*$/;
  }else{
    const m=first.match(/^\s*\$\$(?:\s*\{([^}\n]+)\})?\s*$/);
    if(!m)return null;
    const tag=m[1]||'';
    close=tag?new RegExp('^\\s*\\$\\$\\s*\\{'+tag.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\}\\s*$'):/^\s*\$\$\s*$/;
  }
  for(let j=i+1;j<lines.length;j++)if(close.test(String(lines[j]?.text||''))){
    const raw=cp165Join(lines,i,j+1);if(blockType(raw)==='math')return {node:cp165NodeForAtomic(lines,i,j+1,raw,'math'),next:j+1};
    break;
  }
  return null;
}
function cp165HtmlAt(lines,i){
  const first=String(lines[i]?.text||''),open=typeof markdownHtmlBlockOpen==='function'?markdownHtmlBlockOpen(first):null;
  if(!open)return null;
  let depth=typeof markdownHtmlTagDelta==='function'?markdownHtmlTagDelta(first,open.tag):0,j=i+1;
  if(depth<=0){const raw=first;return blockType(raw)==='html'?{node:cp165NodeForAtomic(lines,i,i+1,raw,'html'),next:i+1}:null;}
  while(j<lines.length){
    const t=String(lines[j]?.text||'');
    if(!t.trim())break;
    depth+=markdownHtmlTagDelta(t,open.tag);j++;if(depth<=0)break;
  }
  const raw=cp165Join(lines,i,j);return blockType(raw)==='html'?{node:cp165NodeForAtomic(lines,i,j,raw,'html'),next:j}:null;
}
function cp165TableAt(lines,i){
  if(i+1>=lines.length)return null;
  /* 第二行不是分隔列（或第一行不是版面註解）就不可能是表格，不必一行一行接起來試。 */
  const second=String(lines[i+1]?.text||'');
  if(!/^[^\S\n]*[:|-][\s:|-]*?(?:\n|$)/.test(second)&&!String(lines[i]?.text||'').trimStart().startsWith('<!--'))return null;
  /* A table candidate must become a table with at least header+delimiter. */
  let end=-1;
  for(let j=i+2;j<=Math.min(lines.length,i+64);j++){
    const raw=cp165Join(lines,i,j),t=blockType(raw);
    if(t==='table')end=j;
    if(j<lines.length){
      const n=String(lines[j]?.text||'');
      if(!n.trim()||cp162MatchList(n)||cp162MatchQuote(n)||cp162MatchHeading(n,true)||cp162MatchFence(n)||cp162IsHr(n))break;
    }
  }
  if(end<0)return null;
  const raw=cp165Join(lines,i,end);return {node:cp165NodeForAtomic(lines,i,end,raw,'table'),next:end};
}
function cp165DefinitionAt(lines,i){
  const raw=String(lines[i]?.text||''),t=blockType(raw);
  if(t==='def_link'||t==='def_footnote')return {node:cp165NodeForAtomic(lines,i,i+1,raw,t),next:i+1};
  return null;
}
function cp165AtomicAt(lines,i,ctx){
  if(!lines[i]||cp162IsBlank(lines[i])||cp162IsAtomic(lines[i]))return null;
  /* At a blockquote's outer level, indented lines belong to a list item and
     must be claimed by the list parser first.  After list indentation is
     stripped, ctx.inListItem is true and the same detector runs recursively. */
  if(cp162Leading(lines[i].text).columns>=2)return null;
  return cp165DefinitionAt(lines,i)||cp165MathAt(lines,i)||cp165HtmlAt(lines,i)||cp165TableAt(lines,i);
}

/* Paragraphs must stop immediately before a recursively-recognized atomic
   child.  This is the same precedence principle as Markdown's block parser. */
export function cp162ParseParagraph(lines,i,ctx){
  if(!ctx?.inContainer)return cp162ParseParagraphBase(lines,i,ctx);
  const used=[lines[i]];let j=i+1;
  while(j<lines.length&&!cp162IsBlank(lines[j])){
    /* Indented code cannot interrupt an existing paragraph. Without the
       separating blank, a deeply indented marker is literal continuation. */
    if(cp162MatchIndentedCode(lines[j].text)){used.push(lines[j]);j++;continue;}
    if(cp162Explicit(lines[j],ctx)||cp165AtomicAt(lines,j,ctx))break;
    used.push(lines[j]);j++;
  }
  return {node:cp162Node('paragraph',used,{children:[]}),next:j};
}

/* Only quote/alert-derived virtual lines need regrouping.  Top-level and
   Paper/TW_THESIS block records retain their existing byte-stable parser path. */
export function cp162ParseSequence(lines,ctx){
  if(!ctx?.inContainer)return cp162ParseSequenceBase(lines,ctx);
  const out=[];let i=0;
  while(i<lines.length){
    const atom=cp165AtomicAt(lines,i,ctx);
    if(atom){out.push(atom.node);i=atom.next;continue;}
    let next=i+1;
    while(next<lines.length&&!cp165AtomicAt(lines,next,ctx))next++;
    const part=lines.slice(i,next),nodes=cp162ParseSequenceBase(part,ctx);out.push(...nodes);i=next;
  }
  return out;
}

/* Reference definitions prefixed by one or more quote markers are visible to
   reference links/images in the same document in the editor.  CP162D's
   original definition map intentionally scans canonical blocks; extend the
   final inline projection with a stripped-container map without rewriting raw. */
function cp165NormRef(s){return String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase();}
function cp165StripQuote(s){
  let x=String(s==null?'':s);
  for(let k=0;k<8;k++){const m=x.match(/^[ \t]{0,3}>[ \t]?/);if(!m)break;x=x.slice(m[0].length);}
  return x;
}
function cp165ReferenceDefs(){
  if(cp191ExportContext)return cp191ExportContext.refs;
  const found=referencePass||currentReferences();if(found.quoted)return found.quoted;
  const map=new Map();
  for(const {raw} of found.sources){
    for(const rawLine of raw.split('\n')){
      const line=cp165StripQuote(rawLine);
      const m=line.match(/^\s*\[([^\]^][^\]]*)\]:(\s*)(<?)([^\s>]+)(>?)(?:(\s+)(["'(])([^\n]*)(["')]))?\s*$/);
      if(!m)continue;const key=cp165NormRef(m[1]);if(!key||map.has(key))continue;
      map.set(key,{name:m[1],url:m[4],title:m[8]||''});
    }
  }
  return found.quoted=map;
}
function cp165Token(stash,kind,value){cp190StashNext(stash);const i=stash.push({kind,value})-1;return CP165_TOKEN_L+i+CP165_TOKEN_R;}
function cp165RestoreRefs(html,stash){
  return String(html).replace(new RegExp(CP165_TOKEN_L+'(\\d+)'+CP165_TOKEN_R,'g'),(m,n)=>{
    const x=stash[+n];if(!x)return m;
    const d=x.value.d,title=d.title?` title="${escapeHtml(d.title)}"`:'';
    if(x.kind==='image'){
      const src=escapeHtml(sanitizeURL(typeof normalizeImgPath==='function'?normalizeImgPath(d.url):d.url,true));
      return `<img class="md-img md-ref-img cp165-container-ref" data-ref="${escapeHtml(x.value.key)}" draggable="false" src="${src}" alt="${escapeHtml(x.value.label)}"${title}>`;
    }
    return `<a class="md-a md-ref-a cp165-container-ref" data-ref="${escapeHtml(x.value.key)}" href="${escapeHtml(sanitizeURL(d.url,false))}"${title}>${inlineMDLayer5(x.value.label)}</a>`;
  });
}
export function inlineMD(src){
  /* 沒有 [文字][名稱] 就用不到參照定義 */
  if(!cp165Ordinary()||!String(src==null?'':src).includes(']['))return inlineMDLayer5(src);
  const defs=cp165ReferenceDefs();if(!defs.size)return inlineMDLayer5(src);
  const stash=[];let raw=String(src==null?'':src);cp190ReserveStash(stash,raw,CP165_TOKEN_L,CP165_TOKEN_R);
  raw=cp190ProseReplace(raw,/!\[([^\]\n]+)\]\[([^\]\n]*)\]/g,(m,label,id)=>{
    const key=cp165NormRef(id||label),d=defs.get(key);return d?cp165Token(stash,'image',{label,key,d}):m;
  });
  raw=cp190ProseReplace(raw,/(^|[^!\\])\[([^\]\n]+)\]\[([^\]\n]*)\]/g,(m,pre,label,id)=>{
    const key=cp165NormRef(id||label),d=defs.get(key);return d?pre+cp165Token(stash,'link',{label,key,d}):m;
  });
  return cp165RestoreRefs(inlineMDLayer5(raw),stash);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

window.__CP165_COMPOSITE_ACCEPTANCE__=Object.freeze({
  checkpoint:'CP165',version:'1.0.14',build:'CP165-EKDETA-COMPOSITE-COMPATIBILITY-ACCEPTANCE',
  policy:'original-runtime-recursive-quote-atomic-composite-corpus-exact-raw-paper-twthesis-thesis-isolation',
  expectedCompositeCases:256,recursiveAtomicAt:cp165AtomicAt,referenceDefs:cp165ReferenceDefs,
  originalMacFinalAcceptance:false
});
}
