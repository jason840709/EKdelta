/* 把 revtex-* 區塊畫成 HTML。 */
import { TT, isEN } from '../../core/i18n.ts';
import { escapeHtml } from '../../core/settings-rules.ts';
import { settings } from '../../core/state.ts';
import { renderBlockHTMLBase } from '../block-render.ts';
import { splitToBlocks } from '../block-split.ts';
import { Markdown } from '../engine.ts';
import { setMathSeq, setStyleSeq } from '../math-render.ts';
import { revtexBibEntries, revtexFence, revtexParseFrontmatter } from './blocks.ts';
import { isRevtexTheme, revtexClassOptions } from './options.ts';

/* CP168 — official REVTeX PDF two-round calibration. */

export let cp168Frontmatter=null;
function cp168DateText(s){const v=String(s||'').trim();return v?(/^\(?Dated\s*:/i.test(v)?v:'(Dated: '+v+')'):'';}
function cp168AuthorMark(i){return settings.revtexSociety==='aps'?'*':String.fromCharCode(97+i)+')';}
function cp168InlineAuthorMark(i){return settings.revtexSociety==='aps'?'*':String.fromCharCode(97+i)+')';}

export function revtexRenderFrontmatter(body){
  const m=revtexParseFrontmatter(body),e=escapeHtml;window.__cp168Frontmatter=m;
  const globalAff=m.affiliations.filter(Boolean);
  let groups='';
  if(settings.revtexAddress==='superscriptaddress'){
    const all=[];m.authors.forEach(a=>a.affiliations.forEach(x=>{if(x&&!all.includes(x))all.push(x);}));globalAff.forEach(x=>{if(x&&!all.includes(x))all.push(x);});
    groups='<div class="revtex-author-groups"><div class="revtex-author-line">'+m.authors.map((a,i)=>{const ids=(a.affiliations.length?a.affiliations:globalAff).map(x=>all.indexOf(x)+1).filter(x=>x>0).join(',');return '<span class="revtex-author-name">'+Markdown.inlineMD(a.name||'')+(ids?'<sup>'+ids+'</sup>':'')+(a.email?'<sup>'+cp168InlineAuthorMark(i)+'</sup>':'')+'</span>';}).join(', ')+'</div><div class="revtex-affiliations">'+all.map((x,i)=>'<div class="revtex-affiliation"><sup>'+(i+1)+'</sup>'+Markdown.inlineMD(x)+'</div>').join('')+'</div></div>';
  }else{
    groups='<div class="revtex-author-groups">'+m.authors.map((a,i)=>{const aff=(a.affiliations.length?a.affiliations:globalAff);return '<div class="revtex-author-group"><div class="revtex-author-name">'+Markdown.inlineMD(a.name||'')+(a.email?'<sup>'+cp168InlineAuthorMark(i)+'</sup>':'')+'</div>'+aff.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>';}).join('')+'</div>';
  }
  const notes=m.authors.map((a,i)=>a.email?'<div class="revtex-author-note"><sup>'+cp168AuthorMark(i)+'</sup> '+(settings.revtexSociety==='aps'?'':'Electronic mail: ')+e(a.email)+'</div>':'').join('');
  return '<section class="revtex-frontmatter" contenteditable="false">'+
    (m.preprints.length?'<div class="revtex-preprint">'+m.preprints.map(e).join('<br>')+'</div>':'<div class="revtex-preprint"></div>')+
    '<div class="revtex-title">'+Markdown.inlineMD(m.title||'Untitled manuscript')+'</div>'+groups+
    (m.collaborations.length?'<div class="revtex-affiliations">'+m.collaborations.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>':'')+
    (m.date?'<div class="revtex-date">'+Markdown.inlineMD(cp168DateText(m.date))+'</div>':'')+
    (notes?'<div class="revtex-author-notes">'+notes+'</div>':'')+
    '<div class="revtex-classline">\\documentclass['+e(revtexClassOptions().join(','))+']{revtex4-2}</div></section>';
}

function rvxTodayLabel(){
  try{return new Intl.DateTimeFormat(isEN()?'en-US':'zh-TW',{year:'numeric',month:'long',day:'numeric'}).format(new Date());}
  catch(_){return new Date().toISOString().slice(0,10);}
}
function revtexRenderFrontmatterLayer1(body){
  const m=revtexParseFrontmatter(body),e=escapeHtml;
  const authors=m.authors.map(a=>'<span class="revtex-author">'+Markdown.inlineMD(a.name||'')+(a.email?'<sup class="revtex-corresponding" title="'+e(a.email)+'">*</sup>':'')+'</span>').join('');
  const aff=[];m.authors.forEach(a=>a.affiliations.forEach(x=>{if(x&&!aff.includes(x))aff.push(x);}));m.affiliations.forEach(x=>{if(x&&!aff.includes(x))aff.push(x);});
  const pre=m.preprints.length&&settings.revtexPreprintNumbers?'<div class="revtex-preprint">'+m.preprints.map(e).join('<br>')+'</div>':'<div class="revtex-preprint"></div>';
  const date=/^(?:\\today|today)$/i.test(String(m.date||'').trim())?rvxTodayLabel():m.date;
  return '<section class="revtex-frontmatter" contenteditable="false">'+pre+
    '<div class="revtex-title">'+Markdown.inlineMD(m.title||TT('未填寫論文標題','Untitled manuscript'))+'</div>'+
    (authors?'<div class="revtex-authors">'+authors+'</div>':'')+
    (aff.length?'<div class="revtex-affiliations">'+aff.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>':'')+
    (m.collaborations.length?'<div class="revtex-affiliations">'+m.collaborations.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>':'')+
    (date?'<div class="revtex-date">'+Markdown.inlineMD(date)+'</div>':'')+'</section>';
}
export function renderBlockHTMLLayer2(src){
  if(isRevtexTheme()&&/^\s*<!--[\s\S]*?-->\s*$/.test(String(src||'')))return '<span class="revtex-hidden-control" hidden></span>';
  return renderBlockHTMLLayer1(src);
}
export function revtexRenderInner(body){
  return splitToBlocks(String(body||'')).map(raw=>'<div class="revtex-inner-block">'+renderBlockHTMLBase(raw)+'</div>').join('');
}
function revtexRenderFrontmatterBase(body){
  const m=revtexParseFrontmatter(body),e=escapeHtml;
  const authors=m.authors.map(a=>'<span class="revtex-author">'+Markdown.inlineMD(a.name||'')+(a.email?'<sup class="revtex-corresponding" title="'+e(a.email)+'">*</sup>':'')+'</span>').join('');
  const aff=[];m.authors.forEach(a=>a.affiliations.forEach(x=>{if(x&&!aff.includes(x))aff.push(x);}));m.affiliations.forEach(x=>{if(x&&!aff.includes(x))aff.push(x);});
  const pre=m.preprints.length?'<div class="revtex-preprint">'+m.preprints.map(e).join('<br>')+'</div>':'<div class="revtex-preprint"></div>';
  const note=settings.revtexMode==='reprint'?'<span class="revtex-reprint-note">'+TT('畫面維持穩定的一欄可編輯預覽；匯出的 REVTeX .tex 會依 reprint／twocolumn 產生真正雙欄版面。','The editor keeps a stable one-column preview; the exported REVTeX .tex produces the true reprint/two-column layout.')+'</span>':'';
  return '<section class="revtex-frontmatter" contenteditable="false">'+pre+
    '<div class="revtex-title">'+Markdown.inlineMD(m.title||TT('未填寫論文標題','Untitled manuscript'))+'</div>'+
    (authors?'<div class="revtex-authors">'+authors+'</div>':'')+
    (aff.length?'<div class="revtex-affiliations">'+aff.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>':'')+
    (m.collaborations.length?'<div class="revtex-affiliations">'+m.collaborations.map(x=>'<div class="revtex-affiliation">'+Markdown.inlineMD(x)+'</div>').join('')+'</div>':'')+
    (m.date?'<div class="revtex-date">'+Markdown.inlineMD(m.date)+'</div>':'')+
    '<div class="revtex-classline">\\documentclass['+e(revtexClassOptions().join(','))+']{revtex4-2}</div>'+note+'</section>';
}
export function revtexRenderBibliography(body){
  const entries=revtexBibEntries(body),authorYear=settings.revtexCitation==='author-year';
  return '<ol class="revtex-bibliography'+(authorYear?' author-year':'')+'">'+entries.map((x,i)=>'<li id="revtex-ref-'+escapeHtml(x.key)+'" value="'+(i+1)+'">'+Markdown.inlineMD(x.text)+'</li>').join('')+'</ol>';
}

export function renderBlockHTMLLayer1(src){
  if(isRevtexTheme()){
    setMathSeq(0);setStyleSeq(0);
    const f=revtexFence(src);
    if(f){
      if(f.lang==='revtex-frontmatter')return revtexRenderFrontmatter(f.body);
      if(f.lang==='revtex-abstract')return '<section class="revtex-abstract"><span class="revtex-abstract-title">'+TT('摘要','Abstract')+'</span>'+revtexRenderInner(f.body)+'</section>';
      if(f.lang==='revtex-acknowledgments')return '<section class="revtex-acknowledgments"><span class="revtex-acknowledgments-title">'+TT('致謝。','Acknowledgments.')+'</span> '+revtexRenderInner(f.body)+'</section>';
      if(f.lang==='revtex-wide')return '<section class="revtex-wide">'+revtexRenderInner(f.body)+'</section>';
      if(f.lang==='revtex-appendix')return '<div class="revtex-appendix-marker" aria-hidden="true"></div>';
      if(f.lang==='revtex-bibliography')return revtexRenderBibliography(f.body);
    }
    const cap=String(src||'').match(/^\s*\*\*\s*Table(?:\s+[A-Za-z0-9.\-]+)?\s*[:：]\s*\*\*\s*([\s\S]*)$/i);
    if(cap)return '<p class="revtex-table-caption">'+Markdown.inlineMD(cap[1])+'</p>';
    const ref=String(src||'').match(/^\s*\[@?([A-Za-z0-9_.:+-]+)\]\s*:\s*([\s\S]+)$/);
    if(ref)return '<p class="md-p revtex-ref" id="revtex-ref-'+escapeHtml(ref[1])+'">'+Markdown.inlineMD(ref[2])+'</p>';
  }
  return renderBlockHTMLBase(src);
}
