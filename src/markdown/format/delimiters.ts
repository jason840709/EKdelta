import {
  applyInlineEdits,
  clamp,
  expandSelectionToRanges,
  inlineFormatRanges,
  inlineSelectionFullyStyled,
  rangeIntersects,
  targetRemovalEdits,
  wordRangeAt,
} from './ranges.ts';
import { noIndentBodyToRaw, noIndentParts } from '../indent.ts';
import { markdownDirectTokens, markdownInlineSyntax } from '../inline-syntax.ts';
import { structuredListHeadingInfo } from '../list-structure.ts';
import { structuredBlockParts } from '../structured-lines.ts';

/* CP137：delimiter 鄰接安全與重疊 style 語意區間。 */
export function inlineDelimiterSafe(text, s, e, mark){
  if(!mark || /^</.test(mark)) return true;
  const ch=mark[0];
  return text[s-1]!==ch && text[s]!==ch && text[e-1]!==ch && text[e]!==ch;
}

export function markerForStyle(style,inner,text,s,e){
  inner=String(inner); text=String(text==null?'':text); s=clamp(s,0,text.length); e=clamp(e,s,text.length);
  const pick=(mark,close=mark)=>inlineDelimiterSafe(text,s,e,mark)?[mark,close]:null;
  if(style==='bold'){
    if(!inner.includes('**')){ const x=pick('**'); if(x) return x; }
    if(!inner.includes('__')){ const x=pick('__'); if(x) return x; }
    return null;
  }
  if(style==='italic'){
    if(!inner.includes('*')){ const x=pick('*'); if(x) return x; }
    if(!inner.includes('_')){ const x=pick('_'); if(x) return x; }
    return null;
  }
  if(style==='underline') return ['<u>','</u>'];
  if(style==='strike'){
    if(!inner.includes('~~')){ const x=pick('~~'); if(x) return x; }
    return null;
  }
  if(style==='mark'){
    if(!inner.includes('==')){ const x=pick('=='); if(x) return x; }
    return null;
  }
  if(style==='code'){
    let max=0; inner.replace(/`+/g,x=>{max=Math.max(max,x.length);return x;});
    const left=(text.slice(0,s).match(/`+$/)||[''])[0].length;
    const right=(text.slice(e).match(/^`+/)||[''])[0].length;
    const tick='`'.repeat(Math.max(max,left,right)+1);
    return [tick,tick];
  }
  throw new Error('unknown style '+style);
}

export const INLINE_SEMANTIC_STYLES = Object.freeze(['bold','italic','underline','strike','mark']);
export const INLINE_SEMANTIC_BITS = Object.freeze({bold:1,italic:2,underline:4,strike:8,mark:16});
export function inlineSemanticRange(r){
  return !!(r && r.clearable && !r.protected && r.kind!=='code' && r.kind!=='link' &&
    r.styles && r.styles.some(x=>INLINE_SEMANTIC_BITS[x]));
}
export function inlineSemanticMaskAt(parsed,off){
  let mask=0;
  for(const r of parsed.ranges){
    if(off>=r.innerStart&&off<r.innerEnd)for(const st of r.styles||[])mask|=INLINE_SEMANTIC_BITS[st]||0;
  }
  return mask;
}
export function inlineSemanticNormalizeWhitespace(clean,masks){
  const out=new Uint8Array(masks);
  for(let i=0;i<clean.length;){
    if(!/\s/.test(clean[i])){i++;continue;}
    let j=i+1;while(j<clean.length&&/\s/.test(clean[j]))j++;
    const left=i>0?out[i-1]:0,right=j<clean.length?out[j]:0;
    const v=left&&left===right?left:0;
    for(let k=i;k<j;k++)out[k]=v;
    i=j;
  }
  return out;
}
export function inlineSemanticMaskCandidates(mask,body){
  body=String(body);mask=mask|0;
  if(!mask)return [{text:body,open:'',close:'',rank:0}];
  if(!body||/^\s|\s$/.test(body))return [];
  const bi=mask&(INLINE_SEMANTIC_BITS.bold|INLINE_SEMANTIC_BITS.italic);
  let base;
  if(bi===(INLINE_SEMANTIC_BITS.bold|INLINE_SEMANTIC_BITS.italic))base=[
    // Never emit ambiguous triple runs. Explicitly nested mixed delimiters are
    // deterministic for both our parser and external Markdown engines.
    ['**_','_**'],['__*','*__'],['_**','**_'],['*__','__*']
  ];
  else if(bi===INLINE_SEMANTIC_BITS.bold)base=[['**','**'],['__','__']];
  else if(bi===INLINE_SEMANTIC_BITS.italic)base=[['_','_'],['*','*']];
  else base=[['','']];
  const out=[];
  for(let rank=0;rank<base.length;rank++){
    let [open,close]=base[rank];
    if(mask&INLINE_SEMANTIC_BITS.strike){open='~~'+open;close=close+'~~';}
    if(mask&INLINE_SEMANTIC_BITS.mark){open='=='+open;close=close+'==';}
    if(mask&INLINE_SEMANTIC_BITS.underline){open='<u>'+open;close=close+'</u>';}
    out.push({text:open+body+close,open,close,rank});
  }
  return out;
}
export function inlineSemanticBuild(clean,runs,choices){
  let out='';const pos=new Int32Array(clean.length),before=new Int32Array(clean.length+1),after=new Int32Array(clean.length+1),hasBefore=new Uint8Array(clean.length+1);
  for(let ri=0;ri<runs.length;ri++){
    const r=runs[ri],c=choices[ri];
    if(!hasBefore[r.s]){before[r.s]=out.length;hasBefore[r.s]=1;}
    out+=c.open;after[r.s]=out.length;
    for(let i=r.s;i<r.e;i++){
      pos[i]=out.length;out+=clean[i];
      if(i+1<r.e){before[i+1]=out.length;after[i+1]=out.length;hasBefore[i+1]=1;}
    }
    before[r.e]=out.length;hasBefore[r.e]=1;out+=c.close;after[r.e]=out.length;
  }
  if(!runs.length){before[0]=after[0]=0;}
  return {text:out,pos,before,after};
}
export function inlineSemanticValidate(built,clean,masks,prefix='',suffix=''){
  if(!built||built.text.length<clean.length)return false;
  prefix=String(prefix||'');suffix=String(suffix||'');
  const sourceParsed=inlineFormatRanges(clean),parsed=inlineFormatRanges(prefix+built.text+suffix),base=prefix.length;
  for(let i=0;i<clean.length;i++){
    const local=built.pos[i],at=base+local;
    if(built.text[local]!==clean[i])return false;
    if(sourceParsed.syntax[i]||sourceParsed.protectedMask[i]||/\s/.test(clean[i]))continue;
    if(parsed.syntax[at]||parsed.protectedMask[at])return false;
    if(inlineSemanticMaskAt(parsed,at)!==(masks[i]&31))return false;
  }
  return true;
}
export function inlineSemanticSerialize(clean,masks,selS,selE,prefix='',suffix=''){
  masks=inlineSemanticNormalizeWhitespace(clean,masks);prefix=String(prefix||'');suffix=String(suffix||'');
  const runs=[];
  for(let i=0;i<clean.length;){let j=i+1;while(j<clean.length&&masks[j]===masks[i])j++;runs.push({s:i,e:j,mask:masks[i]});i=j;}
  let beam=[{out:'',choices:[],score:0}];
  const special=/[*_~=]/,leftBoundary=prefix.slice(-1),rightBoundary=suffix.slice(0,1);
  for(const r of runs){
    const body=clean.slice(r.s,r.e),cands=inlineSemanticMaskCandidates(r.mask,body),next=[];
    if(!cands.length)return null;
    for(const state of beam)for(const c of cands){
      const a=state.out.slice(-1)||(state.choices.length?'' : leftBoundary),b=c.text[0]||'';
      if(a&&b&&a===b&&special.test(a))continue;
      next.push({out:state.out+c.text,choices:state.choices.concat(c),score:state.score+c.open.length+c.close.length+c.rank});
    }
    next.sort((a,b)=>a.score-b.score||a.out.length-b.out.length||a.out.localeCompare(b.out));
    const seen=new Set();beam=[];
    for(const q of next){const key=q.out.slice(-24)+'\u0000'+q.choices.length;if(seen.has(key))continue;seen.add(key);beam.push(q);if(beam.length>=48)break;}
    if(!beam.length)return null;
  }
  for(const state of beam){
    if(state.out&&rightBoundary&&state.out.slice(-1)===rightBoundary&&special.test(rightBoundary))continue;
    const built=inlineSemanticBuild(clean,runs,state.choices);
    if(inlineSemanticValidate(built,clean,masks,prefix,suffix))return {text:built.text,start:built.after[selS],end:built.before[selE]};
  }
  return null;
}
export function inlineSemanticFormatTransform(raw,s,e,style,parsed,wasCollapsed){
  const ranges=parsed.ranges.filter(inlineSemanticRange);
  // Semantic wrappers and protected atoms are both transaction boundaries.
  // Expanding across a touched atom prevents a selection ending inside [[2,3]],
  // $math$, code, or an image from inserting a delimiter into its syntax.
  const boundaries=parsed.ranges.filter(r=>inlineSemanticRange(r)||r.protected);
  let scopeS=s,scopeE=e,changed=true;
  while(changed){
    changed=false;
    for(const r of boundaries){
      const touch=rangeIntersects(scopeS,scopeE,r.start,r.end)||
        (scopeS===scopeE&&scopeS>r.start&&scopeS<r.end)||
        (inlineSemanticRange(r)&&(r.start===scopeE||r.end===scopeS));
      if(touch){
        const a=Math.min(scopeS,r.start),b=Math.max(scopeE,r.end);
        if(a!==scopeS||b!==scopeE){scopeS=a;scopeE=b;changed=true;}
      }
    }
  }
  const local=ranges.filter(r=>r.start>=scopeS&&r.end<=scopeE);
  const seg=raw.slice(scopeS,scopeE),edits=[];
  for(const r of local)edits.push({start:r.openStart-scopeS,end:r.openEnd-scopeS,text:''},{start:r.closeStart-scopeS,end:r.closeEnd-scopeS,text:''});
  const cleanSel=applyInlineEdits(seg,edits,s-scopeS,e-scopeS),clean=cleanSel.text,masks=new Uint8Array(clean.length);
  for(const r of local){
    const q=applyInlineEdits(seg,edits,r.innerStart-scopeS,r.innerEnd-scopeS);
    for(const st of r.styles||[]){const bit=INLINE_SEMANTIC_BITS[st];if(!bit)continue;for(let i=q.start;i<q.end;i++)masks[i]|=bit;}
  }
  const bit=INLINE_SEMANTIC_BITS[style];let fmtS=cleanSel.start,fmtE=cleanSel.end;
  while(fmtS<fmtE&&/\s/.test(clean[fmtS]))fmtS++;
  while(fmtE>fmtS&&/\s/.test(clean[fmtE-1]))fmtE--;
  if(fmtS===fmtE)return {text:raw,start:s,end:e,changed:false,mode:'noop',collapsed:!!wasCollapsed};
  let seen=false,full=true;
  for(let i=fmtS;i<fmtE;i++){if(/\s/.test(clean[i]))continue;seen=true;if(!(masks[i]&bit)){full=false;break;}}
  full=seen&&full;
  for(let i=fmtS;i<fmtE;i++){if(full)masks[i]&=~bit;else masks[i]|=bit;}
  // Atomic inline constructs (math, citations, images, inline code) are one
  // semantic unit. A visible selection can start/end inside their rendered
  // text, but serialization must never split Markdown delimiters inside their
  // source syntax. Normalize every atom to one mask and apply the target style
  // to the whole atom whenever the selection touches it.
  const cleanParsed=inlineFormatRanges(clean);
  for(const atom of cleanParsed.ranges){
    if(!atom.protected)continue;
    let atomMask=0;for(let i=atom.start;i<atom.end;i++)atomMask|=masks[i]||0;
    if(rangeIntersects(fmtS,fmtE,atom.start,atom.end)){
      if(full)atomMask&=~bit;else atomMask|=bit;
    }
    for(let i=atom.start;i<atom.end;i++)masks[i]=atomMask;
  }
  const z=inlineSemanticSerialize(clean,masks,cleanSel.start,cleanSel.end,raw.slice(0,scopeS),raw.slice(scopeE));
  if(!z)return {text:raw,start:s,end:e,changed:false,mode:'unsafe',unsafe:true,collapsed:!!wasCollapsed};
  const text=raw.slice(0,scopeS)+z.text+raw.slice(scopeE);
  return {text,start:scopeS+z.start,end:scopeS+z.end,changed:text!==raw,mode:full?'remove':'apply',collapsed:!!wasCollapsed,scopeStart:scopeS,scopeEnd:scopeE};
}

export function inlineFormatTransform(raw,s,e,style){
  raw=String(raw==null?'':raw); s=clamp(s,0,raw.length); e=clamp(e,s,raw.length);
  const wasCollapsed=s===e;
  if(wasCollapsed){ const w=wordRangeAt(raw,s); if(w){s=w.s;e=w.e;} }
  let parsed=inlineFormatRanges(raw);
  if(INLINE_SEMANTIC_BITS[style] && s<e)
    return inlineSemanticFormatTransform(raw,s,e,style,parsed,wasCollapsed);
  const ex=expandSelectionToRanges(raw,s,e,parsed.ranges,r=>r.styles&&r.styles.includes(style)); s=ex.s;e=ex.e;
  const full=inlineSelectionFullyStyled(raw,s,e,style,parsed);
  const edits=[];
  for(const r of parsed.ranges){ if(r.start>=s && r.end<=e && r.styles&&r.styles.includes(style)) edits.push(...targetRemovalEdits(r,style)); }
  const clean=applyInlineEdits(raw,edits,s,e);
  let cs=clean.start,ce=clean.end;
  if(ce<cs) ce=cs;
  if(full){
    return {text:clean.text,start:cs,end:ce,changed:clean.text!==raw,mode:'remove',collapsed:wasCollapsed&&s===e};
  }
  if(cs===ce && wasCollapsed){
    const pair=markerForStyle(style,'',clean.text,cs,ce);
    if(!pair)return {text:raw,start:s,end:e,changed:false,mode:'unsafe',unsafe:true,collapsed:true};
    const [open,close]=pair;
    const text=clean.text.slice(0,cs)+open+close+clean.text.slice(ce);
    return {text,start:cs+open.length,end:cs+open.length,changed:true,mode:'apply',collapsed:true};
  }
  let fmtS=cs,fmtE=ce;
  while(fmtS<fmtE && /\s/.test(clean.text[fmtS])) fmtS++;
  while(fmtE>fmtS && /\s/.test(clean.text[fmtE-1])) fmtE--;
  if(fmtS===fmtE){
    return {text:clean.text,start:cs,end:ce,changed:clean.text!==raw,mode:'noop',collapsed:false};
  }
  const inner=clean.text.slice(fmtS,fmtE),pair=markerForStyle(style,inner,clean.text,fmtS,fmtE);
  if(!pair)return {text:raw,start:s,end:e,changed:false,mode:'unsafe',unsafe:true,collapsed:false};
  const [open,close]=pair;
  const wrapped=applyInlineEdits(clean.text,[
    {start:fmtS,end:fmtS,text:open},
    {start:fmtE,end:fmtE,text:close}
  ],cs,ce);
  return {text:wrapped.text,start:wrapped.start,end:wrapped.end,changed:wrapped.text!==raw,mode:'apply',collapsed:false};
}

export function inlineLinkLabelSource(label){
  label=String(label);
  if(typeof markdownInlineSyntax!=='function')return label;
  const plan=markdownInlineSyntax(label);
  if(plan.status!=='ok')return null;
  const protectedChars=new Uint8Array(label.length);
  let protectedEnd=0;
  for(const token of plan.tokens){
    for(let i=Math.max(protectedEnd,token.start);i<token.end;i++)protectedChars[i]=1;
    protectedEnd=Math.max(protectedEnd,token.end);
  }
  const stack=[],edits=[];
  for(let i=0;i<label.length;i++){
    if(protectedChars[i])continue;
    if(label[i]==='[')stack.push(i);
    else if(label[i]===']'){if(stack.length)stack.pop();else edits.push({start:i,end:i,text:'\\'});}
  }
  for(const i of stack)edits.push({start:i,end:i,text:'\\'});
  return applyInlineEdits(label,edits,0,label.length).text;
}
export function genericWrapTransform(raw,s,e,kind){
  raw=String(raw==null?'':raw); s=clamp(s,0,raw.length); e=clamp(e,s,raw.length); const wasCollapsed=s===e;
  if(wasCollapsed){ const w=wordRangeAt(raw,s); if(w){s=w.s;e=w.e;} }
  if(kind==='link'){
    let parsed=inlineFormatRanges(raw);
    const ex=expandSelectionToRanges(raw,s,e,parsed.ranges,r=>r.kind==='link'); s=ex.s; e=ex.e;
    const full=inlineSelectionFullyStyled(raw,s,e,'link',parsed);
    const edits=[];
    for(const r of parsed.ranges){
      if(r.kind==='link' && r.start>=s && r.end<=e){
        edits.push({start:r.openStart,end:r.openEnd,text:''},{start:r.closeStart,end:r.closeEnd,text:''});
      }
    }
    const clean=applyInlineEdits(raw,edits,s,e), cs=clean.start, ce=Math.max(clean.start,clean.end);
    if(full) return {text:clean.text,start:cs,end:ce,changed:clean.text!==raw,mode:'remove',collapsed:false};
    const inner=inlineLinkLabelSource(clean.text.slice(cs,ce)),open='[',close='](url)';
    if(inner==null)return {text:raw,start:s,end:e,changed:false,mode:'unsafe',unsafe:true,collapsed:wasCollapsed};
    if(typeof markdownDirectTokens==='function'&&!markdownDirectTokens(open+inner+close).some(t=>t.kind==='link'&&t.start===0&&t.end===open.length+inner.length+close.length))
      return {text:raw,start:s,end:e,changed:false,mode:'unsafe',unsafe:true,collapsed:wasCollapsed};
    const text=clean.text.slice(0,cs)+open+inner+close+clean.text.slice(ce);
    if(cs===ce&&wasCollapsed) return {text,start:cs+1,end:cs+1,changed:true,mode:'apply',collapsed:true};
    return {text,start:cs+1,end:cs+1+inner.length,changed:text!==raw,mode:'apply',collapsed:false};
  }
  if(kind==='math'){
    // Toggle an exact $...$ selection only; otherwise wrap. Block math is handled separately.
    if(s>0 && e<raw.length && raw[s-1]==='$' && raw[e]==='$' && raw[s-2]!=='$' && raw[e+1]!=='$'){
      const text=raw.slice(0,s-1)+raw.slice(s,e)+raw.slice(e+1);
      return {text,start:s-1,end:e-1,changed:true,mode:'remove',collapsed:false};
    }
    const inner=raw.slice(s,e), text=raw.slice(0,s)+'$'+inner+'$'+raw.slice(e);
    if(s===e&&wasCollapsed) return {text,start:s+1,end:s+1,changed:true,mode:'apply',collapsed:true};
    return {text,start:s+1,end:s+1+inner.length,changed:true,mode:'apply',collapsed:false};
  }
  throw new Error('unknown generic wrap '+kind);
}

export function inlineBodyBounds(raw){
  raw=String(raw==null?'':raw);const np=noIndentParts(raw),body=np.body,part=structuredBlockParts(body),heading=part?structuredListHeadingInfo(body,part):null;
  if(part)return {s:noIndentBodyToRaw(np,heading?heading.rawContentStart:part.contentStart),e:raw.length};
  const m=body.match(/^[ \t]*#{1,6}(?:[ \t]+|(?=[^#\s]))/);
  return {s:noIndentBodyToRaw(np,m?m[0].length:0),e:raw.length};
}

export function clearInlineFormatting(raw,s,e){
  raw=String(raw==null?'':raw); s=clamp(s,0,raw.length); e=clamp(e,s,raw.length);
  if(s===e){ const b=inlineBodyBounds(raw); s=b.s;e=b.e; }
  let parsed=inlineFormatRanges(raw);
  const ex=expandSelectionToRanges(raw,s,e,parsed.ranges,r=>r.clearable&&!r.protected); s=ex.s;e=ex.e;
  parsed=inlineFormatRanges(raw);
  const edits=[];
  for(const r of parsed.ranges){
    if(!r.clearable || r.protected || r.start<s || r.end>e) continue;
    edits.push({start:r.openStart,end:r.openEnd,text:''},{start:r.closeStart,end:r.closeEnd,text:''});
  }
  const z=applyInlineEdits(raw,edits,s,e);
  return {text:z.text,start:z.start,end:z.end,changed:z.text!==raw,mode:'clear',collapsed:false};
}
