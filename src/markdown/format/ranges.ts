import {
  EMPH_RE_DOUBLE,
  EMPH_RE_SINGLE,
  EMPH_RE_TRIPLE,
  markdownCodeSpans,
  markdownDirectTokens,
} from '../inline-syntax.ts';

/* CP136 — 結構感知行內格式核心（純函式，可由 Node 抽取測試） */
export function clamp(n, a, b){ n = Number.isFinite(+n) ? +n : a; return Math.max(a, Math.min(b, n)); }

export function wordRangeAt(text, off, mark?, endMark?){
  const W = /[A-Za-z0-9_]/;
  if (off < 0 || off > text.length) return null;
  const L = off > 0 ? text[off - 1] : '', R = off < text.length ? text[off] : '';
  if (!W.test(L) && !W.test(R)) return null;
  let s = off, e = off;
  while (s > 0 && W.test(text[s - 1])) s--;
  while (e < text.length && W.test(text[e])) e++;
  if (mark && text.slice(Math.max(0, s - mark.length), s) === mark) return null;
  if (endMark && text.slice(e, e + endMark.length) === endMark) return null;
  return { s, e };
}

export const HTML_INLINE_TAGS = new Set([
  'u','ins','kbd','mark','sub','sup','b','i','em','strong','del','s','small','big','span','font','center','abbr','code','samp','var','ruby','rt','rp','a'
]);
export const HTML_VOID_TAGS = new Set(['br','wbr','img']);
export const HTML_STYLE_MAP = Object.freeze({
  strong:['bold'], b:['bold'], em:['italic'], i:['italic'], u:['underline'], ins:['underline'],
  del:['strike'], s:['strike'], mark:['mark'], code:['code'], a:['link']
});

export function rangeIntersects(a, b, c, d){ return a < d && c < b; }

export function inlineFormatRanges(raw){
  raw = String(raw == null ? '' : raw);
  const n = raw.length, masked = new Uint8Array(n), syntax = new Uint8Array(n), protectedMask = new Uint8Array(n);
  const out = [];
  const mark = (a,b,arr=masked) => { a=clamp(a,0,n); b=clamp(b,a,n); for(let i=a;i<b;i++) arr[i]=1; };
  const available = (a,b) => { for(let i=a;i<b;i++) if(masked[i]) return false; return true; };
  const push = r => { out.push(r); mark(r.openStart, r.openEnd, syntax); mark(r.closeStart, r.closeEnd, syntax); };

  /* Read canonical source before code/math/HTML scans. A URL or title may
     contain those characters literally; only a link's label is prose. */
  const direct=typeof markdownDirectTokens==='function'?markdownDirectTokens(raw):null;
  if(direct){
    let imageEnd=-1;
    for(const token of direct){
      const a=token.start,b=token.end,label=token.label,image=token.kind==='image';
      if(a<imageEnd)continue;
      if(!label||a<0||b>n||label.start<a||label.end>b)continue;
      push({kind:image?'image':'link',styles:image?[]:['link'],start:a,end:b,
        innerStart:label.start,innerEnd:label.end,openStart:a,openEnd:label.start,
        closeStart:label.end,closeEnd:b,openText:raw.slice(a,label.start),closeText:raw.slice(label.end,b),
        clearable:!image,protected:image,...(image?{imageInfo:token}:{linkInfo:token})});
      if(image){mark(a,b);mark(a,b,protectedMask);imageEnd=b;}
      else {mark(a,label.start);mark(label.end,b);}
    }
  }

  // Code is scanned before ordinary escapes: a backslash inside code cannot
  // escape its closing delimiter or turn payload punctuation into syntax.
  if(typeof markdownCodeSpans==='function'){
    for(const info of markdownCodeSpans(raw)){
      if(!available(info.start,info.end))continue;
      push({kind:'code',styles:['code'],start:info.start,end:info.end,innerStart:info.contentStart,innerEnd:info.contentEnd,
        openStart:info.start,openEnd:info.contentStart,closeStart:info.contentEnd,closeEnd:info.end,
        openText:raw.slice(info.start,info.contentStart),closeText:raw.slice(info.contentEnd,info.end),clearable:true,codeInfo:info});
      mark(info.start,info.end);
    }
  }else{
  // Inline code: support arbitrary backtick runs and allow shorter runs inside.
  for (let i=0;i<n;){
    if (masked[i] || raw[i] !== '`'){ i++; continue; }
    let slashes=0;for(let k=i-1;k>=0&&raw.charCodeAt(k)===92;k--)slashes++;
    if(slashes&1){i++;continue;}
    let run=1; while(i+run<n && raw[i+run]==='`') run++;
    let j=i+run, close=-1;
    while(j<n){
      const k=raw.indexOf('`'.repeat(run), j);
      if(k<0) break;
      const before = k>0 ? raw[k-1] : '', after = k+run<n ? raw[k+run] : '';
      // Exact delimiter run: longer adjacent run is not a match.
      if(before!=='`' && after!=='`' && available(k,k+run)){ close=k; break; }
      j=k+run;
    }
    if(close>=0){
      push({kind:'code', styles:['code'], start:i, end:close+run, innerStart:i+run, innerEnd:close,
            openStart:i, openEnd:i+run, closeStart:close, closeEnd:close+run,
            openText:raw.slice(i,i+run), closeText:raw.slice(close,close+run), clearable:true});
      mark(i, close+run); // content is atomic; no nested markdown formatting.
      i=close+run;
    } else i+=run;
  }

  }

  // Escapes are visible as one character but the backslash is syntax. Mask both so markdown delimiters do not start there.
  /* 1.2.6：跳脫字元與左邊畫面（01.js inlineMD）同一組：所有 ASCII 標點，\( \) 留給數學。 */
  const escRe = /\\[!"#$%&'*+,\-./:;<=>?@\[\\\]^_`{|}~]/g; let m;
  while ((m = escRe.exec(raw))){ if(!available(m.index,m.index+m[0].length))continue; mark(m.index, m.index + m[0].length); syntax[m.index] = 1; }

  // Inline math is protected from inline formatting/clear. It has its own command/editor.
  const mathRes = [/\$\$(?=\S)([\s\S]+?)(?<=\S)\$\$/g,/\$(?=\S)([^$\n]+?)(?<=\S)\$(?!\d)/g,/\\\((.+?)\\\)/g];
  for(const re of mathRes){
    while((m=re.exec(raw))){ if(!available(m.index,m.index+m[0].length)) continue; mark(m.index,m.index+m[0].length); mark(m.index,m.index+m[0].length,protectedMask); }
  }

  // HTML comments are invisible/protected.
  const cmt=/<!--[\s\S]*?-->/g;
  while((m=cmt.exec(raw))){ if(!available(m.index,m.index+m[0].length)) continue; mark(m.index,m.index+m[0].length); mark(m.index,m.index+m[0].length,syntax); mark(m.index,m.index+m[0].length,protectedMask); }

  // HTML tags: mask syntax only, preserve/parse their body. Pair supported formatting/legacy tags with a stack.
  const stacks = new Map();
  const tagRe=/<\/?([A-Za-z][A-Za-z0-9]*)(?:(?:"[^"]*"|'[^']*'|[^"'<>])*)>/g;
  while((m=tagRe.exec(raw))){
    const a=m.index,b=a+m[0].length, name=m[1].toLowerCase();
    if(!available(a,b)) continue;
    if(!HTML_INLINE_TAGS.has(name) && !HTML_VOID_TAGS.has(name)) continue; // unsafe/unknown tags stay literal.
    const closing=/^<\//.test(m[0]), self=/\/\s*>$/.test(m[0]) || HTML_VOID_TAGS.has(name);
    mark(a,b); mark(a,b,syntax);
    if(name==='img'){
      out.push({kind:'image',styles:[],start:a,end:b,innerStart:a,innerEnd:b,openStart:a,openEnd:b,closeStart:b,closeEnd:b,openText:m[0],closeText:'',clearable:false,protected:true});
      mark(a,b,protectedMask);
      continue;
    }
    if(self) continue;
    if(!closing){
      const arr=stacks.get(name)||[]; arr.push({start:a,end:b,text:m[0]}); stacks.set(name,arr);
    } else {
      const arr=stacks.get(name)||[]; const op=arr.pop(); if(!op) continue;
      const styles=HTML_STYLE_MAP[name] ? [...HTML_STYLE_MAP[name]] : [];
      push({kind:name==='a'?'link':'html', tag:name, styles, start:op.start,end:b,innerStart:op.end,innerEnd:a,
            openStart:op.start,openEnd:op.end,closeStart:a,closeEnd:b,openText:op.text,closeText:m[0],clearable:true,html:true});
    }
  }

  // Entities are one visible character; mask their raw syntax from delimiter matching.
  const ent=/&(#\d{1,7}|#x[\da-fA-F]{1,6}|[A-Za-z][\dA-Za-z]{1,31});/g;
  while((m=ent.exec(raw))){ if(available(m.index,m.index+m[0].length)){ mark(m.index,m.index+m[0].length); mark(m.index,m.index+m[0].length,syntax); } }

  // TW_THESIS double-bracket citations are protected atoms. Formatting may wrap the
  // whole citation, but delimiters must never be inserted between its brackets,
  // numbers, commas, or range dash; otherwise [[2, 3]] silently stops linking.
  const cite=/\[\[\s*[0-9][0-9\s,，、．.·–—-]*?\s*\]\]/g;
  while((m=cite.exec(raw))){
    const a=m.index,b=a+m[0].length;if(!available(a,b))continue;
    out.push({kind:'citation',styles:[],start:a,end:b,innerStart:a,innerEnd:b,
      openStart:a,openEnd:a,closeStart:b,closeEnd:b,openText:'',closeText:'',clearable:false,protected:true});
    mark(a,b);mark(a,b,protectedMask);
  }

  // Markdown images are protected atoms.
  const img=direct?null:/!\[([^\]]*)\]\(([^)]+?)(?:\s+"(.*?)")?\)/g;
  while(img&&(m=img.exec(raw))){
    const a=m.index,b=a+m[0].length; if(!available(a,b)) continue;
    out.push({kind:'image',styles:[],start:a,end:b,innerStart:a+2,innerEnd:a+2+m[1].length,
      openStart:a,openEnd:a+2,closeStart:a+2+m[1].length,closeEnd:b,openText:'![',closeText:raw.slice(a+2+m[1].length,b),clearable:false,protected:true});
    mark(a,b); mark(a,b,protectedMask); mark(a,a+2,syntax); mark(a+2+m[1].length,b,syntax);
  }

  // Markdown links: structure is syntax, label remains available for nested emphasis.
  const link=direct?null:/\[([^\]]+)\]\(([^)]+?)(?:\s+"(.*?)")?\)/g;
  while(link&&(m=link.exec(raw))){
    const a=m.index,b=a+m[0].length; if(!available(a,a+1) || !available(a+1+m[1].length,b)) continue;
    push({kind:'link',styles:['link'],start:a,end:b,innerStart:a+1,innerEnd:a+1+m[1].length,
      openStart:a,openEnd:a+1,closeStart:a+1+m[1].length,closeEnd:b,openText:'[',closeText:raw.slice(a+1+m[1].length,b),clearable:true});
    mark(a,a+1); mark(a+1+m[1].length,b);
  }

  // Emphasis family; delimiter-only masking allows nested styles in the body.
  const scans = [
    /* 1.2.6：與左邊畫面同一組強調規則（01.js 的 EMPH_RE_*：單字中間的 _ 不是強調）。 */
    {re:new RegExp(EMPH_RE_TRIPLE.source,'gu'), styles:['bold','italic'], len:()=>3, kind:'emphasis'},
    {re:new RegExp(EMPH_RE_DOUBLE.source,'gu'), styles:['bold'], len:()=>2, kind:'bold'},
    {re:new RegExp(EMPH_RE_SINGLE.source,'gu'), styles:['italic'], len:()=>1, kind:'italic'},
    {re:/~~(?=\S)([\s\S]*?\S)~~/g, styles:['strike'], len:()=>2, kind:'strike'},
    {re:/==(?=\S)([\s\S]*?\S)==/g, styles:['mark'], len:()=>2, kind:'mark'}
  ];
  const emphChars=raw.split(''), EMPH_MASK='\u0002';
  for(let i=0;i<n;i++) if(masked[i]) emphChars[i]=EMPH_MASK;
  for(const scan of scans){
    scan.re.lastIndex=0;
    const scanText=emphChars.join('');
    while((m=scan.re.exec(scanText))){
      const a=m.index,b=a+m[0].length,L=(scan.len as any)(m);
      if(!available(a,a+L) || !available(b-L,b)) continue;
      const open=raw.slice(a,a+L), close=raw.slice(b-L,b);
      push({kind:scan.kind,styles:[...scan.styles],start:a,end:b,innerStart:a+L,innerEnd:b-L,
        openStart:a,openEnd:a+L,closeStart:b-L,closeEnd:b,openText:open,closeText:close,clearable:true});
      mark(a,a+L); mark(b-L,b);
      for(let k=0;k<L;k++){ emphChars[a+k]=EMPH_MASK; emphChars[b-L+k]=EMPH_MASK; }
    }
  }

  out.sort((a,b)=>a.start-b.start || b.end-a.end || a.openEnd-b.openEnd);
  return {ranges:out, syntax, protectedMask};
}

export function expandSelectionToRanges(raw,s,e,ranges,predicate){
  s=clamp(s,0,raw.length); e=clamp(e,s,raw.length);
  let changed=true;
  while(changed){
    changed=false;
    for(const r of ranges){
      if(!predicate(r)) continue;
      if(rangeIntersects(s,e,r.start,r.end) || (s===e && s>r.start && s<r.end)){
        const ns=Math.min(s,r.start), ne=Math.max(e,r.end);
        if(ns!==s||ne!==e){s=ns;e=ne;changed=true;}
      }
    }
  }
  return {s,e};
}

export function inlineSelectionFullyStyled(raw,s,e,style,parsed){
  const {ranges,syntax,protectedMask}=parsed || inlineFormatRanges(raw);
  const covered=new Uint8Array(raw.length);
  for(const r of ranges){
    if(r.styles && r.styles.includes(style)){
      for(let i=r.innerStart;i<r.innerEnd;i++) covered[i]=1;
    }
  }
  let seen=false;
  for(let i=s;i<e;i++){
    if(protectedMask[i] || syntax[i] || /\s/.test(raw[i])) continue;
    seen=true;
    if(!covered[i]) return false;
  }
  return seen;
}

export function normalizeEdits(edits){
  const byKey=new Map();
  for(const x of edits){
    if(!x || x.start>x.end) continue;
    const key=x.start+':'+x.end;
    const old=byKey.get(key);
    if(!old || (old.text==='' && x.text!=='')) byKey.set(key,{start:x.start,end:x.end,text:String(x.text||'')});
  }
  const arr=[...byKey.values()].sort((a,b)=>a.start-b.start || a.end-b.end);
  const out=[];
  for(const x of arr){
    const last=out[out.length-1];
    if(last && x.start<last.end){
      // Nested/overlapping syntax edits should not occur except duplicate markers; keep the wider edit.
      if(x.end<=last.end) continue;
      throw new Error('overlapping inline edits: '+JSON.stringify([last,x]));
    }
    out.push(x);
  }
  return out;
}

export function applyInlineEdits(raw,edits,s,e){
  edits=normalizeEdits(edits);
  let text='',pos=0,delta=0;
  for(const x of edits){ text+=raw.slice(pos,x.start)+x.text; pos=x.end; }
  text+=raw.slice(pos);
  const map=(p,affinity)=>{
    let d=0;
    for(const x of edits){
      if(p<x.start) break;
      if(p>x.end){ d+=x.text.length-(x.end-x.start); continue; }
      if(p===x.end){
        if(affinity==='before') return x.start+d;
        return x.start+d+x.text.length;
      }
      if(p>=x.start && p<x.end) return x.start+d+(affinity==='after'?x.text.length:0);
      if(p===x.start) return x.start+d+(affinity==='after'?x.text.length:0);
    }
    return p+d;
  };
  return {text,start:map(s,'after'),end:map(e,'before'),edits};
}

export function targetRemovalEdits(r,style){
  if(!r.styles || !r.styles.includes(style)) return [];
  let open='',close='';
  if(r.kind==='emphasis' && r.openText.length===3){
    if(style==='bold'){ open=r.openText.slice(0,1); close=r.closeText.slice(-1); }
    else if(style==='italic'){ open=r.openText.slice(0,2); close=r.closeText.slice(-2); }
  }
  return [
    {start:r.openStart,end:r.openEnd,text:open},
    {start:r.closeStart,end:r.closeEnd,text:close}
  ];
}
