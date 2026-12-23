import { escapeHtml } from '../core/settings-rules.ts';
import { inPaperMode, settings } from '../core/state.ts';
import { markdownHtmlBlockOpen, markdownHtmlTagDelta } from './code-highlight.ts';
import {
  cp162IsAtomicBase,
  cp162Node,
  cp162ParseAtomicBase,
  cp190ProseReplace,
  cp190ReserveStash,
  cp190StashNext,
  cp191ExportContext,
} from './containers/parse.ts';
import { Markdown } from './engine.ts';
import { sanitizeURL } from './html-sanitize.ts';
import { blockTypeBase } from './indent.ts';
import { mathRangesOf } from './math-render.ts';
import { rawIntegrityFenceInfo } from './raw-fence.ts';
import { currentReferences, referencePass } from './reference-pass.ts';
import { inlineMDLayer1 } from './revtex/blocks.ts';
import { renderBlockHTMLLayer2 } from './revtex/render.ts';
import { scanTableRow, tableLayoutParts } from './table-syntax.ts';

/* CP162D ordinary-Markdown atomic block compatibility: begin */

/* Direct relation to Markdown loose-Markdown compatibility:
   Markdown parses tables / HTML / definitions recursively inside list and quote containers,
   then edits the smallest original source field. This layer follows that behavior only in
   ordinary Markdown. TW_THESIS/Paper keeps its custom table metadata, controls and flat paginator. */
export function cp162DOrdinary(){
  return !!cp191ExportContext||!settings.srcmode && !(typeof inPaperMode==='function' && inPaperMode());
}
function cp162DHasTwThesisTableMeta(raw){ return !!tableLayoutParts(String(raw==null?'':raw)).hasMeta; }
export function cp162DTableEligible(raw){ return cp162DOrdinary() && Markdown.blockType(raw)==='table' && !cp162DHasTwThesisTableMeta(raw); }
/* CP137 migration repair must not reinterpret deliberate raw-HTML block content as Markdown.
   Protect the exact HTML block bytes, repair legacy pollution only outside those blocks, then restore. */
export function cp162DProtectHtmlBlocks(source){
  source=String(source==null?'':source);const chunks=source.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)||[source],kept=[];let out='';
  for(let i=0;i<chunks.length;){
    if(chunks[i]===''&&i===chunks.length-1)break;
    const body=chunks[i].replace(/(?:\r\n|\r|\n)$/,''),ho=typeof markdownHtmlBlockOpen==='function'?markdownHtmlBlockOpen(body):null;
    if(!ho){out+=chunks[i++];continue;}
    let exact=chunks[i],depth=markdownHtmlTagDelta(body,ho.tag),j=i+1;
    while(j<chunks.length&&depth>0){
      const line=chunks[j].replace(/(?:\r\n|\r|\n)$/,'');if(!line.trim())break;
      exact+=chunks[j];depth+=markdownHtmlTagDelta(line,ho.tag);j++;
    }
    const token='\uE520CP162DHTML'+kept.length+'\uE521';kept.push(exact);out+=token;i=j;
  }
  return {text:out,kept,restore(text){let z=String(text);for(let i=0;i<kept.length;i++)z=z.split('\uE520CP162DHTML'+i+'\uE521').join(kept[i]);return z;}};
}
/* 1.3.0: legal HTML/entities are not evidence of a damaged document. In
   particular, the old heuristic rewrote examples inside inline code and math.
   Opening, typing, rendering and saving must preserve the authoritative source.
   Retain the legacy repair as an explicit operation for known damaged data. */
export function cp130ProtectLiteralSource(source){
  source=String(source);const spans=[];
  let offset=0,fence=null;
  for(const chunk of source.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)||[]){
    const body=chunk.replace(/(?:\r\n|\r|\n)$/,''),info=rawIntegrityFenceInfo(body);
    if(fence){
      if(info&&info.ch===fence.ch&&info.len>=fence.len&&/^\s*$/.test(info.tail)){
        spans.push({start:fence.start,end:offset+chunk.length});fence=null;
      }
    }else if(info)fence={...info,start:offset};
    offset+=chunk.length;
  }
  if(fence)spans.push({start:fence.start,end:source.length});
  const ticks=/`+/g;let m;
  while((m=ticks.exec(source))){
    const protectedFence=spans.find(p=>m.index>=p.start&&m.index<p.end);
    if(protectedFence){ticks.lastIndex=protectedFence.end;continue;}
    let slash=0;for(let p=m.index-1;p>=0&&source[p]==='\\';p--)slash++;
    if(slash%2)continue;
    const closing=/`+/g;closing.lastIndex=ticks.lastIndex;let end;
    while((end=closing.exec(source)))if(end[0].length===m[0].length){
      spans.push({start:m.index,end:closing.lastIndex});ticks.lastIndex=closing.lastIndex;break;
    }
  }
  if(typeof mathRangesOf==='function')spans.push(...mathRangesOf(source));
  for(const re of [/\\\[[\s\S]*?\\\]/g,/^(?: {4}| {0,3}\t)[^\r\n]*(?:\r\n|\r|\n|$)/gm]){
    while((m=re.exec(source)))spans.push({start:m.index,end:m.index+m[0].length});
  }
  spans.sort((a,b)=>a.start-b.start||b.end-a.end);const merged=[];
  for(const p of spans){const q=merged[merged.length-1];if(q&&p.start<=q.end)q.end=Math.max(q.end,p.end);else merged.push({...p});}
  let prefix='\uE522CP130L';while(source.includes(prefix))prefix+='_';
  const kept=[];let text='',pos=0;
  for(const p of merged){text+=source.slice(pos,p.start)+prefix+kept.length+'\uE523';kept.push(source.slice(p.start,p.end));pos=p.end;}
  text+=source.slice(pos);
  return {text,count:kept.length,restore(value){let out=String(value);for(let i=0;i<kept.length;i++)out=out.split(prefix+i+'\uE523').join(kept[i]);return out;}};
}
export function cp162DNormRef(s){ return String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase(); }
export function cp162DLinkDefParts(raw){
  raw=String(raw==null?'':raw);
  const m=raw.match(/^(\s*)\[([^\]]+)\]:(\s*)(<?)([^\s>]+)(>?)(?:(\s+)(["'(])([^\n]*)(["')]))?(\s*)$/);
  if(!m)return null;
  return {kind:'link',lead:m[1],name:m[2],colonSpace:m[3],angleOpen:m[4],url:m[5],angleClose:m[6],titleGap:m[7]||'',titleOpen:m[8]||'',title:m[9]||'',titleClose:m[10]||'',trail:m[11]||'',hasTitle:!!m[8]};
}
export function cp162DFootDefParts(raw){
  raw=String(raw==null?'':raw);
  const m=raw.match(/^(\s*)\[\^([^\]]+)\]:(\s?)([\s\S]*)$/);
  return m?{kind:'footnote',lead:m[1],name:m[2],colonSpace:m[3],content:m[4]}:null;
}
export function cp162DBuildDefinition(p,vals){
  if(p.kind==='link'){
    const title=String(vals.title==null?p.title:vals.title),want=p.hasTitle||title.length>0;
    return p.lead+'['+String(vals.name==null?p.name:vals.name)+']:'+p.colonSpace+p.angleOpen+
      String(vals.url==null?p.url:vals.url)+p.angleClose+
      (want?(p.titleGap||' ')+(p.titleOpen||'"')+title+(p.titleClose||'"'):'')+p.trail;
  }
  return p.lead+'[^'+String(vals.name==null?p.name:vals.name)+']:'+p.colonSpace+
    String(vals.content==null?p.content:vals.content);
}
export function cp162DReferenceDefs(){
  if(cp191ExportContext)return cp191ExportContext.refs;
  const found=referencePass||currentReferences();if(found.canonical)return found.canonical;
  const map=new Map();
  for(const {raw} of found.sources){
    const p=cp162DLinkDefParts(raw);if(!p)continue;const k=cp162DNormRef(p.name);if(k&&!map.has(k))map.set(k,p);
  }
  return found.canonical=map;
}

/* Footnote definitions are atomic blocks in the editor, including inside containers. */

export function blockTypeLayer1(src){
  const raw=String(src==null?'':src);
  if(/^\s*\[\^[^\]]+\]:/.test(raw))return 'def_footnote';
  return blockTypeBase(raw);
}

export function cp162IsAtomic(line){
  if(cp162IsAtomicBase(line))return true;
  return !!(line&&line.record&&Markdown.blockType(line.record.raw)==='def_footnote');
}

export function cp162ParseAtomicLayer1(line){
  const t=line&&line.record?Markdown.blockType(line.record.raw):'';
  if(t==='def_footnote')return cp162Node('definition',[line],{children:[],meta:{blockType:t,defKind:'footnote'},raw:line.record.raw});
  const n=cp162ParseAtomicBase(line);
  if(n&&n.type==='definition')n.meta={...(n.meta||{}),defKind:'link'};
  return n;
}

/* Reference links: the editor recognizes full and collapsed forms, but not shortcut form.
   Definitions are matched case-insensitively with whitespace normalization; first definition wins. */

export function inlineMDLayer2(src){
  if(!cp162DOrdinary()||!String(src==null?'':src).includes(']['))return inlineMDLayer1(src);
  const defs=cp162DReferenceDefs();
  if(!defs.size)return inlineMDLayer1(src);
  const stash=[];
  let raw=String(src==null?'':src);cp190ReserveStash(stash,raw,'\uE210','\uE211');
  raw=cp190ProseReplace(raw,/(^|[^!\\])\[([^\]\n]+)\]\[([^\]\n]*)\]/g,(m,pre,label,id)=>{
    const key=cp162DNormRef(id||label),d=defs.get(key);if(!d)return m;
    const token='\uE210'+cp190StashNext(stash)+'\uE211';
    stash.push({label,d,key});return pre+token;
  });
  let html=inlineMDLayer1(raw);
  html=html.replace(/\uE210(\d+)\uE211/g,(m,n)=>{
    const x=stash[+n];if(!x)return m;
    const href=escapeHtml(sanitizeURL(x.d.url.trim(),false)),title=x.d.title?` title="${escapeHtml(x.d.title)}"`:'';
    return `<a class="md-a md-ref-a" data-ref="${escapeHtml(x.key)}" href="${href}"${title}>${inlineMDLayer1(x.label)}</a>`;
  });
  return html;
}

/* Preserve the ordinary/TW_THESIS rendering split. Only ordinary Markdown gets structured definition
   wrappers; TW_THESIS/Paper keeps the pre-existing renderer byte-for-byte. */

export function renderBlockHTMLLayer3(src){
  const t=Markdown.blockType(src);
  if(cp162DOrdinary()&&t==='def_link'){
    const p=cp162DLinkDefParts(src);if(p)return `<div class="md-def-link cp162d-def-view" data-cp162d-def="link"><span class="md-def-label">[${escapeHtml(p.name)}]:</span> <span class="md-def-url">${escapeHtml(p.url)}</span>${p.hasTitle?` <span class="md-def-title">${escapeHtml(p.title)}</span>`:''}</div>`;
  }
  if(cp162DOrdinary()&&t==='def_footnote'){
    const p=cp162DFootDefParts(src);if(p)return `<div class="md-def-footnote cp162d-def-view" data-cp162d-def="footnote"><a class="fn-tag" id="fn-def-${escapeHtml(p.name)}" href="#fn-ref-${escapeHtml(p.name)}">[^${escapeHtml(p.name)}]</a>: <span class="md-def-content">${inlineMDLayer1(p.content)||''}</span></div>`;
  }
  return renderBlockHTMLLayer2(src);
}

/* ----- exact table source map ----- */
export function cp162DScanTableLine(line){
  line = String(line);
  // Values and source slices must refer to exactly the same separators.
  const {pipes, values, outerLeft, outerRight} = scanTableRow(line);
  let bounds=[];const div=pipes.slice();if(outerLeft&&div.length)div.shift();if(outerRight&&div.length)div.pop();
  const starts=[outerLeft?pipes[0]+1:0,...div.map(x=>x+1)],ends=[...div,outerRight?pipes[pipes.length-1]:line.length];
  for(let k=0;k<Math.min(starts.length,ends.length);k++){
    let a=starts[k],b=ends[k];while(a<b&&/[ \t]/.test(line[a]))a++;while(b>a&&/[ \t]/.test(line[b-1]))b--;
    bounds.push({start:a,end:b,raw:line.slice(a,b)});
  }
  return {line,pipes,outerLeft,outerRight,cells:bounds,values};
}
