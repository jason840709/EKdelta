import { isBuiltinFile } from '../core/builtin-files.ts';
import { TT, toast } from '../core/i18n.ts';
import { cp130ProtectLiteralSource, cp162DProtectHtmlBlocks } from '../markdown/definitions.ts';
import { rawIntegrityFenceInfo } from '../markdown/raw-fence.ts';

/* CP98_LOSSLESS_CORE_END */

/* CP137_RAW_INTEGRITY_BEGIN
   Earlier formatting builds could persist the renderer's escaped representation
   (for example &#35;, &#46;, &#91;) and generated semantic HTML tags into the
   Markdown source.  Rendering hid the damage because HTML entities decode back
   to punctuation.  This boundary repair is deliberately conservative, preserves
   fenced-code bodies byte-for-byte, and runs before any document is mounted or
   synchronized. */
export const RAW_INTEGRITY_PUNCT = new Set([
  33,34,35,36,37,39,40,41,42,43,44,45,46,47,58,59,61,63,64,
  91,92,93,94,95,96,123,124,125,126
]);
export const RAW_INTEGRITY_ENTITY_RE = /&#(?:([0-9]{1,7})|x([0-9a-fA-F]{1,6}));/g;
export const RAW_INTEGRITY_SEMANTIC_RE = /<\/?(?:strong|b|em|i|del|s|mark|code)>/gi;
export const rawIntegrityNotified = new Set();
export function rawIntegrityEntityCode(m,dec,hex){
  const n = dec != null ? Number(dec) : parseInt(hex,16);
  return Number.isFinite(n) ? n : -1;
}
export function rawIntegrityDecodePunctuation(text){
  return String(text == null ? '' : text).replace(RAW_INTEGRITY_ENTITY_RE,(m,dec,hex)=>{
    const n=rawIntegrityEntityCode(m,dec,hex);
    return RAW_INTEGRITY_PUNCT.has(n) ? String.fromCodePoint(n) : m;
  });
}
export function rawIntegrityStats(text){
  text=String(text == null ? '' : text);
  const codes=new Set(); let entities=0, structural=0, semantic=0, m;
  RAW_INTEGRITY_ENTITY_RE.lastIndex=0;
  while((m=RAW_INTEGRITY_ENTITY_RE.exec(text))){
    const n=rawIntegrityEntityCode(m,m[1],m[2]);
    if(RAW_INTEGRITY_PUNCT.has(n)){entities++;codes.add(n);}
  }
  const lines=text.split(/\r\n|\r|\n/);
  for(const line of lines){
    const d=rawIntegrityDecodePunctuation(line);
    if(/^ {0,3}(?:#{1,6})(?:\s|$)/.test(d) || /^ {0,3}(?:`{3,}|~{3,})(?:[^`~]*$)/.test(d)) structural++;
  }
  RAW_INTEGRITY_SEMANTIC_RE.lastIndex=0;
  while(RAW_INTEGRITY_SEMANTIC_RE.exec(text))semantic++;
  const strong = structural>0 || entities>=6 || (entities>=3&&codes.size>=2) || (semantic>0&&entities>=2);
  return {entities,distinct:codes.size,structural,semantic,strong};
}
export function rawIntegrityInlineMarker(kind,inner){
  inner=String(inner == null ? '' : inner);
  if(kind==='code'){
    let max=0; inner.replace(/`+/g,x=>{max=Math.max(max,x.length);return x;});
    const tick='`'.repeat(max+1); return tick+inner+tick;
  }
  const pairs={strong:[['**','**'],['__','__']],em:[['*','*'],['_','_']],del:[['~~','~~']],mark:[['==','==']]};
  for(const [a,b] of pairs[kind]||[]){ if(!inner.includes(a))return a+inner+b; }
  return null;
}
export function rawIntegrityRepairSemanticTags(line){
  let out=String(line), changed=false, guard=0;
  const specs=[
    ['code',/<code>([\s\S]*?)<\/code>/gi],
    ['strong',/<(?:strong|b)>([\s\S]*?)<\/(?:strong|b)>/gi],
    ['em',/<(?:em|i)>([\s\S]*?)<\/(?:em|i)>/gi],
    ['del',/<(?:del|s)>([\s\S]*?)<\/(?:del|s)>/gi],
    ['mark',/<mark>([\s\S]*?)<\/mark>/gi]
  ];
  do{
    const before=out;
    for(const [kind,re] of specs){
      (re as any).lastIndex=0;
      out=out.replace(re,(whole,inner)=>{
        const z=rawIntegrityInlineMarker(kind,inner);
        if(z==null)return whole; changed=true; return z;
      });
    }
    if(out===before)break;
  }while(++guard<12);
  return {text:out,changed};
}
export function rawIntegrityRepair(text){
  const source=String(text == null ? '' : text), stats=rawIntegrityStats(source);
  /* Exact, attribute-free semantic tags are formatter-generated in the affected
     builds.  Converting them is rendering-equivalent even when entity pollution
     is absent. Numeric entities are decoded only under a strong corruption
     signature, so a lone deliberate &#46; remains untouched. */
  const repairEntities=stats.strong, repairTags=stats.semantic>0;
  if(!repairEntities&&!repairTags)return {text:source,changed:false,stats,repairedEntities:0,repairedTags:0};
  const chunks=source.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)||[source];
  let inFence=null,out='',repairedEntities=0,repairedTags=0;
  for(const chunk of chunks){
    if(chunk===''&&out.length===source.length)continue;
    const em=chunk.match(/(\r\n|\r|\n)$/), eol=em?em[1]:'', body=eol?chunk.slice(0,-eol.length):chunk;
    if(inFence){
      const d=repairEntities?rawIntegrityDecodePunctuation(body):body;
      const fi=rawIntegrityFenceInfo(d);
      if(fi&&fi.ch===inFence.ch&&fi.len>=inFence.len&&/^\s*$/.test(fi.tail)){
        repairedEntities += d===body?0:1; out+=d+eol; inFence=null;
      }else out+=body+eol; /* fenced body stays byte-for-byte */
      continue;
    }
    let line=body;
    if(repairEntities){const d=rawIntegrityDecodePunctuation(line);if(d!==line)repairedEntities++;line=d;}
    if(repairTags){const q=rawIntegrityRepairSemanticTags(line);if(q.changed)repairedTags++;line=q.text;}
    const fi=rawIntegrityFenceInfo(line); if(fi)inFence={ch:fi.ch,len:fi.len};
    out+=line+eol;
  }
  return {text:out,changed:out!==source,stats,repairedEntities,repairedTags};
}
export function rawIntegrityIsBuiltin(file){
  if(!file)return false;
  try{return typeof isBuiltinFile==='function'&&isBuiltinFile(file);}catch(_){return false;}
}
function rawIntegrityRepairForFileBase(file,text){
  const source=String(text==null?'':text);
  /* CP142: Current built-in documents are generated from this HTML and are not
     legacy persisted data. They can intentionally describe strings such as
     `&#91;` or `<strong>`; migration repair must never rewrite those examples. */
  if(rawIntegrityIsBuiltin(file))return {text:source,changed:false,stats:null,repairedEntities:0,repairedTags:0,skipped:'builtin'};
  /* 1.3.0: app startup can mount restored files before later compatibility
     scripts load. Unmarked user Markdown must already be exact at this base
     boundary; legacy repair is an explicit action via rawIntegrityRepair(). */
  return {text:source,changed:false,stats:null,repairedEntities:0,repairedTags:0,skipped:'explicit-repair-only'};
}
export function rawIntegrityNotify(file,report){
  if(rawIntegrityIsBuiltin(file)||!report||!report.changed)return;
  const key=String(file&&file.id||'active'); if(rawIntegrityNotified.has(key))return;
  rawIntegrityNotified.add(key);
  setTimeout(()=>{if(typeof toast==='function')toast(typeof TT==='function'
    ? TT('已修復舊版造成的 Markdown 符號／格式原始碼污染。','Repaired legacy Markdown entity and formatting-source corruption.')
    : '已修復舊版造成的 Markdown 原始碼污染。');},0);
}
export function cp130LegacyRepairForFile(file,text){
  const source=String(text==null?'':text);
  if(rawIntegrityIsBuiltin(file))return {text:source,changed:false,skipped:'builtin'};
  const p=cp162DProtectHtmlBlocks(source),l=cp130ProtectLiteralSource(p.text),r=rawIntegrityRepair(l.text),restored=p.restore(l.restore(r.text));
  return {...r,text:restored,changed:restored!==source,protectedHtmlBlocks:p.kept.length,protectedLiteralSpans:l.count};
}
export function rawIntegrityRepairForFile(file,text){
  const source=String(text==null?'':text);
  return {text:source,changed:false,stats:null,repairedEntities:0,repairedTags:0,skipped:'preserve-source'};
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP137_RAW_INTEGRITY__={stats:rawIntegrityStats,repair:rawIntegrityRepair,repairForFile:rawIntegrityRepairForFile,repairLegacyForFile:cp130LegacyRepairForFile,decode:rawIntegrityDecodePunctuation};
}
