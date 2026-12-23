import {
  markdownCodeSpans,
  markdownDirectPlanTokens,
  markdownInlineSyntax,
} from '../markdown/inline-syntax.ts';
import { isMathBlockCloseLine, isMathClose } from '../markdown/math-render.ts';

/* CP98_LOSSLESS_CORE_BEGIN */
export const LL_CORE_VERSION = 'CP98';
export let LL_DOC_SEQUENCE = 0;

export function llClamp(value, min, max){
  const n = Number.isFinite(Number(value)) ? Number(value) : min;
  return Math.max(min, Math.min(max, n));
}
export function llHash(text){
  const s = String(text == null ? '' : text);
  let h = 0x811c9dc5;
  for (let i=0;i<s.length;i++){
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-8);
}
export function llEolProfile(raw){
  const s=String(raw==null?'':raw);
  let crlf=0,lf=0,cr=0;
  for(let i=0;i<s.length;i++){
    const c=s.charCodeAt(i);
    if(c===13){ if(s.charCodeAt(i+1)===10){crlf++;i++;} else cr++; }
    else if(c===10) lf++;
  }
  return llEolSummary(crlf,lf,cr);
}
export function llEolSummary(crlf,lf,cr){
  let preferred='\n';
  if(crlf && crlf>=lf && crlf>=cr) preferred='\r\n';
  else if(cr && cr>lf) preferred='\r';
  return {crlf,lf,cr,preferred,mixed:[crlf>0,lf>0,cr>0].filter(Boolean).length>1};
}
/** 換行一律變成 LF。沒有 CR 的文件（多數）直接用原字串，不必重建一份。 */
export function llToLf(text){
  const source=String(text==null?'':text);
  return source.indexOf('\r')<0?source:source.replace(/\r\n?/g,'\n');
}
// Detect a file signature only on open. Later edits may expose or insert a
// leading U+FEFF in the body of a document originally opened without a BOM.
export function llNormalizeRaw(raw,bomLength?){
  const source=String(raw==null?'':raw);
  const bom=bomLength!==0&&source.charCodeAt(0)===0xfeff?'\ufeff':'';
  const body=bom?source.slice(1):source;
  return {raw:source,bom,normalized:llToLf(body),get eol(){return llEolProfile(body);}};
}
export function llScanLines(raw,bomLength){
  const source=String(raw==null?'':raw);
  let pos=llClamp(bomLength||0,0,source.length), norm=0;
  const lines=[];
  while(pos<source.length){
    const start=pos;
    while(pos<source.length && source.charCodeAt(pos)!==10 && source.charCodeAt(pos)!==13) pos++;
    const contentEnd=pos;
    let eol='';
    if(pos<source.length){
      if(source.charCodeAt(pos)===13 && source.charCodeAt(pos+1)===10){eol='\r\n';pos+=2;}
      else {eol=source[pos];pos++;}
    }
    const text=source.slice(start,contentEnd);
    const normStart=norm, normContentEnd=normStart+text.length, normEnd=normContentEnd+(eol?1:0);
    lines.push({start,contentEnd,end:pos,text,eol,normStart,normContentEnd,normEnd});
    norm=normEnd;
  }
  return lines;
}
export function llShiftSpan(span,delta){return {start:span.start+delta,end:span.end+delta};}
export function llShiftInline(node,delta){
  return {type:node.type,source:llShiftSpan(node.source,delta),content:llShiftSpan(node.content,delta),
    markerOpen:node.markerOpen?llShiftSpan(node.markerOpen,delta):null,
    markerClose:node.markerClose?llShiftSpan(node.markerClose,delta):null,raw:node.raw};
}
/** 對外的節點：把相對位置換成全文位置，並補上行號。格式細節用到才算。 */
export function llShiftNode(node,start,line){
  let inline=null;
  return {id:node.id,type:node.type,source:{start,end:start+node.raw.length},content:llShiftSpan(node.content,start),
    display:llShiftSpan(node.content,start),raw:node.raw,lines:[line,line+node.lineCount],
    get hash(){return node.hash;},
    get inline(){return inline??=node.inline.map(x=>llShiftInline(x,start));}};
}
export function llFindUnescaped(text,needle,from){
  let at=Math.max(0,from||0);
  while((at=text.indexOf(needle,at))>=0){
    let slash=0;for(let i=at-1;i>=0&&text[i]==='\\';i--)slash++;
    if((slash&1)===0)return at;
    at+=needle.length;
  }
  return -1;
}
export function llPushTextInline(out,text,base,start,end){
  if(end<=start)return;
  out.push({type:'text',source:{start:base+start,end:base+end},content:{start:base+start,end:base+end},markerOpen:null,markerClose:null,raw:text.slice(start,end)});
}
export function llParseInline(text,baseOffset){
  const src=String(text==null?'':text), base=Number(baseOffset)||0, out=[];
  let i=0,textStart=0;
  const plan=markdownInlineSyntax(src);
  if(plan.fallback){llPushTextInline(out,src,base,0,src.length);return out;}
  const direct=new Map(markdownDirectPlanTokens(plan).map(t=>[t.start,t])),codes=new Map(markdownCodeSpans(src).map(c=>[c.start,c]));
  const emit=(type,start,end,contentStart,contentEnd,openEnd,closeStart)=>{
    llPushTextInline(out,src,base,textStart,start);
    out.push({type,source:{start:base+start,end:base+end},content:{start:base+contentStart,end:base+contentEnd},
      markerOpen:openEnd>start?{start:base+start,end:base+openEnd}:null,
      markerClose:end>closeStart?{start:base+closeStart,end:base+end}:null,raw:src.slice(start,end)});
    i=end;textStart=end;
  };
  while(i<src.length){
    if(src[i]==='\\'){i+=Math.min(2,src.length-i);continue;}
    if(src[i]==='\n'||src[i]==='\r'){i++;continue;}
    const target=direct.get(i);
    if(target){emit(target.kind,i,target.end,target.label.start,target.label.end,target.label.start,target.label.end);continue;}
    if(src[i]==='`'){
      const code: any=codes.get(i);
      if(code){emit('code',i,code.end,code.contentStart,code.contentEnd,code.bodyStart,code.bodyEnd);continue;}
    }
    let paired=false;
    for(const [mark,type] of [['**','strong'],['__','strong'],['~~','strike'],['==','mark']]){
      if(!src.startsWith(mark,i))continue;
      const endAt=llFindUnescaped(src,mark,i+mark.length);
      if(endAt>i+mark.length){emit(type,i,endAt+mark.length,i+mark.length,endAt,i+mark.length,endAt);paired=true;break;}
    }
    if(paired)continue;
    if((src[i]==='*'||src[i]==='_')&&src[i+1]!==src[i]){
      const endAt=llFindUnescaped(src,src[i],i+1);
      if(endAt>i+1){emit('em',i,endAt+1,i+1,endAt,i+1,endAt);continue;}
    }
    if(src[i]==='$'&&src[i+1]!=='$'){
      const endAt=llFindUnescaped(src,'$',i+1);
      if(endAt>i+1&&src.slice(i,endAt).indexOf('\n')<0){emit('math',i,endAt+1,i+1,endAt,i+1,endAt);continue;}
    }
    if(src[i]==='<'){
      const endAt=src.indexOf('>',i+1);
      if(endAt>=0&&src.slice(i,endAt+1).indexOf('\n')<0){emit('html',i,endAt+1,i,endAt+1,i,endAt+1);continue;}
    }
    i++;
  }
  llPushTextInline(out,src,base,textStart,src.length);
  return out;
}
export function llFenceOpen(text){
  const m=String(text||'').match(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/);
  return m?{char:m[1][0],len:m[1].length,marker:m[1],info:m[2]||''}:null;
}
export function llFenceClose(text,open){
  if(!open)return false;
  const re=open.char==='`'?/^ {0,3}(`{3,})\s*$/:/^ {0,3}(~{3,})\s*$/;
  const m=String(text||'').match(re);return !!(m&&m[1].length>=open.len);
}
export function llIsBlank(line){return !line||/^\s*$/.test(line.text);}
export function llIsTableDelimiter(text){
  const s=String(text||'').trim();if(!s||s.indexOf('|')<0)return false;
  const cells=s.replace(/^\|/,'').replace(/\|$/,'').split('|');
  return cells.length>=2&&cells.every(x=>/^\s*:?-{3,}:?\s*$/.test(x));
}
export function llIsList(text){return /^ {0,3}(?:[-+*]|\d+[.)])\s+/.test(String(text||''));}
export function llIsAtx(text){return /^ {0,3}#{1,6}(?:\s+|$)/.test(String(text||''));}
export function llIsSetext(text){return /^ {0,3}(?:=+|-+)\s*$/.test(String(text||''));}
export function llIsHr(text){return /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(String(text||''));}
export function llIsHtmlStart(text){return /^ {0,3}<\/?[A-Za-z][^>]*>/.test(String(text||''));}
export function llContentEndWithoutEol(raw,end){
  let out=end;if(out>0&&raw.charCodeAt(out-1)===10){out--;if(out>0&&raw.charCodeAt(out-1)===13)out--;}else if(out>0&&raw.charCodeAt(out-1)===13)out--;return out;
}
export function llNodeSpans(raw,lines,startLine,endLine,type){
  const first=lines[startLine], last=lines[endLine-1];
  const source={start:first.start,end:last.end};
  let content={start:source.start,end:llContentEndWithoutEol(raw,source.end)};
  if(type==='heading'){
    const m=first.text.match(/^ {0,3}#{1,6}\s+/);
    if(m){const close=first.text.match(/\s+#+\s*$/);content={start:first.start+m[0].length,end:first.contentEnd-(close?close[0].length:0)};}
    else content={start:first.start,end:first.contentEnd};
  }else if(type==='frontmatter'){
    content={start:first.end,end:endLine-startLine>1?lines[endLine-1].start:source.end};
  }else if(type==='fence'){
    content={start:first.end,end:endLine-startLine>1?lines[endLine-1].start:source.end};
  }else if(type==='math'){
    content={start:first.end,end:endLine-startLine>1?lines[endLine-1].start:source.end};
  }else if(type==='blockquote'){
    const m=first.text.match(/^ {0,3}>\s?/);if(m)content.start=first.start+m[0].length;
  }else if(type==='list'){
    const m=first.text.match(/^ {0,3}(?:[-+*]|\d+[.)])\s+/);if(m)content.start=first.start+m[0].length;
  }else if(type==='reference'){
    const m=first.text.match(/^ {0,3}\[[^\]]+\]:\s*/);if(m)content.start=first.start+m[0].length;
  }
  return {source,content,display:{...content}};
}
const LL_INLINE_TYPES=new Set(['paragraph','heading','reference','blockquote','list']);
/* 全文指紋由各節點的指紋接起來，所以改一段不必重算整份。只用來確認「還是同一份文字」，不是安全用途。 */
const LL_SUM_STEP=0x01000193;
export function llTextSum(text){
  let sum=0,pow=1;
  for(let i=0;i<text.length;i++){sum=(Math.imul(sum,LL_SUM_STEP)+text.charCodeAt(i))|0;pow=Math.imul(pow,LL_SUM_STEP);}
  return {sum,pow};
}
export function llTextHash(sum,length){return ('00000000'+(sum>>>0).toString(16)).slice(-8)+':'+length;}
/** 一段原文。位置都從這一段的開頭算起，所以前面的文字變長變短時，這個物件可以原封不動沿用。 */
export class LosslessNode{
  declare id: string;
  declare type: string;
  declare raw: string;
  declare content: { start: number; end: number };
  declare lineCount: number;
  declare crlf: number;
  declare lf: number;
  declare cr: number;
  /** 開頭的 $$ 或 --- 找遍後文都沒有收尾，所以當成一般文字。之後出現收尾時要回來重看。 */
  declare open: boolean;
  declare _hash: string;
  declare _sum: { sum: number; pow: number };
  constructor(type,raw,content,open){
    this.id='';this.type=type;this.raw=raw;this.content=content;this.open=open;
    this.lineCount=0;this.crlf=0;this.lf=0;this.cr=0;this._hash='';this._sum=null;
  }
  get hash(){return this._hash||=llHash(this.type+'\u0000'+this.raw);}
  get sum(){return this._sum??=llTextSum(this.raw);}
  get inline(){return LL_INLINE_TYPES.has(this.type)?llParseInline(this.raw.slice(this.content.start,this.content.end),this.content.start):[];}
}
/** 一行一行往後讀，用到哪裡才讀到哪裡：只改一段時不必掃完整份。 */
export class LosslessLines{
  declare raw: string;
  declare pos: number;
  declare rows: any[];
  declare nextLf: number;
  declare nextCr: number;
  constructor(raw,start){this.raw=raw;this.pos=start;this.rows=[];this.nextLf=this.nextCr=start-1;}
  has(k){
    const {raw,rows}=this;
    while(rows.length<=k){
      const start=this.pos;if(start>=raw.length)return false;
      if(this.nextLf<start){const at=raw.indexOf('\n',start);this.nextLf=at<0?Infinity:at;}
      if(this.nextCr<start){const at=raw.indexOf('\r',start);this.nextCr=at<0?Infinity:at;}
      const contentEnd=Math.min(this.nextLf,this.nextCr,raw.length);
      const eol=contentEnd===raw.length?'':this.nextLf<this.nextCr?'\n':this.nextLf===contentEnd+1?'\r\n':'\r';
      this.pos=contentEnd+eol.length;
      rows.push({start,contentEnd,end:this.pos,text:raw.slice(start,contentEnd),eol});
    }
    return true;
  }
}
export function llBuildNode(raw,lines,startLine,endLine,type,open?){
  const {source,content}=llNodeSpans(raw,lines,startLine,endLine,type);
  const node=new LosslessNode(type,raw.slice(source.start,source.end),llShiftSpan(content,-source.start),!!open);
  node.lineCount=endLine-startLine;
  for(let i=startLine;i<endLine;i++){const eol=lines[i].eol;if(eol==='\n')node.lf++;else if(eol==='\r\n')node.crlf++;else if(eol)node.cr++;}
  return node;
}
/* 從 start（一定是行首）往後切成節點；stop(位置) 為真時停下，後面沿用舊的。
   一個節點只由它自己和後面的文字決定，和前面無關，所以從任何節點開頭接著做，結果都和整份重做相同。 */
export function llParseBlockNodes(raw,start,atDocumentStart,stop?){
  const source=new LosslessLines(raw,start),lines=source.rows,nodes=[];
  const has=k=>k<lines.length||source.has(k);
  let i=0,noDollarCloserFrom=Infinity;
  while(has(i)){
    if(i&&stop&&stop(lines[i].start))return {lines,nodes,stopped:true};
    const line=lines[i],t=line.text,first=i;let open=false;
    const take=(end,type)=>{nodes.push(llBuildNode(raw,lines,first,end,type,open));i=end;};
    if(i===0&&atDocumentStart&&t.trim()==='---'){
      let j=i+1;while(has(j)&&!llIsFrontMatterClose(lines[j].text))j++;
      if(has(j)){take(j+1,'frontmatter');continue;}
      open=true;
    }
    const fence=llFenceOpen(t);
    if(fence){let j=i+1;while(has(j)&&!llFenceClose(lines[j].text,fence))j++;if(has(j))j++;take(j,'fence');continue;}
    /* CP119:表格版面註解必須和緊接的 Markdown 表格共用一個 lossless node；
       否則 editor block 與 exact-raw node 數量不同，最小差異同步會把設定拆散。 */
    if(/^\s*<!--\s*(?:ekdeta|typora)-html-table\s*:/i.test(t) && t.indexOf('-->')>=0 &&
       has(i+2) && lines[i+1].text.indexOf('|')>=0 && llIsTableDelimiter(lines[i+2].text)){
      let j=i+3;while(has(j)&&lines[j].text.indexOf('|')>=0&&!llIsBlank(lines[j]))j++;
      take(j,'table');continue;
    }
    if(/^\s*<!--/.test(t)){
      let j=i+1;if(t.indexOf('-->')<0){while(has(j)&&lines[j].text.indexOf('-->')<0)j++;if(has(j))j++;}
      take(j,'html-comment');continue;
    }
    if(/^\s*\$\$/.test(t)){
      let j=i+1;
      const rest=t.replace(/^\s*\$\$/,'');
      let closed=isMathClose(rest);
      if(!closed&&i<noDollarCloserFrom){
        // 收尾那一行一定含 $$；後面都沒有就不必逐行找
        if(raw.indexOf('$$',line.end)>=0){while(has(j)&&!isMathBlockCloseLine(lines[j].text))j++;closed=has(j);}
        if(closed)j++;else noDollarCloserFrom=i+1;
      }
      if(closed){take(j,'math');continue;}
      // Incomplete loaded input stays literal; later paragraphs retain their own nodes.
      open=true;
    }
    if(/^\s*\\\[\s*$/.test(t)){
      let j=i+1;while(has(j)&&!/^\s*\\\]\s*$/.test(lines[j].text))j++;if(has(j))j++;
      take(j,'math');continue;
    }
    if(t.indexOf('|')>=0&&has(i+1)&&llIsTableDelimiter(lines[i+1].text)){
      let j=i+2;while(has(j)&&lines[j].text.indexOf('|')>=0&&!llIsBlank(lines[j]))j++;
      take(j,'table');continue;
    }
    if(has(i+1)&&!llIsBlank(line)&&llIsSetext(lines[i+1].text)&&!llIsHr(lines[i+1].text)){
      take(i+2,'heading');continue;
    }
    let type='paragraph';
    if(llIsBlank(line))type='blank';
    else if(llIsAtx(t))type='heading';
    else if(llIsHr(t))type='hr';
    else if(/^ {0,3}>/.test(t))type='blockquote';
    else if(llIsList(t))type='list';
    else if(/^ {0,3}\[[^\]]+\]:/.test(t))type='reference';
    else if(llIsHtmlStart(t))type='html';
    take(i+1,type);
  }
  return {lines,nodes,stopped:false};
}
export function llIsFrontMatterClose(text){return /^(?:---|\.\.\.)\s*$/.test(String(text||'').trim());}
/** 新節點沿用舊節點的編號：先對兩端相同的，再對內容相同的，最後對種類相同的。內容相同就直接沿用舊物件。 */
export function llAssignNodeIds(nextNodes,oldNodes,prefix,counterRef){
  const fresh=nextNodes.slice(), old=Array.isArray(oldNodes)?oldNodes:[];
  if(!old.length){for(const node of fresh)node.id=prefix+':n'+(++counterRef.value);return fresh;}
  const usedOld=new Set(),usedNew=new Set();
  const same=(a,b)=>a&&b&&a.type===b.type&&a.raw===b.raw&&a.open===b.open;
  const assign=(ni,oi)=>{if(same(fresh[ni],old[oi]))fresh[ni]=old[oi];else fresh[ni].id=old[oi].id;usedNew.add(ni);usedOld.add(oi);};
  let p=0;while(p<fresh.length&&p<old.length&&same(fresh[p],old[p])){assign(p,p);p++;}
  let ni=fresh.length-1,oi=old.length-1;
  while(ni>=p&&oi>=p&&same(fresh[ni],old[oi])){assign(ni,oi);ni--;oi--;}
  const buckets=new Map();
  for(let j=p;j<=oi;j++){const a=buckets.get(old[j].raw);if(a)a.push(j);else buckets.set(old[j].raw,[j]);}
  let last=-1;
  for(let j=p;j<=ni;j++){
    // 用過的就拿掉，同樣內容重複很多次時才不會越找越慢
    const a=buckets.get(fresh[j].raw);if(!a)continue;
    let q=a.findIndex(x=>x>last&&same(fresh[j],old[x]));if(q<0)q=a.findIndex(x=>same(fresh[j],old[x]));if(q<0)continue;
    last=a[q];a.splice(q,1);assign(j,last);
  }
  const oldRemain=[];for(let j=0;j<old.length;j++)if(!usedOld.has(j))oldRemain.push(j);
  let cursor=0;
  for(let j=0;j<fresh.length&&cursor<oldRemain.length;j++)if(!usedNew.has(j)){
    let hit=-1;for(let q=cursor;q<oldRemain.length;q++)if(old[oldRemain[q]].type===fresh[j].type){hit=q;break;}
    if(hit>=0){assign(j,oldRemain[hit]);cursor=hit+1;}
  }
  for(const node of fresh)if(!node.id)node.id=prefix+':n'+(++counterRef.value);
  return fresh;
}
/* 兩段文字開頭（或結尾）有多少字相同。先整塊比，只在不同的那一塊裡逐字找。 */
const LL_COMPARE_CHUNK=4096;
export function llSameStart(a,b,a0,a1,b0,b1){
  const max=Math.min(a1-a0,b1-b0);let n=0;
  while(n+LL_COMPARE_CHUNK<=max&&a.slice(a0+n,a0+n+LL_COMPARE_CHUNK)===b.slice(b0+n,b0+n+LL_COMPARE_CHUNK))n+=LL_COMPARE_CHUNK;
  while(n<max&&a.charCodeAt(a0+n)===b.charCodeAt(b0+n))n++;
  return n;
}
export function llSameEnd(a,b,a0,a1,b0,b1){
  const max=Math.min(a1-a0,b1-b0);let n=0;
  while(n+LL_COMPARE_CHUNK<=max&&a.slice(a1-n-LL_COMPARE_CHUNK,a1-n)===b.slice(b1-n-LL_COMPARE_CHUNK,b1-n))n+=LL_COMPARE_CHUNK;
  while(n<max&&a.charCodeAt(a1-n-1)===b.charCodeAt(b1-n-1))n++;
  return n;
}
export function llMinimalDiff(before,after){
  const a=String(before==null?'':before),b=String(after==null?'':after);if(a===b)return null;
  const start=llSameStart(a,b,0,a.length,0,b.length),tail=llSameEnd(a,b,start,a.length,start,b.length);
  return {start,end:a.length-tail,insert:b.slice(start,b.length-tail)};
}
/* Source mode can contain two distant edits before the 90 ms compatibility sync.
   A single prefix/suffix diff would then replace the untouched middle and normalize
   every mixed line ending inside it.  This bounded recursive diff uses whole,
   unique unchanged lines as anchors.  It deliberately falls back to one safe hunk
   when no trustworthy anchor exists; unchanged anchored ranges keep their exact raw
   bytes (within the JS UTF-16 string model). */
export function llDiffLineRecords(text,start,end){
  const s=String(text==null?'':text),out=[];let p=start;
  if(p>0&&s[p-1]!=='\n'){const n=s.indexOf('\n',p);if(n<0||n+1>=end)return out;p=n+1;}
  while(p<end){
    const n=s.indexOf('\n',p);if(n<0||n+1>end)break;
    const e=n+1,raw=s.slice(p,e);if(raw.length>=8&&/\S/.test(raw))out.push({start:p,end:e,raw});p=e;
  }
  return out;
}
export function llFindDiffAnchor(a,a0,a1,b,b0,b1){
  const aa=llDiffLineRecords(a,a0,a1),bb=llDiffLineRecords(b,b0,b1);if(!aa.length||!bb.length)return null;
  const am=new Map(),bm=new Map();
  for(const r of aa){const x=am.get(r.raw);if(x)x.count++;else am.set(r.raw,{count:1,rec:r});}
  for(const r of bb){const x=bm.get(r.raw);if(x)x.count++;else bm.set(r.raw,{count:1,rec:r});}
  let best=null,bestScore=-Infinity;
  for(const [raw,x] of am){const y=bm.get(raw);if(x.count!==1||!y||y.count!==1)continue;
    const ar=(x.rec.start-a0)/Math.max(1,a1-a0),br=(y.rec.start-b0)/Math.max(1,b1-b0);
    const score=raw.length-Math.abs(ar-br)*8;
    if(score>bestScore){bestScore=score;best={aStart:x.rec.start,aEnd:x.rec.end,bStart:y.rec.start,bEnd:y.rec.end};}
  }
  return best;
}
/* 差異範圍很大時（例如全部取代），同樣的行會在一層層的範圍裡反覆比對。先把每一行編號，
   之後只比數字；挑選規則和 llFindDiffAnchor 逐條相同，結果不變。 */
const LL_NUMBERED_DIFF=20000;
export function llNumberLines(a,b){
  const ids=new Map();
  const read=text=>{
    const start=[],end=[],id=[];
    for(let p=0;p<text.length;){
      const n=text.indexOf('\n',p);if(n<0)break;
      const e=n+1,raw=text.slice(p,e);
      if(raw.length>=8&&/\S/.test(raw)){let k=ids.get(raw);if(k===undefined)ids.set(raw,k=ids.size);start.push(p);end.push(e);id.push(k);}
      p=e;
    }
    return {start,end,id};
  };
  const A=read(a),B=read(b),countA=new Int32Array(ids.size),countB=new Int32Array(ids.size),placeB=new Int32Array(ids.size);
  const from=(list,n)=>{let lo=0,hi=list.length;while(lo<hi){const mid=(lo+hi)>>1;if(list[mid]<n)lo=mid+1;else hi=mid;}return lo;};
  return (a0,a1,b0,b1)=>{
    const i0=from(A.start,a0),i1=from(A.end,a1+1),j0=from(B.start,b0),j1=from(B.end,b1+1);if(i0>=i1||j0>=j1)return null;
    for(let i=i0;i<i1;i++)countA[A.id[i]]++;
    for(let j=j0;j<j1;j++){countB[B.id[j]]++;placeB[B.id[j]]=j;}
    let best=null,bestScore=-Infinity;
    for(let i=i0;i<i1;i++){const k=A.id[i];if(countA[k]!==1||countB[k]!==1)continue;
      const j=placeB[k],ar=(A.start[i]-a0)/Math.max(1,a1-a0),br=(B.start[j]-b0)/Math.max(1,b1-b0);
      const score=A.end[i]-A.start[i]-Math.abs(ar-br)*8;
      if(score>bestScore){bestScore=score;best={aStart:A.start[i],aEnd:A.end[i],bStart:B.start[j],bEnd:B.end[j]};}
    }
    for(let i=i0;i<i1;i++)countA[A.id[i]]=0;
    for(let j=j0;j<j1;j++)countB[B.id[j]]=0;
    return best;
  };
}
export function llDiffHunks(before,after){
  const a=String(before==null?'':before),b=String(after==null?'':after);if(a===b)return[];
  const out=[];let numbered=null;
  const findAnchor=(a0,a1,b0,b1)=>{
    if(!numbered&&Math.min(a1-a0,b1-b0)<LL_NUMBERED_DIFF)return llFindDiffAnchor(a,a0,a1,b,b0,b1);
    numbered??=llNumberLines(a,b);return numbered(a0,a1,b0,b1);
  };
  const walk=(a0,a1,b0,b1,depth)=>{
    const head=llSameStart(a,b,a0,a1,b0,b1);a0+=head;b0+=head;
    const tail=llSameEnd(a,b,a0,a1,b0,b1);a1-=tail;b1-=tail;
    if(a0===a1&&b0===b1)return;
    if(depth<64){const anchor=findAnchor(a0,a1,b0,b1);if(anchor){walk(a0,anchor.aStart,b0,anchor.bStart,depth+1);walk(anchor.aEnd,a1,anchor.bEnd,b1,depth+1);return;}}
    out.push({start:a0,end:a1,insert:b.slice(b0,b1)});
  };
  walk(0,a.length,0,b.length,0);out.sort((x,y)=>x.start-y.start);
  const merged=[];for(const h of out){const last=merged[merged.length-1];if(last&&h.start<=last.end){const gap=a.slice(last.end,h.start);last.end=Math.max(last.end,h.end);last.insert+=gap+h.insert;}else merged.push({...h});}
  return merged;
}
/** 遞增的位置表裡，n 落在哪一格（剛好在接縫時算後一格）。 */
export function llSpanAt(table,n){
  let lo=0,hi=table.length-2;while(lo<hi){const mid=(lo+hi+1)>>1;if(table[mid]<=n)lo=mid;else hi=mid-1;}return lo;
}
export function llSelectionRequired(){
  const error: any=new RangeError('mixed line ending deletion needs an explicit selection');
  error.code='LL_SELECTION_REQUIRED';
  throw error;
}
/* 節點只記相對位置，全文位置要用時才加總一次。改一段文字只重新解析碰到的節點，其餘整個沿用；
   結果和把整份原文重新解析完全相同（tests/unit/lossless.test.mjs 用隨機編輯驗證）。 */
export class LosslessMarkdownDocument{
  declare _counter: { value: number };
  declare _nodes: LosslessNode[];
  declare _at: { raw: number[]; norm: number[] | null };
  declare _view: any[];
  declare _lines: any[];
  declare _hash: string;
  declare bom: string;
  declare bomLength: number;
  declare eol: any;
  declare id: string;
  declare lastChange: any;
  declare normalized: string;
  declare raw: string;
  declare revision: number;
  declare stats: any;
  declare version: string;
  constructor(raw,previous?){
    this.version=LL_CORE_VERSION;
    // Replaying history is a new revision of the same handle, not a cold file
    // open. A leading body FEFF must not suddenly become a file signature.
    this.id=previous?previous.id:'lld'+(++LL_DOC_SEQUENCE);
    this._counter={value:previous?previous._counter.value:0};
    this.revision=previous?previous.revision+1:0;
    const meta=llNormalizeRaw(raw,previous?previous.bomLength:undefined);
    this.raw=meta.raw;this.bom=meta.bom;this.bomLength=meta.bom?1:0;this.normalized=meta.normalized;this.eol=meta.eol;
    this._nodes=llAssignNodeIds(llParseBlockNodes(this.raw,this.bomLength,true).nodes,[],this.id,this._counter);
    this._changed();this._record('full',this._nodes.length,null);
  }
  /** 同一份文件的下一版草稿：原本那一份不受影響，確認無誤後才換上。 */
  fork(){
    const next=Object.assign(Object.create(LosslessMarkdownDocument.prototype),this);
    next._counter={...this._counter};return next;
  }
  _changed(){this._at=null;this._view=null;this._lines=null;this._hash='';}
  _record(mode,reparsedNodes,changed){
    this.stats={mode,reparsedNodes,totalNodes:this._nodes.length,revision:this.revision,changed};
    if(mode!=='noop')this.lastChange={...this.stats};
  }
  /** 每個節點開頭的位置，最後多一格是結尾。沒有 CRLF 時不需要 norm。 */
  _positions(){
    if(this._at)return this._at;
    const nodes=this._nodes,count=nodes.length,raw=new Array(count+1),norm=this.eol.crlf?new Array(count+1):null;
    let at=this.bomLength,seen=0;
    for(let i=0;i<count;i++){raw[i]=at;at+=nodes[i].raw.length;if(norm){norm[i]=seen;seen+=nodes[i].raw.length-nodes[i].crlf;}}
    raw[count]=at;if(norm)norm[count]=seen;
    return this._at={raw,norm};
  }
  get nodeCount(){return this._nodes.length;}
  /** 第 i 個節點的編號與範圍 */
  nodeAt(i){const at=this._positions().raw;return {id:this._nodes[i].id,start:at[i],end:at[i+1]};}
  get nodes(){
    if(this._view)return this._view;
    const at=this._positions().raw;let line=0;
    return this._view=this._nodes.map((node,i)=>{const v=llShiftNode(node,at[i],line);line+=node.lineCount;return v;});
  }
  get lines(){return this._lines??=llScanLines(this.raw,this.bomLength);}
  textHash(){
    if(this._hash)return this._hash;
    let sum=this.bomLength?0xfeff:0;
    for(const node of this._nodes){const part=node.sum;sum=(Math.imul(sum,part.pow)+part.sum)|0;}
    return this._hash=llTextHash(sum,this.raw.length);
  }
  requireRevision(token){
    if(!token||token.id!==this.id||token.version!==this.revision)
      throw new RangeError('stale document or revision');
  }
  checkNormalizedBatch(token,changes){
    this.requireRevision(token);
    if(!Array.isArray(changes)||!changes.length)throw new RangeError('empty batch');
    const body=this.normalized;
    const boundary=n=>Number.isSafeInteger(n)&&n>=0&&n<=body.length&&
      !(n>0&&/[\ud800-\udbff]/.test(body[n-1])&&/[\udc00-\udfff]/.test(body[n]));
    let last=0;
    for(const {start,end,insert} of changes){
      if(!boundary(start)||!boundary(end)||start<last||end<start||
          typeof insert!=='string'||(start===end&&!insert)||/[\ud800-\udfff]/u.test(insert))
        throw new RangeError('invalid normalized batch');
      last=end;
    }
  }
  applyNormalizedBatch(token,changes){
    this.checkNormalizedBatch(token,changes);
    return this.replaceNormalizedChanges(changes);
  }
  rawOffsetFromNormalized(offset){
    const n=llClamp(offset,0,this.normalized.length);
    if(!this.eol.crlf)return this.bomLength+n;   // 沒有 CRLF 時兩種座標只差檔頭標記
    if(n===this.normalized.length)return this.raw.length;
    const {raw,norm}=this._positions();
    const i=llSpanAt(norm,n),node=this._nodes[i],want=n-norm[i];
    if(!node.crlf)return raw[i]+want;
    let at=0;for(let seen=0;seen<want;seen++)at+=node.raw.charCodeAt(at)===13&&node.raw.charCodeAt(at+1)===10?2:1;
    return raw[i]+at;
  }
  normalizedOffsetFromRaw(offset){
    const r=llClamp(offset,this.bomLength,this.raw.length);
    if(!this.eol.crlf)return r-this.bomLength;
    if(r===this.raw.length)return this.normalized.length;
    const {raw,norm}=this._positions();
    const i=llSpanAt(raw,r),node=this._nodes[i],want=r-raw[i];
    if(!node.crlf)return norm[i]+want;
    let pairs=0;for(let at=node.raw.indexOf('\r\n');at>=0&&at+1<want;at=node.raw.indexOf('\r\n',at+2))pairs++;
    return norm[i]+want-pairs;
  }
  _nodeIndexAtRaw(offset,includeEnd){
    const at=this._positions().raw,n=llClamp(offset,this.bomLength,this.raw.length);let lo=0,hi=this._nodes.length-1;
    while(lo<=hi){const mid=(lo+hi)>>1;if(n<at[mid])hi=mid-1;else if(n>at[mid+1]||(!includeEnd&&n===at[mid+1]))lo=mid+1;else return mid;}return -1;
  }
  /** 把 [from,to) 換成 insert，回傳重新解析了幾個節點。 */
  _edit(from,to,insert){
    const old=this._nodes,at=this._positions().raw,before=this.raw,delta=insert.length-(to-from);
    /* 節點的種類最多往下看兩行，CR 和 LF 又可能在接縫合成一個換行：往前退三行，再前面的一定不受影響。 */
    let first=this._nodeIndexAtRaw(from,true);if(first<0)first=0;
    for(let lines=0;first>0&&lines<3;)lines+=old[--first].lineCount;
    const raw=before.slice(0,from)+insert+before.slice(to);
    let last=first;
    // 走到改動之後的舊節點開頭，後面的文字完全相同，節點也就相同
    const stop=pos=>{const was=pos-delta;if(was<=to)return false;while(last<old.length&&at[last]<was)last++;return last<old.length&&at[last]===was;};
    let part=llParseBlockNodes(raw,at[first],first===0,stop);
    /* 例外：改動帶進新的收尾行，前面找不到收尾的開頭現在可能成立。 */
    if(first>0&&part.lines.some(l=>l.end>=from&&l.start<=to+delta&&(isMathBlockCloseLine(l.text)||llIsFrontMatterClose(l.text)))){
      const waiting=old.findIndex(node=>node.open);
      if(waiting>=0&&waiting<first){first=last=waiting;part=llParseBlockNodes(raw,at[first],first===0,stop);}
    }
    if(!part.stopped)last=old.length;
    const removed=old.slice(first,last),fresh=llAssignNodeIds(part.nodes,removed,this.id,this._counter);
    let {crlf,lf,cr}=this.eol;
    for(const node of removed){crlf-=node.crlf;lf-=node.lf;cr-=node.cr;}
    for(const node of fresh){crlf+=node.crlf;lf+=node.lf;cr+=node.cr;}
    if(crlf||cr||this.eol.crlf||this.eol.cr){
      const a=at[first],b=at[last];
      this.normalized=this.normalized.slice(0,this.normalizedOffsetFromRaw(a))+llToLf(raw.slice(a,b+delta))+this.normalized.slice(this.normalizedOffsetFromRaw(b));
    }else this.normalized=this.bomLength?raw.slice(this.bomLength):raw;
    this.raw=raw;this.eol=llEolSummary(crlf,lf,cr);this._nodes=old.slice(0,first).concat(fresh,old.slice(last));this._changed();
    return part.nodes.length;
  }
  /** 一次換掉幾段；位置都以改之前的原文為準，由前往後排好。 */
  _editAll(changes){
    // 段數很多時（全部取代）各改一次反而慢，合成一段來改
    if(changes.length<=8){let count=0;for(let i=changes.length-1;i>=0;i--)count+=this._edit(changes[i].rawStart,changes[i].rawEnd,changes[i].insert);return count;}
    const parts=[];let at=changes[0].rawStart;
    for(const x of changes){parts.push(this.raw.slice(at,x.rawStart),x.insert);at=x.rawEnd;}
    return this._edit(changes[0].rawStart,at,parts.join(''));
  }
  /** 重做一筆交易。內容和紀錄對不上就丟出錯誤，這一份不能再用。 */
  replaySteps(steps){
    for(const s of steps)if(s.rawStart<this.bomLength||s.rawEnd>this.raw.length||this.raw.slice(s.rawStart,s.rawEnd)!==s.removed)throw new Error('stale transaction');
    if(steps.length)this._editAll(steps);
  }
  /** 重播歷史算一個新版本，不論裡面有幾筆交易。 */
  commitReplay(){this.revision++;this._record('full',this._nodes.length,null);return this;}
  replaceRawRange(from,to,insertRaw){
    const start=llClamp(from,this.bomLength,this.raw.length),end=llClamp(to,start,this.raw.length),insert=String(insertRaw==null?'':insertRaw);
    if(start===end&&!insert)return this;
    const count=this._edit(start,end,insert);this.revision++;this._record('incremental',count,{rawStart:start,rawEnd:end,insertedRaw:insert.length});
    return this;
  }
  replaceNormalizedRange(from,to,insertText){
    const start=llClamp(from,0,this.normalized.length),end=llClamp(to,start,this.normalized.length),ins=llToLf(insertText);
    return this.replaceRawRange(this.rawOffsetFromNormalized(start),this.rawOffsetFromNormalized(end),ins.replace(/\n/g,this.eol.preferred||'\n'));
  }
  replaceNormalizedChanges(changes){
    const list=(Array.isArray(changes)?changes:[]).map(x=>({start:llClamp(x.start,0,this.normalized.length),end:llClamp(x.end,0,this.normalized.length),insert:llToLf(x.insert)})).sort((a,b)=>a.start-b.start);
    if(!list.length)return this;
    for(let i=0;i<list.length;i++){if(list[i].end<list[i].start||(i&&list[i].start<list[i-1].end))throw new Error('overlapping normalized changes');}
    if(list.length===1)return this.replaceNormalizedRange(list[0].start,list[0].end,list[0].insert);
    const rawChanges=list.map(x=>({rawStart:this.rawOffsetFromNormalized(x.start),rawEnd:this.rawOffsetFromNormalized(x.end),insert:x.insert.replace(/\n/g,this.eol.preferred||'\n'),normalizedStart:x.start,normalizedEnd:x.end}));
    const count=this._editAll(rawChanges);this.revision++;
    this._record('incremental',count,{ranges:rawChanges.map(x=>({rawStart:x.rawStart,rawEnd:x.rawEnd,insertedRaw:x.insert.length,normalizedStart:x.normalizedStart,normalizedEnd:x.normalizedEnd}))});
    return this;
  }
  _ambiguousDeletion({start,end,insert}){
    if(!this.eol.mixed||insert||start===end||/[^\n]/.test(this.normalized.slice(start,end)))return false;
    // Moving a k-newline deletion by one position exchanges the EOLs at i
    // and i+k. Refuse a whole-view sync if this would change actual bytes.
    let lo=start,hi=end;
    while(this.normalized[lo-1]==='\n')lo--;
    while(this.normalized[hi]==='\n')hi++;
    const eol=i=>this.raw.slice(this.rawOffsetFromNormalized(i),this.rawOffsetFromNormalized(i+1));
    for(let i=lo;i+end-start<hi;i++)if(eol(i)!==eol(i+end-start))return true;
    return false;
  }
  syncNormalized(nextText){
    const changes=llDiffHunks(this.normalized,llToLf(nextText));
    if(!changes.length){this._record('noop',0,null);return this;}
    if(changes.some(change=>this._ambiguousDeletion(change)))llSelectionRequired();
    // A missing beforeinput must not turn one projected LF back into two on
    // a second flush. Refuse before mutation if a diff would join CR and LF.
    if(this.eol.cr&&this.eol.lf&&changes.some(({start,end,insert})=>
        !insert&&this.raw[this.rawOffsetFromNormalized(start)-1]==='\r'&&
        this.raw[this.rawOffsetFromNormalized(end)]==='\n'))llSelectionRequired();
    return this.replaceNormalizedChanges(changes);
  }
  serialize(){return this.raw;}
  getNormalizedText(){return this.normalized;}
  normalizedSpan(node,field){const span=node&&node[field||'source'];return span?{start:this.normalizedOffsetFromRaw(span.start),end:this.normalizedOffsetFromRaw(span.end)}:null;}
  nodeMap(){return this.nodes.map(n=>({id:n.id,type:n.type,lines:[...n.lines],hash:n.hash,source:{...n.source},content:{...n.content},display:{...n.display},normalizedSource:this.normalizedSpan(n,'source'),normalizedContent:this.normalizedSpan(n,'content'),normalizedDisplay:this.normalizedSpan(n,'display'),inline:(n.inline||[]).map(x=>({type:x.type,source:{...x.source},content:{...x.content},normalizedSource:{start:this.normalizedOffsetFromRaw(x.source.start),end:this.normalizedOffsetFromRaw(x.source.end)},normalizedContent:{start:this.normalizedOffsetFromRaw(x.content.start),end:this.normalizedOffsetFromRaw(x.content.end)}}))}));}
  nodeAtNormalized(offset){const idx=this._nodeIndexAtRaw(this.rawOffsetFromNormalized(offset),true);return idx>=0?this.nodes[idx]:null;}
  summary(){const types={};for(const n of this.nodes)types[n.type]=(types[n.type]||0)+1;return {version:this.version,id:this.id,revision:this.revision,rawLength:this.raw.length,normalizedLength:this.normalized.length,bom:!!this.bom,preferredEol:this.eol.preferred,mixedEol:this.eol.mixed,eolCounts:{crlf:this.eol.crlf,lf:this.eol.lf,cr:this.eol.cr},lines:this.lines.length,nodes:this.nodes.length,types,stats:{...this.stats},lastChange:this.lastChange?{...this.lastChange}:null};}
  validate(){
    const errors=[],seen=new Set();let cursor=this.bomLength;
    for(let i=0;i<this.nodes.length;i++){
      const n=this.nodes[i];if(!n.id||seen.has(n.id))errors.push('duplicate-or-empty-id:'+i);seen.add(n.id);
      if(n.source.start!==cursor)errors.push('gap:'+i+':'+cursor+'!='+n.source.start);
      if(n.source.end<n.source.start||n.source.end>this.raw.length)errors.push('bad-source:'+i);
      if(this.raw.slice(n.source.start,n.source.end)!==n.raw)errors.push('raw-mismatch:'+i);
      if(n.content.start<n.source.start||n.content.end>n.source.end||n.content.end<n.content.start)errors.push('bad-content:'+i);
      for(const x of n.inline||[])if(x.source.start<n.content.start||x.source.end>n.content.end||x.source.end<x.source.start)errors.push('bad-inline:'+i);
      cursor=n.source.end;
    }
    if(cursor!==this.raw.length)errors.push('tail:'+cursor+'!='+this.raw.length);
    if(this.normalized!==llNormalizeRaw(this.raw,this.bomLength).normalized)errors.push('normalized-mismatch');
    return {ok:errors.length===0,errors,summary:this.summary()};
  }
}
