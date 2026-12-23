import { Markdown } from '../engine.ts';
import { markdownInlineSyntax } from '../inline-syntax.ts';
import { markdownOptions } from '../profile-options.ts';

/* CP190: wrappers may interpret prose, while literal bodies and targets keep
   their exact input. Ranges are recalculated after each length-changing pass. */
export function cp190ProtectedInlineRanges(raw,allowMath){
  const plan=markdownInlineSyntax(String(raw));
  if(plan.fallback)return [{start:0,end:String(raw).length}];
  const all=[];
  for(const t of plan.tokens){
    if(t.kind==='math'&&allowMath)continue;
    if(['code','math','html-tag','html-literal','comment','link','image'].includes(t.kind))all.push({start:t.start,end:t.end});
  }
  all.sort((a,b)=>a.start-b.start||b.end-a.end);
  const out=[];for(const r of all){const last=out[out.length-1];if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else out.push({...r});}return out;
}
export function cp190ProseReplace(raw,re,replacer,allowMath=false){
  raw=String(raw);let ranges=null; // 多半一處都找不到，找到第一處才需要知道哪裡不能動
  return raw.replace(re,(...args)=>{
    const at=typeof args[args.length-1]==='object'?args.length-3:args.length-2,start=args[at],end=start+args[0].length;ranges??=cp190ProtectedInlineRanges(raw,allowMath);
    let lo=0,hi=ranges.length;while(lo<hi){const mid=(lo+hi)>>1;if(ranges[mid].end<=start)lo=mid+1;else hi=mid;}
    if(lo<ranges.length&&ranges[lo].start<end)return args[0];
    return replacer(...args);
  });
}
export function cp190ReserveStash(stash,raw,left,right){
  if(!String(raw).includes(left))return stash;
  stash.cp190Reserved=new Set([...String(raw).matchAll(new RegExp(left+'(\\d+)'+right,'g'))].map(m=>String(Number(m[1]))));
  return stash;
}
export function cp190StashNext(stash){while(stash.cp190Reserved?.has(String(stash.length)))stash.push(null);return stash.length;}

/* ============================================================
   CP162C2 — Markdown-compatible container editing layer
   Grammar: container-aware Markdown block parsing.
   Canonical Markdown remains blocks[] / LosslessMarkdownDocument.
   CP162C2 keeps CP162C1 selective projection, then follows original
   Markdown node split/upstream behavior for Enter, Backspace and Delete
   inside loose list/blockquote containers. Exact raw remains authoritative.
   ============================================================ */

export const CP162 = Object.freeze({
  checkpoint:'CP162C2', version:'1.0.7', build:'CP162C2-EKDETA-CONTAINER-EDIT-TRANSACTIONS',
  policy:'ekdeta-original-container-edit-transactions-with-paper-twthesis-revtex-isolation'
});
export const CP162_NODE_TYPES = new Set(['document','list','list_item','blockquote','alert','paragraph','blank','heading','setext_heading','fence','indented_code','table','html_block','meta_block','toc','definition','atomic','hr']);
export let cp162Ast = null;
export let cp162Projection = [];
export let cp162DetachedProjection = new Map();
export let cp162Applying = false;
export let cp162Suspending = false;
export let cp162Frame = 0;
export let cp162NodeSeq = 0;
export let cp191ExportContext = null;
export let cp162LastBlocks = [];
export let cp162LastStats = null;
export let cp162LastDirtyWindow = null;
export let cp162LastUpdate = null;
export let cp162FallbackCount = 0;

export function cp162Clamp(n,a,b){ n=Number.isFinite(+n)?+n:a; return Math.max(a,Math.min(b,n)); }
export function cp162IndentColumns(s){
  let n=0; for(const ch of String(s==null?'':s)) n += ch==='\t' ? 2 : 1; return n;
}
export function cp162CharsForColumns(s, columns){
  const raw=String(s==null?'':s); let cols=0,i=0;
  while(i<raw.length && cols<columns && (raw[i]===' '||raw[i]==='\t')){ cols += raw[i]==='\t'?2:1; i++; }
  return i;
}
export function cp162Leading(text){
  const m=String(text==null?'':text).match(/^([ \t]*)/); const raw=m?m[1]:'';
  return {raw,chars:raw.length,columns:cp162IndentColumns(raw)};
}
function cp162RawOffset(norm,d=Markdown.cp162Doc()){
  return d&&typeof d.rawOffsetFromNormalized==='function'?d.rawOffsetFromNormalized(norm):norm;
}
export function cp162ExactSlice(a,b){
  const d=Markdown.cp162Doc(); if(!d||typeof d.serialize!=='function')return null;
  return d.serialize().slice(cp162RawOffset(a,d),cp162RawOffset(b,d));
}
function cp162BuildRecords(sourceBlocks){
  const out=[]; let norm=0;
  for(let i=0;i<sourceBlocks.length;i++){
    const raw=String(sourceBlocks[i]==null?'':sourceBlocks[i]);
    out.push({index:i,raw,normStart:norm,normEnd:norm+raw.length});
    norm += raw.length + (i+1<sourceBlocks.length?1:0);
  }
  return {records:out,normalizedLength:norm};
}
function cp162Virtual(record, sliceStart=0, sliceEnd=null){
  const end=sliceEnd==null?record.raw.length:cp162Clamp(sliceEnd,sliceStart,record.raw.length);
  const start=cp162Clamp(sliceStart,0,end);
  return {record,sliceStart:start,sliceEnd:end,text:record.raw.slice(start,end)};
}
export function cp162VirtualLines(record){
  const raw=String(record&&record.raw!=null?record.raw:'');const out=[];let start=0;
  for(let i=0;i<=raw.length;i++)if(i===raw.length||raw[i]==='\n'){out.push(cp162Virtual(record,start,i));start=i+1;}
  return out;
}
export function cp162StripChars(line, count){
  return cp162Virtual(line.record,Math.min(line.sliceEnd,line.sliceStart+Math.max(0,count)),line.sliceEnd);
}
export function cp162StripIndentColumns(line, columns){
  const n=cp162CharsForColumns(line.text,columns); return cp162StripChars(line,n);
}
export function cp162LineSegment(line){
  const ns=line.record.normStart+line.sliceStart, ne=line.record.normStart+line.sliceEnd;
  return {blockIndex:line.record.index,localStart:line.sliceStart,localEnd:line.sliceEnd,normalizedStart:ns,normalizedEnd:ne};
}
/* 含原文位元組位置的完整範圍，只有除錯與稽核會看，要的時候才算。 */
function cp162Range(lines){
  const d=Markdown.cp162Doc(),segs=lines.map(l=>{const g=cp162LineSegment(l);return {...g,rawStart:cp162RawOffset(g.normalizedStart,d),rawEnd:cp162RawOffset(g.normalizedEnd,d)};});
  if(!segs.length)return {normalizedStart:0,normalizedEnd:0,rawStart:cp162RawOffset(0,d),rawEnd:cp162RawOffset(0,d),segments:[]};
  return {normalizedStart:segs[0].normalizedStart,normalizedEnd:segs[segs.length-1].normalizedEnd,
          rawStart:segs[0].rawStart,rawEnd:segs[segs.length-1].rawEnd,segments:segs};
}
/* 解析出來的一個節點。它在第幾段、原文的哪裡，都由 lines 指到的紀錄當場算出，不另外存一份；
   否則前面多打一個字，後面每個節點存的位置就全部要改寫一遍。lines 一定依段落順序排列。 */
class Cp162Node {
  declare id: string; declare type: string; declare children: any[]; declare lines: any[]; declare contentFrom: any[];
  constructor(type,lines){this.id='cp162n'+(++cp162NodeSeq);this.type=type;this.children=[];this.lines=lines||[];}
  get source(){return cp162Range(this.lines);}
  get content(){return cp162Range(this.contentFrom||this.lines);}
  get blockRange(){const l=this.lines;return l.length?{start:l[0].record.index,end:l[l.length-1].record.index}:{start:-1,end:-1};}
}
export function cp162Node(type, lines, extra){return Object.assign(new Cp162Node(type,lines) as any,extra||{});}
export function cp162SetContent(node, lines){ node.contentFrom=lines||[]; return node; }
export function cp162MatchList(text){
  const raw=String(text==null?'':text); let m;
  m=raw.match(/^([ \t]*)([-+*])([ \t]+)\[([ xX])\]([ \t]+)(.*)$/);
  if(m){
    const prefix=m[1]+m[2]+m[3]+'['+m[4]+']'+m[5];
    return {kind:'ul',task:true,checked:m[4].toLowerCase()==='x',indent:m[1],indentColumns:cp162IndentColumns(m[1]),
      marker:m[2],number:null,prefix,prefixChars:prefix.length,content:m[6],contentColumns:cp162IndentColumns(prefix)};
  }
  m=raw.match(/^([ \t]*)([-+*])([ \t]+)(.*)$/);
  if(m){ const prefix=m[1]+m[2]+m[3]; return {kind:'ul',task:false,checked:false,indent:m[1],indentColumns:cp162IndentColumns(m[1]),
      marker:m[2],number:null,prefix,prefixChars:prefix.length,content:m[4],contentColumns:cp162IndentColumns(prefix)}; }
  /* Ordered-list grammar: ordered markers accept both `.` and `)`. */
  m=raw.match(/^([ \t]*)(\d+)([.)])([ \t]+)(.*)$/);
  if(m){ const prefix=m[1]+m[2]+m[3]+m[4]; return {kind:'ol',task:false,checked:false,indent:m[1],indentColumns:cp162IndentColumns(m[1]),
      marker:m[3],number:Math.max(1,Number(m[2])||1),prefix,prefixChars:prefix.length,content:m[5],contentColumns:cp162IndentColumns(prefix)}; }
  return null;
}
export function cp162MatchQuote(text){
  const m=String(text==null?'':text).match(/^([ \t]{0,3}>[ \t]?)(.*)$/); return m?{prefix:m[1],prefixChars:m[1].length,content:m[2]}:null;
}
export function cp162MatchHeading(text, allowLoose){
  const raw=String(text==null?'':text); let m=raw.match(/^([ \t]*)(#{1,6})([ \t]+)([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/);
  if(m)return {level:m[2].length,markerChars:m[1].length+m[2].length+m[3].length,content:m[4],loose:false};
  if(allowLoose&&(m=raw.match(/^([ \t]*)(#{1,6})(?=[^#\s])([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/)))
    return {level:m[2].length,markerChars:m[1].length+m[2].length,content:m[3],loose:true};
  return null;
}
export function cp162MatchFence(text){
  const m=String(text==null?'':text).match(/^([ \t]{0,3})(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*$/);
  return m?{indent:m[1],run:m[2],char:m[2][0],length:m[2].length,lang:m[3]||'',prefixChars:m[1].length}:null;
}
export function cp162FenceClose(text, open){
  const rx=new RegExp('^[ \\t]{0,3}'+(open.char==='`'?'`':'~')+'{'+open.length+',}[ \\t]*$'); return rx.test(String(text));
}
export function cp162IsBlank(line){return !line||line.text===''||/^\s*$/.test(line.text);}
export function cp162IsHr(text){return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(String(text));}
function cp162MatchSetext(text){
  const m=String(text==null?'':text).match(/^ *(=|-){2,}[\s\u00A0]*$/);return m?{level:m[1]==='='?1:2}:null;
}
export function cp162IndentedPrefix(text){
  const m=String(text==null?'':text).match(/^( {4}|(?: {0,3}\t))/);return m?{prefix:m[1],prefixChars:m[1].length}:null;
}
export function cp162MatchIndentedCode(text){
  const raw=String(text==null?'':text),p=cp162IndentedPrefix(raw);return p&&raw.slice(p.prefixChars).trim()?{...p,content:raw.slice(p.prefixChars)}:null;
}
export function cp162IsAtomicBase(line){return !!(line&&line.record.raw.includes('\n'));
}
export function cp162Explicit(line,ctx){
  if(!line||cp162IsBlank(line))return true;
  if(Markdown.cp162IsAtomic(line))return true;
  const t=line.text;
  return !!(cp162MatchList(t)||cp162MatchQuote(t)||cp162MatchHeading(t,!ctx.strict)||cp162MatchFence(t)||cp162MatchIndentedCode(t)||cp162IsHr(t));
}
function cp162LazyEligible(line,ctx){
  if(!line||cp162IsBlank(line)||Markdown.cp162IsAtomic(line))return false;
  const t=line.text;
  if(cp162MatchList(t)||cp162MatchQuote(t)||cp162MatchHeading(t,!ctx.strict)||cp162MatchFence(t)||cp162MatchIndentedCode(t)||cp162IsHr(t))return false;
  return true;
}
function cp162BelongsAfterBlank(lines,k,baseIndent,contentColumns,strict){
  if(k>=lines.length||cp162IsBlank(lines[k]))return false;
  const lead=cp162Leading(lines[k].text), lm=cp162MatchList(lines[k].text);
  if(lm&&lm.indentColumns>baseIndent)return strict?lm.indentColumns>=contentColumns:lm.indentColumns>=baseIndent+2;
  return strict?lead.columns>=contentColumns:lead.columns>=baseIndent+2;
}
function cp162ParseFence(lines,i,ctx){
  const open=cp162MatchFence(lines[i].text); if(!open)return null;
  const used=[lines[i]],body=[]; let j=i+1,closed=false;
  while(j<lines.length){ const l=lines[j]; used.push(l); if(cp162FenceClose(l.text,open)){closed=true;j++;break;} body.push(l); j++; }
  const n=cp162Node('fence',used,{children:[],meta:{lang:open.lang,char:open.char,length:open.length,closed},bodyLines:body});
  cp162SetContent(n,body); return {node:n,next:j};
}
function cp162ParseList(lines,i,ctx){
  const first=cp162MatchList(lines[i].text); if(!first)return null;
  const strict=!!ctx.strict, baseIndent=first.indentColumns, kind=first.kind, items=[]; let j=i;
  while(j<lines.length){
    const marker=cp162MatchList(lines[j].text);
    if(!marker||marker.indentColumns!==baseIndent||marker.kind!==kind)break;
    const itemSource=[lines[j]], inner=[cp162StripChars(lines[j],marker.prefixChars)];
    const itemStart=j; let k=j+1, blankRun=0;
    while(k<lines.length){
      const line=lines[k];
      if(cp162IsBlank(line)){
        blankRun++;
        if(blankRun>1||!cp162BelongsAfterBlank(lines,k+1,baseIndent,marker.contentColumns,strict))break;
        itemSource.push(line); inner.push(line); k++; continue;
      }
      const lm=cp162MatchList(line.text);
      if(lm&&lm.indentColumns===baseIndent)break;
      if(lm&&lm.indentColumns<baseIndent)break;
      const lead=cp162Leading(line.text);
      const minIndent=strict?marker.contentColumns:baseIndent+2;
      if(lead.columns>=minIndent){
        const stripCols=lead.columns>=marker.contentColumns?marker.contentColumns:minIndent;
        itemSource.push(line); inner.push(cp162StripIndentColumns(line,stripCols)); blankRun=0; k++; continue;
      }
      if(blankRun===0&&cp162LazyEligible(line,{...ctx,inContainer:true})){
        itemSource.push(line); inner.push(line); k++; continue;
      }
      break;
    }
    const children=Markdown.cp162ParseSequence(inner,{...ctx,inContainer:true,inListItem:true});
    const item=cp162Node('list_item',itemSource,{children,meta:{...marker},innerLines:inner});
    cp162SetContent(item,inner); items.push(item); j=k;
    if(j===itemStart)j++;
  }
  const all=[]; items.forEach(x=>all.push(...x.lines));
  const node=cp162Node('list',all,{children:items,meta:{kind,start:first.number||1,indentColumns:baseIndent,strict}});
  return {node,next:j};
}
function cp162ParseBlockquote(lines,i,ctx){
  const qm0=cp162MatchQuote(lines[i].text); if(!qm0)return null;
  const source=[],inner=[]; let j=i,have=false;
  while(j<lines.length){
    const line=lines[j],qm=cp162MatchQuote(line.text);
    if(qm){source.push(line);inner.push(cp162StripChars(line,qm.prefixChars));have=true;j++;continue;}
    if(have&&!cp162IsBlank(line)&&cp162LazyEligible(line,{...ctx,inContainer:true})){
      const lead=cp162Leading(line.text);
      source.push(line);inner.push(lead.columns>=2?cp162StripIndentColumns(line,2):line);j++;continue;
    }
    break;
  }
  let parseInner=inner,alert='';
  if(inner.length && markdownOptions().enableAlert!==false){
    const am=inner[0].text.match(/^\s*\[!(note|warning|important|tip|caution)\]\s*(.*)$/i);
    if(am){
      alert=am[1].toLowerCase();
      const markerEnd=inner[0].text.length-am[2].length;
      const first=cp162StripChars(inner[0],markerEnd);
      parseInner=am[2].length?[first,...inner.slice(1)]:inner.slice(1);
    }
  }
  const children=Markdown.cp162ParseSequence(parseInner,{...ctx,inContainer:true,inBlockquote:true});
  const type=alert?'alert':'blockquote';
  const node=cp162Node(type,source,{children,innerLines:inner,meta:alert?{alert}:undefined});cp162SetContent(node,inner);
  return {node,next:j};
}
export function cp162ParseAtomicBase(line){
  const raw=line.record.raw,t=typeof Markdown.blockType==='function'?Markdown.blockType(raw):'atomic',vlines=cp162VirtualLines(line.record);
  if(t==='h'&&vlines.length===2){
    const m=cp162MatchSetext(vlines[1].text);
    if(m){const n=cp162Node('setext_heading',vlines,{children:[],meta:m,contentLines:[vlines[0]],raw});cp162SetContent(n,[vlines[0]]);return n;}
  }
  if(t==='code'&&vlines.length){
    const open=cp162MatchFence(vlines[0].text);
    if(open){const closed=vlines.length>1&&cp162FenceClose(vlines[vlines.length-1].text,open),body=vlines.slice(1,closed?-1:undefined);const n=cp162Node('fence',vlines,{children:[],meta:{lang:open.lang,char:open.char,length:open.length,closed},bodyLines:body,raw});cp162SetContent(n,body);return n;}
    if(cp162MatchIndentedCode(vlines[0].text)){
      const body=[];for(const l of vlines){const p=cp162IndentedPrefix(l.text);body.push(p?cp162StripChars(l,p.prefixChars):l);}
      const n=cp162Node('indented_code',vlines,{children:[],bodyLines:body,meta:{indented:true},raw});cp162SetContent(n,body);return n;
    }
  }
  const map={table:'table',html:'html_block',meta:'meta_block',toc:'toc',def_link:'definition'};
  return cp162Node(map[t]||'atomic',[line],{children:[],meta:{blockType:t},raw});
}
function cp162ParseSetext(lines,i){
  if(i+1>=lines.length||cp162IsBlank(lines[i]))return null;
  const m=cp162MatchSetext(lines[i+1].text);if(!m)return null;
  const used=[lines[i],lines[i+1]],n=cp162Node('setext_heading',used,{children:[],meta:m,contentLines:[lines[i]]});
  cp162SetContent(n,[lines[i]]);return {node:n,next:i+2};
}
function cp162ParseIndentedCode(lines,i,ctx){
  const first=cp162MatchIndentedCode(lines[i].text);if(!first)return null;
  /* A list's indented-code block uses its first physical payload line as
     the margin, retaining subsequent lines' relative indentation. This is
     the observed loose-container policy; top-level code still strips only
     one four-space/Tab prefix. Never trim the payload itself. */
  const margin=ctx?.inListItem&&!ctx.strict?cp162Leading(lines[i].text).columns:0;
  const used=[],body=[];let j=i;
  while(j<lines.length){
    const line=lines[j],p=cp162IndentedPrefix(line.text);
    if(p){used.push(line);body.push(margin?cp162StripIndentColumns(line,margin):cp162StripChars(line,p.prefixChars));j++;continue;}
    if(cp162IsBlank(line)){used.push(line);body.push(line);j++;continue;}
    break;
  }
  while(body.length&&cp162IsBlank(body[body.length-1]))body.pop();
  const n=cp162Node('indented_code',used,{children:[],bodyLines:body,meta:{indented:true,...(margin?{codeIndentColumns:margin}:{})}});cp162SetContent(n,body);
  return {node:n,next:j};
}
export function cp162ParseParagraphBase(lines,i,ctx){
  const used=[lines[i]]; let j=i+1;
  while(j<lines.length&&!cp162IsBlank(lines[j])&&!cp162Explicit(lines[j],ctx)){used.push(lines[j]);j++;}
  return {node:cp162Node('paragraph',used,{children:[]}),next:j};
}
export function cp162ParseSequenceBase(lines,ctx){
  const out=[]; let i=0; ctx=ctx||{};
  while(i<lines.length){
    const line=lines[i];
    if(cp162IsBlank(line)){out.push(cp162Node('blank',[line],{children:[]}));i++;continue;}
    /* 整行以字母或漢字開頭：不可能是清單、引言、標題、圍欄、表格或 HTML，只可能是底線標題或一般段落 */
    if(line.sliceStart===0&&/^[A-Za-z\u4e00-\u9fff][^\n]*$/.test(line.record.raw)){
      const p=cp162ParseSetext(lines,i)||Markdown.cp162ParseParagraph(lines,i,ctx);out.push(p.node);i=p.next;continue;
    }
    const bt=typeof Markdown.blockType==='function'?Markdown.blockType(line.record.raw):'';
    if(Markdown.cp162IsAtomic(line)||bt==='toc'||bt==='def_link'||bt==='html'||bt==='meta'||bt==='table'){out.push(Markdown.cp162ParseAtomic(line,ctx));i++;continue;}
    /* Classify after the outer container's indentation has been stripped.
       A code line such as "    - Literal" is not a new nested list. */
    const ic=cp162ParseIndentedCode(lines,i,ctx); if(ic){out.push(ic.node);i=ic.next;continue;}
    const l=cp162ParseList(lines,i,ctx); if(l){out.push(l.node);i=l.next;continue;}
    const q=cp162ParseBlockquote(lines,i,ctx); if(q){out.push(q.node);i=q.next;continue;}
    /* The block parser gives M/L indented code precedence over ATX headings.
       Therefore four spaces or a Tab before `#Heading` remains code, even in Loose mode. */
    const sx=cp162ParseSetext(lines,i); if(sx){out.push(sx.node);i=sx.next;continue;}
    const h=cp162MatchHeading(line.text,!ctx.strict);
    if(h){const contentLine=cp162StripChars(line,h.markerChars);const n=cp162Node('heading',[line],{children:[],meta:h,contentLines:[contentLine]});cp162SetContent(n,[contentLine]);out.push(n);i++;continue;}
    const f=cp162ParseFence(lines,i,ctx); if(f){out.push(f.node);i=f.next;continue;}
    if(cp162IsHr(line.text)){out.push(cp162Node('hr',[line],{children:[]}));i++;continue;}
    const p=Markdown.cp162ParseParagraph(lines,i,ctx);out.push(p.node);i=p.next;
  }
  return out;
}
function cp162StableBoundary(sourceBlocks,index){
  const a=Array.isArray(sourceBlocks)?sourceBlocks:[];
  if(index<=0||index>=a.length)return true;
  return String(a[index]??'').trim()===''||String(a[index-1]??'').trim()==='';
}
export function cp162DirtyWindow(prev,next){
  const a=Array.isArray(prev)?prev:[],b=Array.isArray(next)?next:[];let prefix=0;
  while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;
  let suffix=0;
  while(suffix<a.length-prefix&&suffix<b.length-prefix&&a[a.length-1-suffix]===b[b.length-1-suffix])suffix++;
  if(prefix===a.length&&prefix===b.length)return {changed:false,start:prefix,oldStart:prefix,newStart:prefix,oldEnd:prefix-1,newEnd:prefix-1,oldSuffixStart:prefix,newSuffixStart:prefix,prefix,suffix,local:false};

  /* Markdown reparses an edited node/container, not unrelated siblings.  The
     browser adapter has block records rather than cids, so the equivalent
     stable boundary is a shared blank/top-level close point.  If no such
     boundary exists, the window conservatively reaches the document edge. */
  let start=prefix;
  while(start>0&&!(cp162StableBoundary(a,start)&&cp162StableBoundary(b,start)))start--;
  let oldSuffixStart=a.length-suffix,newSuffixStart=b.length-suffix;
  while(oldSuffixStart<a.length&&newSuffixStart<b.length&&
        !(cp162StableBoundary(a,oldSuffixStart)&&cp162StableBoundary(b,newSuffixStart))){
    oldSuffixStart++;newSuffixStart++;
  }
  const oldEnd=oldSuffixStart-1,newEnd=newSuffixStart-1;
  return {changed:true,start,oldStart:start,newStart:start,oldEnd,newEnd,oldSuffixStart,newSuffixStart,
    prefix,suffix,local:start>0||oldEnd<a.length-1||newEnd<b.length-1,
    oldBlocks:Math.max(0,oldEnd-start+1),newBlocks:Math.max(0,newEnd-start+1)};
}
function cp162CountStats(doc,parseMs,extra){
  const stats={parseMs,blocks:doc.meta.normalizedBlocks??doc.lines.length,nodes:0,containers:0,maxDepth:0,...(extra||{})};
  (function walk(n,d){stats.nodes++;if(n.type==='list'||n.type==='blockquote'||n.type==='alert')stats.containers++;if(d>stats.maxDepth)stats.maxDepth=d;for(const x of n.children||[])walk(x,d+1);})(doc,0);
  doc.stats=stats;return doc;
}
export function cp162Parse(sourceBlocks,options){
  const t0=performance.now(),built=cp162BuildRecords(sourceBlocks),lines=built.records.map(r=>cp162Virtual(r));
  const children=Markdown.cp162ParseSequence(lines,{strict:!!(options&&options.strict),inContainer:false});
  const doc=cp162Node('document',lines,{children,meta:{strict:!!(options&&options.strict),normalizedLength:built.normalizedLength,normalizedBlocks:sourceBlocks.length}});
  return cp162CountStats(doc,performance.now()-t0,{parseMode:'full',localBlocks:sourceBlocks.length,stableNodes:0});
}
function cp162NodeCount(nodes){let n=0;for(const x of nodes||[])n+=1+cp162NodeCount(x.children);return n;}
/* 型別、屬性、文字都相同才會得到相同的指紋；每一項都帶長度，拼在一起不會混淆。 */
function cp162NodeFingerprint(node){
  let key=node.type;
  if(node.meta)for(const k of ['kind','marker','number','task','checked','level','alert','char','length','closed','lang','blockType']){const v=node.meta[k];if(v!=null)key+='|'+k+(typeof v)[0]+String(v).length+':'+v;}
  for(const line of node.lines)key+='|'+line.text.length+':'+line.text;
  return key;
}
function cp162CopyFreshNode(oldNode,newNode,children){
  const id=oldNode.id;for(const k of Object.keys(oldNode))if(k!=='id')delete oldNode[k];
  for(const [k,v] of Object.entries(newNode))if(k!=='id'&&k!=='children')oldNode[k]=v;
  oldNode.id=id;oldNode.children=children;return oldNode;
}
/* 舊、新兩串指紋的最長共同順序。頭尾相同的部分不必進表格；走訪規則與完整表格一步一步相同：
   一方已經走進共同的結尾時，剩下較長的那一方往前走。 */
export function cp162MatchFingerprints(ok,nk){
  const n=ok.length,m=nk.length,pairs=[];let head=0,tail=0;
  while(head<n&&head<m&&ok[head]===nk[head])head++;
  while(tail<n-head&&tail<m-head&&ok[n-1-tail]===nk[m-1-tail])tail++;
  const a=n-tail,b=m-tail,dp=Array.from({length:a-head+1},()=>new Uint16Array(b-head+1));
  for(let i=a-1;i>=head;i--){const row=dp[i-head],below=dp[i-head+1];for(let j=b-1;j>=head;j--)row[j-head]=ok[i]===nk[j]?below[j-head+1]+1:Math.max(below[j-head],row[j-head+1]);}
  for(let i=0,j=0;i<n&&j<m;){
    if(ok[i]===nk[j])pairs.push([i++,j++]);
    else if(i<a&&j<b?dp[i-head+1][j-head]>=dp[i-head][j-head+1]:n-i>=m-j)i++;else j++;
  }
  return pairs;
}
function cp162ReconcileNodeLists(oldNodes,newNodes,counters){
  oldNodes=oldNodes||[];newNodes=newNodes||[];
  if(!oldNodes.length)return newNodes.slice();if(!newNodes.length)return [];
  const ok=oldNodes.map(cp162NodeFingerprint),nk=newNodes.map(cp162NodeFingerprint),n=oldNodes.length,m=newNodes.length;
  const pairs=new Map(),usedOld=new Set();for(const [i,j] of cp162MatchFingerprints(ok,nk)){pairs.set(j,i);usedOld.add(i);}
  /* Markdown parseFrom writes a single compatible reparse result back into the
     old node.  For unmatched spans we mirror that behavior positionally when
     the node type is unchanged, then recursively preserve exact descendants. */
  const anchors=[[-1,-1],...[...pairs.entries()].map(([nj,oi])=>[oi,nj]).sort((a,b)=>a[0]-b[0]),[n,m]];
  for(let a=0;a+1<anchors.length;a++){
    const [oi0,nj0]=anchors[a],[oi1,nj1]=anchors[a+1];let oi=oi0+1;
    for(let nj=nj0+1;nj<nj1;nj++){
      while(oi<oi1&&(usedOld.has(oi)||oldNodes[oi].type!==newNodes[nj].type))oi++;
      if(oi<oi1){pairs.set(nj,oi);usedOld.add(oi);oi++;}
    }
  }
  const out=[];
  for(let nj=0;nj<m;nj++){
    const oi=pairs.get(nj);if(oi==null||oldNodes[oi].type!==newNodes[nj].type){out.push(newNodes[nj]);continue;}
    const exact=ok[oi]===nk[nj],old=oldNodes[oi],fresh=newNodes[nj];
    const children=cp162ReconcileNodeLists(old.children||[],fresh.children||[],counters);
    cp162CopyFreshNode(old,fresh,children);counters.reusedNodes++;if(exact)counters.reusedUnchanged++;else counters.reusedChangedShells++;out.push(old);
  }
  return out;
}
export function cp162AstShape(node){
  if(!node)return null;
  const meta={};for(const [k,v] of Object.entries(node.meta||{}))if(!['normalizedLength','normalizedBlocks'].includes(k))meta[k]=v;
  return {type:node.type,blockRange:node.blockRange?{...node.blockRange}:null,source:node.source?{normalizedStart:node.source.normalizedStart,normalizedEnd:node.source.normalizedEnd,segments:(node.source.segments||[]).map(x=>[x.blockIndex,x.localStart,x.localEnd])}:null,meta,children:(node.children||[]).map(cp162AstShape)};
}
function cp162AlignDirtyToAst(prevAst,prevBlocks,nextBlocks,dirty){
  const d={...dirty};
  if(!d.changed||!prevAst)return d;
  const children=prevAst.children||[];
  let again=true;
  while(again){
    again=false;
    for(const {lines} of children){
      if(!lines.length)continue;
      const a=lines[0].record.index,b=lines[lines.length-1].record.index;
      /* Any old top-level node touched by the candidate window must be
         reparsed as a whole.  Markdown loose lists/quotes can legally span a
         blank block, so blank-only expansion is not a safe container edge. */
      const touches=b>=d.oldStart&&a<d.oldSuffixStart;
      if(!touches)continue;
      if(a<d.oldStart){const k=d.oldStart-a;d.oldStart=a;d.newStart=Math.max(0,d.newStart-k);again=true;}
      if(b+1>d.oldSuffixStart){const k=b+1-d.oldSuffixStart;d.oldSuffixStart=b+1;d.newSuffixStart=Math.min(nextBlocks.length,d.newSuffixStart+k);again=true;}
    }
  }
  d.start=d.oldStart;d.oldEnd=d.oldSuffixStart-1;d.newEnd=d.newSuffixStart-1;
  d.oldBlocks=Math.max(0,d.oldEnd-d.oldStart+1);d.newBlocks=Math.max(0,d.newEnd-d.newStart+1);
  d.local=d.oldStart>0||d.oldEnd<prevBlocks.length-1||d.newEnd<nextBlocks.length-1;
  d.astAligned=d.oldStart!==dirty.oldStart||d.oldSuffixStart!==dirty.oldSuffixStart;
  return d;
}
function cp162LocalUpdate(prevAst,prevBlocks,nextBlocks,dirty,options){
  dirty=cp162AlignDirtyToAst(prevAst,prevBlocks,nextBlocks,dirty);
  const t0=performance.now(),oldChildren=prevAst.children||[],oldLines=prevAst.lines,total=nextBlocks.length;
  if(oldLines.length!==prevBlocks.length)throw new Error('local-lines-out-of-step');
  const first=n=>n.lines.length?n.lines[0].record.index:-1,last=n=>n.lines.length?n.lines[n.lines.length-1].record.index:-1;
  const prefix=oldChildren.filter(n=>last(n)<dirty.oldStart);
  const replaced=oldChildren.filter(n=>last(n)>=dirty.oldStart&&first(n)<=dirty.oldEnd);
  const suffix=oldChildren.filter(n=>first(n)>=dirty.oldSuffixStart);
  const covered=prefix.length+replaced.length+suffix.length;
  if(covered!==oldChildren.length)throw new Error('local-boundary-splits-node');
  for(let i=0;i<dirty.newStart;i++)if(prevBlocks[i]!==nextBlocks[i])throw new Error('local-prefix-not-stable');
  const delta=dirty.newSuffixStart-dirty.oldSuffixStart;
  for(let oi=dirty.oldSuffixStart,ni=dirty.newSuffixStart;oi<prevBlocks.length||ni<nextBlocks.length;oi++,ni++)if(prevBlocks[oi]!==nextBlocks[ni])throw new Error('local-suffix-not-stable');

  /* 只替改到的段落建立新紀錄；後面沒改的沿用原本的紀錄，改寫它的段落編號與起點就好，
     指著它的節點全部自動跟上。 */
  let norm=dirty.newStart?oldLines[dirty.newStart-1].record.normEnd+1:0;const localLines=[];
  for(let i=dirty.newStart;i<=dirty.newEnd;i++){const raw=String(nextBlocks[i]==null?'':nextBlocks[i]);localLines.push(cp162Virtual({index:i,raw,normStart:norm,normEnd:norm+raw.length}));norm+=raw.length+1;}
  const parsedChildren=Markdown.cp162ParseSequence(localLines,{strict:!!(options&&options.strict),inContainer:false});
  const reconcile={reusedNodes:0,reusedUnchanged:0,reusedChangedShells:0},replacedNodes=cp162NodeCount(replaced);
  /* 節點沿用舊編號，是為了讓畫面上同一個清單的元素繼續用。畫面上（和暫存裡）一個投影都沒有時沒有東西可沿用，
     整份換掉的文件也就不必拿來和舊的逐一配對。 */
  const localChildren=cp162Projection.length||cp162DetachedProjection.size?cp162ReconcileNodeLists(replaced,parsedChildren,reconcile):parsedChildren;
  const rest=oldLines.slice(dirty.oldSuffixStart);
  rest.forEach((line,k)=>{const record=line.record;record.index=dirty.newSuffixStart+k;record.normStart=norm;record.normEnd=norm+record.raw.length;norm=record.normEnd+1;});
  prevAst.children=[...prefix,...localChildren,...suffix];
  prevAst.lines=[...oldLines.slice(0,dirty.newStart),...localLines,...rest];
  prevAst.meta={...(prevAst.meta||{}),strict:!!(options&&options.strict),normalizedLength:total?prevAst.lines[total-1].record.normEnd:0,normalizedBlocks:total};
  const newNodes=cp162NodeCount(localChildren);cp162CountStats(prevAst,0,null);
  const counts={localBlocks:localLines.length,stableNodes:prevAst.stats.nodes-1-newNodes,replacedNodes,newNodes,blockDelta:delta,stableDirtyNodes:reconcile.reusedNodes,stableDirtyUnchanged:reconcile.reusedUnchanged,stableDirtyChangedShells:reconcile.reusedChangedShells};
  Object.assign(prevAst.stats,{parseMs:performance.now()-t0,parseMode:'local',...counts});
  return {ast:prevAst,mode:'local',dirty,...counts,fallback:null};
}
export function cp162UpdateAst(prevAst,prevBlocks,nextBlocks,dirty,options){
  if(!prevAst){const ast=cp162Parse(nextBlocks,options);return {ast,mode:'full-initial',dirty,stableNodes:0,localBlocks:nextBlocks.length,fallback:null};}
  try{return cp162LocalUpdate(prevAst,prevBlocks,nextBlocks,dirty,options);}catch(err){
    cp162FallbackCount++;const ast=cp162Parse(nextBlocks,options);ast.stats.parseMode='full-fallback';
    return {ast,mode:'full-fallback',dirty,stableNodes:0,localBlocks:nextBlocks.length,fallback:String(err&&err.message||err)};
  }
}
export function cp162Walk(node,fn,depth=0,parent=null){fn(node,depth,parent);(node.children||[]).forEach(x=>cp162Walk(x,fn,depth+1,node));}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCp162Applying(value) { cp162Applying = value; return value; }
export function setCp162Ast(value) { cp162Ast = value; return value; }
export function setCp162Frame(value) { cp162Frame = value; return value; }
export function setCp162LastBlocks(value) { cp162LastBlocks = value; return value; }
export function setCp162LastDirtyWindow(value) { cp162LastDirtyWindow = value; return value; }
export function setCp162LastStats(value) { cp162LastStats = value; return value; }
export function setCp162LastUpdate(value) { cp162LastUpdate = value; return value; }
export function setCp162NodeSeq(value) { cp162NodeSeq = value; return value; }
export function setCp162Projection(value) { cp162Projection = value; return value; }
export function setCp162Suspending(value) { cp162Suspending = value; return value; }
export function setCp191ExportContext(value) { cp191ExportContext = value; return value; }
