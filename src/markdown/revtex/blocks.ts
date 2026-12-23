/* 讀懂 revtex-* 區塊：作者、書目、引用編號。 */
import { escapeHtml } from '../../core/settings-rules.ts';
import { settings } from '../../core/state.ts';
import { splitToBlocks } from '../block-split.ts';
import { markdownFenceClose, markdownFenceOpen } from '../code-highlight.ts';
import { inlineMDBase } from '../inline-render.ts';
import { isRevtexTheme } from './options.ts';

export function revtexFence(raw){
  const lines=String(raw||'').split('\n'),fo=markdownFenceOpen(lines[0]||'');
  if(!fo||!/^revtex(?:-|$)/i.test(fo.lang))return null;
  const closed=markdownFenceClose(lines[lines.length-1]||'',fo);
  return {lang:fo.lang.toLowerCase(),body:lines.slice(1,closed?-1:undefined).join('\n')};
}
export function revtexFieldKey(k){
  const raw=String(k||'').trim().toLowerCase().replace(/[ _]+/g,'-');
  const aliases={'標題':'title','短標題':'short-title','預印本':'preprint','作者':'author','單位':'affiliation','機構':'affiliation','日期':'date','關鍵字':'keywords','參考文獻':'bibliography','參考文獻樣式':'bibliography-style','通訊作者':'email','合作團隊':'collaboration'};
  return aliases[String(k||'').trim()]||raw;
}
export function revtexParseFrontmatter(body){
  const m={title:'',shortTitle:'',preprints:[],authors:[],affiliations:[],collaborations:[],date:'',keywords:'',pacs:'',bibliography:'',bibliographyStyle:'',received:'',revised:'',accepted:'',published:''};
  let author=null,last=null;
  const scalar={title:'title','short-title':'shortTitle',date:'date',keywords:'keywords',pacs:'pacs',bibliography:'bibliography','bibliography-style':'bibliographyStyle',received:'received',revised:'revised',accepted:'accepted',published:'published'};
  String(body||'').split('\n').forEach(line=>{
    if(/^\s*(?:#|%|\/\/)/.test(line)||!line.trim())return;
    const cm=line.match(/^\s{2,}(.+)$/);
    if(cm&&last){last.obj[last.key]=(last.obj[last.key]?last.obj[last.key]+' ':'')+cm[1].trim();return;}
    const x=line.match(/^\s*([^:：]+)\s*[:：]\s*(.*)$/);if(!x)return;
    const k=revtexFieldKey(x[1]),v=x[2].trim();last=null;
    if(k==='author'){author={name:v,email:'',orcid:'',homepage:'',thanks:'',altaffiliation:'',affiliations:[]};m.authors.push(author);last={obj:author,key:'name'};return;}
    if(k==='affiliation'){
      if(author){author.affiliations.push(v);last={obj:author.affiliations,key:author.affiliations.length-1};}
      else {m.affiliations.push(v);last={obj:m.affiliations,key:m.affiliations.length-1};}
      return;
    }
    if(k==='preprint'){m.preprints.push(v);return;}
    if(k==='collaboration'){m.collaborations.push(v);return;}
    if(author&&['email','orcid','homepage','thanks','altaffiliation'].includes(k)){author[k]=v;last={obj:author,key:k};return;}
    if(scalar[k]){m[scalar[k]]=v;last={obj:m,key:scalar[k]};}
  });
  return m;
}
export function revtexBibEntries(body){
  const out=[];let current=null;
  String(body||'').split('\n').forEach(line=>{
    const m=line.match(/^\s*(?:\[@?([A-Za-z0-9_.:+-]+)\]|([A-Za-z0-9_.:+-]+))\s*:\s*(.*)$/);
    if(m){current={key:m[1]||m[2],text:m[3].trim()};out.push(current);}
    else if(current&&/^\s{2,}\S/.test(line))current.text+=' '+line.trim();
  });
  return out;
}
export let revtexCitationIndex=new Map(),revtexCurrentBib=[];
export function revtexPrimeDocument(md){
  revtexCitationIndex=new Map();revtexCurrentBib=[];
  splitToBlocks(String(md||'')).forEach(raw=>{const f=revtexFence(raw);if(f&&f.lang==='revtex-bibliography')revtexCurrentBib.push(...revtexBibEntries(f.body));});
  revtexCurrentBib.forEach((x,i)=>revtexCitationIndex.set(x.key,i+1));
}
export function revtexCitationKeys(raw){
  return String(raw||'').match(/-?@([A-Za-z0-9_.:+-]+)/g)?.map(x=>x.replace(/^-?@/,''))||[];
}
export function revtexAuthorYearLabel(key){
  const entry=revtexCurrentBib.find(x=>x.key===key),text=entry?entry.text:key;
  const year=(text.match(/(?:19|20)\d{2}[a-z]?/i)||['n.d.'])[0];
  let author=text.split(/[,.]/)[0].trim()||key;author=author.split(/\s+/).slice(-1)[0]||author;
  return author+', '+year;
}
export function revtexCitationHTML(raw){
  const keys=revtexCitationKeys(raw);if(!keys.length)return escapeHtml(raw);
  const authorYear=settings.revtexCitation==='author-year';
  const labels=keys.map(key=>{
    if(!revtexCitationIndex.has(key))revtexCitationIndex.set(key,revtexCitationIndex.size+1);
    const label=authorYear?revtexAuthorYearLabel(key):String(revtexCitationIndex.get(key));
    return '<a class="revtex-citelink" data-ref="'+escapeHtml(key)+'" href="#revtex-ref-'+escapeHtml(key)+'">'+escapeHtml(label)+'</a>';
  });
  return '<span class="revtex-cite">'+(authorYear?'(':'[')+labels.join(authorYear?'; ':', ')+(authorYear?')':']')+'</span>';
}

export function inlineMDLayer1(src){
  if(!isRevtexTheme())return inlineMDBase(src);
  const stash=[];
  const masked=String(src||'').replace(/\[((?:-?@[A-Za-z0-9_.:+-]+)(?:\s*[;,]\s*-?@[A-Za-z0-9_.:+-]+)*)\]/g,(m,inner)=>'\uE420'+(stash.push(inner)-1)+'\uE421');
  let html=inlineMDBase(masked);
  html=html.replace(/\uE420(\d+)\uE421/g,(_,i)=>revtexCitationHTML(stash[+i]||''));
  return html;
}
