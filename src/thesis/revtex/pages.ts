/* 舊版期刊畫面的分頁排版。 */
import { peIndex } from '../../core/edit-state.ts';
import { TT } from '../../core/i18n.ts';
import { Journal } from '../../core/services/journal.ts';
import { Workbench } from '../../core/services/workbench.ts';
import { escapeHtml } from '../../core/settings-rules.ts';
import { blocks, editor, settings } from '../../core/state.ts';
import { Editing } from '../../core/services/editing.ts';
import { paperClientPoint, visibleToRaw } from '../../editor/rendered-mapping.ts';
import { forgetLayout } from '../../layout/layout-memo.ts';
import {
  cp168OfficialProfile,
  paperCssPageSize,
  paperPageHeightMM,
  paperPageWidthMM,
} from '../../layout/page-size.ts';
import {
  isRevtexTheme,
  normalizeRevtexSettings,
  revtexEffectiveColumns,
  revtexEffectiveSides,
  revtexModeFontSize,
  revtexPaperSizeMM,
} from '../../markdown/revtex/options.ts';
import { persist } from '../../storage/workspace.ts';
import { paginatePaperBase } from '../paginate.ts';

/* CP165-INLINE-REVTeX-TRUE-WYSIWYG */
/* ============================================================
   CP165 — real page-by-page REVTeX WYSIWYG, including twocolumn.
   Canonical Markdown remains blocks[]; this is a reversible visual/editing projection.
   ============================================================ */

export let rvxLayoutTimer=0,rvxLayoutBusy=false,rvxLastPageCount=0;

function rvxEnsureHost(){
  let host=document.getElementById('revtex-wysiwyg');
  if(host)return host;
  host=document.createElement('section');host.id='revtex-wysiwyg';host.setAttribute('aria-label',TT('REVTeX 所見即所得頁面','REVTeX WYSIWYG pages'));
  host.innerHTML='<div class="rvx-live-toolbar" contenteditable="false"><span class="rvx-live-status">'+TT('逐頁所見即所得','Page WYSIWYG')+'</span><button type="button" data-rvx-live-layout="one">'+TT('單欄','One column')+'</button><button type="button" data-rvx-live-layout="two">'+TT('雙欄','Two columns')+'</button><button type="button" data-rvx-live-settings>'+TT('版面設定','Layout settings')+'</button><span class="rvx-live-layout"></span></div><div class="rvx-live-pages"></div>';
  const scale=document.getElementById('view-scale');scale.insertBefore(host,editor);
  host.addEventListener('click',e=>{
    const layout=(e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('[data-rvx-live-layout]');
    if(layout){
      const two=(layout as HTMLElement).dataset.rvxLiveLayout==='two';
      /* CP168R1: this toolbar is a column-count shortcut only.  It must not
         silently rewrite the REVTeX document mode or any independent class
         option.  Preprint/reprint remains an explicit Layout Settings choice. */
      settings.revtexColumns=two?'twocolumn':'onecolumn';
      normalizeRevtexSettings();revtexApplyThemeProfile();persist();rvxScheduleLayout(true);return;
    }
    if((e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('[data-rvx-live-settings]')){settings.prefsTab='revtex';Workbench.showPrefs();return;}
    if((e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('a')&&(e.metaKey||e.ctrlKey))return;
    const unit=(e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('[data-rvx-source-index]');if(!unit||settings.srcmode)return;
    const i=+(unit as HTMLElement).dataset.rvxSourceIndex;if(!(i>=0&&i<blocks.length))return;
    const sel=getSelection();if(sel&&!sel.isCollapsed)return;
    let off=0;
    try{
      const cp=paperClientPoint(e.clientX,e.clientY);
      if(cp&&unit.contains(cp.node)){const r=document.createRange();r.selectNodeContents(unit);r.setEnd(cp.node,cp.off);off=visibleToRaw(blocks[i]||'',r.toString().length);}
    }catch(_){off=0;}
    e.preventDefault();e.stopPropagation();Editing.openPaperEdit(i,off);
  });
  return host;
}
function rvxCleanClone(node,index){
  const clone=node.cloneNode(true);clone.removeAttribute('id');clone.classList.remove('pe-target','cp162-source-shadow');clone.classList.add('rvx-live-block');clone.dataset.rvxSourceIndex=String(index);clone.removeAttribute('contenteditable');
  clone.querySelectorAll('[id]').forEach(x=>x.removeAttribute('id'));clone.querySelectorAll('[contenteditable]').forEach(x=>x.removeAttribute('contenteditable'));
  clone.querySelectorAll('[data-ppush],[data-pstrut]').forEach(x=>{x.style.paddingTop='';delete x.dataset.ppush;delete x.dataset.ppushPx;if(x.hasAttribute('data-pstrut'))x.remove();});
  clone.style.paddingTop='';clone.style.clipPath='';clone.style.webkitClipPath='';return clone;
}

function cp168RvxPtToMm(v){return Number(v)*25.4/72;}
function cp168RvxPagePt(){return {w:paperPageWidthMM()/25.4*72,h:paperPageHeightMM()/25.4*72};}
function cp168RvxProfile(){
  const page=cp168RvxPagePt(),soc=String(settings.revtexSociety||'aps'),mode=String(settings.revtexMode||'reprint'),size=revtexModeFontSize(),pre=!['reprint','galley'].includes(mode);
  let textWidth,textHeight,columnSep,left,top,fontPt,leadingPt;
  if(soc==='sor'&&String(settings.revtexJournal||'')==='jor'){textWidth=396;textHeight=642;columnSep=10;left=100;top=92;fontPt=10;leadingPt=11.5;}
  else if(pre){textWidth=468;textHeight=665.5;columnSep=10;left=72;top=72;if(size==='12pt'){fontPt=12;leadingPt=14;}else if(size==='11pt'){fontPt=10.95;leadingPt=13.6;}else{fontPt=10;leadingPt=12;}}
  else{textWidth=510;textHeight=672;columnSep=18;left=52;top=52;fontPt=10;leadingPt=(soc==='aip'||soc==='aapm'||soc==='sor')?11.5:12;}
  const right=Math.max(18,page.w-left-textWidth),bottom=Math.max(18,page.h-top-textHeight);
  return {pageW:page.w,pageH:page.h,textWidth,textHeight,columnSep,left,right,top,bottom,fontPt,leadingPt,preprint:pre,society:soc,journal:String(settings.revtexJournal||'')};
}
function cp168RvxRunningMatter(pageNo){
  const p=cp168RvxProfile(),head=document.createElement('div');head.className='rvx-running-head';
  if(p.preprint){head.classList.add('bottom');head.innerHTML='<span>'+pageNo+'</span>';return head;}
  if(pageNo===1){head.classList.add('hidden');return head;}
  const m=window.__cp168Frontmatter||{},short=m.shortTitle||'';
  if(p.society==='aps')head.innerHTML=pageNo%2===0?'<span>'+pageNo+'</span><span></span>':'<span></span><span>'+pageNo+'</span>';
  else head.innerHTML='<span>'+escapeHtml(short)+'</span><span>'+pageNo+'</span>';
  return head;
}

function rvxUnits(){
  const front=[],abstracts=[],normal=[];
  [...editor.children].forEach((node,index)=>{
    if((node as HTMLElement).style.display==='none'||node.querySelector('.revtex-hidden-control'))return;
    const clone=rvxCleanClone(node,index);if(!String(clone.innerText||'').trim()&&!clone.querySelector('table,figure,.md-math-block,.revtex-frontmatter,.revtex-abstract,.revtex-wide,.revtex-bibliography'))clone.classList.add('rvx-blank-unit');
    if(clone.querySelector('.revtex-frontmatter')){front.push(clone);return;}
    if(clone.querySelector('.revtex-abstract')){abstracts.push(clone);return;}
    const cap=clone.querySelector(':scope > .revtex-table-caption, .revtex-table-caption');
    const mdCap=!cap&&/^\s*(?:TABLE|Table)\s+[IVXLCDM0-9]+\s*\./.test((clone.innerText||'').trim())?clone.querySelector('p.md-p'):null;
    if((cap||mdCap)&&normal.length){let j=normal.length-1;while(j>=0&&!String(normal[j].node.innerText||'').trim()&&!normal[j].node.querySelector('table,figure,.md-math-block'))j--;const prev=j>=0?normal[j]:null,tbl=prev&&prev.node.querySelector('table.md-table');if(tbl){normal.splice(j,normal.length-j);const wrap=document.createElement('div');wrap.className='rvx-live-block rvx-table-group';wrap.dataset.rvxSourceIndex=String(prev.index);const caption=clone;if(mdCap)caption.classList.add('revtex-table-caption-wrap');wrap.appendChild(caption);wrap.appendChild(prev.node);normal.push({node:wrap,wide:false,float:true,index:prev.index});return;}}
    const bib=clone.querySelector(':scope > .revtex-bibliography, .revtex-bibliography');
    if(bib&&bib.children.length>1){[...bib.children].forEach((li,k)=>{const wrap=document.createElement('div');wrap.className='rvx-live-block rvx-bib-fragment';wrap.dataset.rvxSourceIndex=String(index);const ol=bib.cloneNode(false);ol.start=(+li.getAttribute('value')||k+1);ol.appendChild(li.cloneNode(true));wrap.appendChild(ol);normal.push({node:wrap,wide:false,index});});return;}
    normal.push({node:clone,wide:!!clone.querySelector('.revtex-wide'),index});
  });
  return {front,abstracts,normal};
}
function rvxPagePadding(pageNo){const p=cp168RvxProfile();return {top:cp168RvxPtToMm(p.top),bottom:cp168RvxPtToMm(p.bottom),left:cp168RvxPtToMm(p.left),right:cp168RvxPtToMm(p.right)};}
function rvxCreateColumnSegment(page,cols,height){
  const columns=document.createElement('div');columns.className='rvx-live-columns rvx-segment';columns.style.setProperty('--rvx-cols',String(cols));if(height!=null)columns.style.height=Math.max(0,height)+'px';for(let i=0;i<cols;i++)columns.appendChild(document.createElement('div')).className='rvx-live-column';page.querySelector('.rvx-live-content').appendChild(columns);return columns;
}
function rvxCreatePage(pages,pageNo,cols){
  const pad=rvxPagePadding(pageNo),p=cp168RvxProfile(),page=document.createElement('article');
  page.className=['rvx-live-page',pageNo%2?'odd':'even',revtexEffectiveSides(),settings.revtexLineNumbers?'linenumbers':'',settings.revtexDraft?'draft':''].filter(Boolean).join(' ');
  page.dataset.page=String(pageNo);page.style.setProperty('--rvx-cols',String(cols));page.style.setProperty('--rvx-pad-top',pad.top+'mm');page.style.setProperty('--rvx-pad-bottom',pad.bottom+'mm');page.style.setProperty('--rvx-pad-left',pad.left+'mm');page.style.setProperty('--rvx-pad-right',pad.right+'mm');page.style.setProperty('--rvx-column-gap',cp168RvxPtToMm(p.columnSep)+'mm');page.style.setProperty('--revtex-body-pt',p.fontPt+'pt');page.style.setProperty('--revtex-leading',p.leadingPt+'pt');
  page.innerHTML='<div class="rvx-live-content"><div class="rvx-live-full"></div></div>';page.appendChild(cp168RvxRunningMatter(pageNo));
  pages.appendChild(page);const columns=rvxCreateColumnSegment(page,cols,null);rvxResizeColumns(page);return {page,full:page.querySelector('.rvx-live-full'),columnHost:columns,columns:[...columns.children],col:0};
}
function rvxResizeColumns(stateOrPage){
  const page=stateOrPage.page||stateOrPage,content=page.querySelector('.rvx-live-content'),full=page.querySelector('.rvx-live-full'),segments=[...page.querySelectorAll(':scope .rvx-live-columns')];if(!segments.length)return;
  const fixed=segments.slice(0,-1).reduce((a,x)=>a+x.getBoundingClientRect().height,0),wide=[...content.children].filter(x=>x.classList&&x.classList.contains('rvx-live-wide-break')).reduce((a,x)=>a+x.getBoundingClientRect().height,0);const h=Math.max(0,content.clientHeight-full.getBoundingClientRect().height-fixed-wide-(full.childElementCount?16:4));segments[segments.length-1].style.height=h+'px';
}
function rvxColumnFits(col){return col.scrollHeight<=col.clientHeight+1.2;}
function rvxPlaceUnit(state,unit,pages,cols){
  const node=unit.node;
  if(unit.wide&&cols===2){
    const used=state.columns.some(c=>c.childElementCount);
    if(used){
      const content=state.page.querySelector('.rvx-live-content'),full=state.full,segment=state.columnHost||state.columns[0].parentElement;const entries=[];state.columns.forEach(c=>[...c.children].forEach(n=>{const cs=getComputedStyle(n);entries.push({n,h:n.getBoundingClientRect().height+(parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0)});}));const total=entries.reduce((a,x)=>a+x.h,0),target=total/Math.max(1,cols);state.columns.forEach(c=>c.replaceChildren());let ci=0,acc=0;entries.forEach((x,k)=>{if(ci<cols-1&&acc>=target&&k>0){ci++;acc=0;}state.columns[ci].appendChild(x.n);acc+=x.h;});const usedH=Math.max(...state.columns.map(c=>{const cr=c.getBoundingClientRect();let last=[...c.children].reverse().find(n=>String(n.innerText||'').trim()||n.querySelector('table,figure,.md-math-block,.revtex-wide'));if(!last)return 0;const lr=last.getBoundingClientRect();return Math.max(0,lr.bottom-cr.top);}),0);segment.style.height=usedH+'px';const wide=document.createElement('div');wide.className='rvx-live-wide-break';wide.appendChild(node);content.appendChild(wide);const remain=content.clientHeight-full.getBoundingClientRect().height-usedH-wide.getBoundingClientRect().height-22;
      if(remain>=80){const next=rvxCreateColumnSegment(state.page,cols,remain);return {page:state.page,full,columns:[...next.children],columnHost:next,col:0};}
      if(remain>=0)return rvxCreatePage(pages,+state.page.dataset.page+1,cols);
      wide.remove();segment.style.height='';rvxResizeColumns(state.page);state=rvxCreatePage(pages,+state.page.dataset.page+1,cols);
    }
    state.full.appendChild(node);rvxResizeColumns(state);state.col=0;
    if(state.columns[0].clientHeight<70)state=rvxCreatePage(pages,+state.page.dataset.page+1,cols);
    return state;
  }
  for(let attempts=0;attempts<cols+3;attempts++){
    const col=state.columns[state.col];col.appendChild(node);
    if(rvxColumnFits(col))return state;
    col.removeChild(node);state.col++;
    if(state.col>=cols)state=rvxCreatePage(pages,+state.page.dataset.page+1,cols);
  }
  const col=state.columns[state.col];node.classList.add('rvx-flow-overflow');col.appendChild(node);
  if(!rvxColumnFits(col)){const warn=document.createElement('div');warn.className='rvx-live-overflow-note';warn.textContent=TT('此區塊高於單一欄位；請縮短內容、拆段，或改用跨欄區塊。','This block is taller than one column; shorten it, split it, or use a wide block.');col.appendChild(warn);}
  return state;
}
function rvxUpdateToolbar(host,pagesCount){
  const cols=revtexEffectiveColumns(),bar=host.querySelector('.rvx-live-layout');if(bar)bar.textContent=settings.revtexSociety.toUpperCase()+' · '+settings.revtexJournal.toUpperCase()+' · '+(cols===2?'twocolumn':'onecolumn')+' · '+pagesCount+' '+TT('頁','pages');
  host.querySelectorAll('[data-rvx-live-layout]').forEach(b=>b.classList.toggle('selected',(b.dataset.rvxLiveLayout==='two')===(cols===2)));
}
export function rvxRenderPages(){
  try{const __s=Journal&&Journal.callHook('suppressRvxLayout');if(__s&&__s.handled&&__s.value===true)return rvxLastPageCount;}catch(__e){}
  if(!isRevtexTheme()||settings.srcmode){const h=document.getElementById('revtex-wysiwyg');if(h)h.style.display='none';return 0;}
  if(rvxLayoutBusy)return rvxLastPageCount;rvxLayoutBusy=true;
  try{
    const host=rvxEnsureHost();host.style.display='block';const pages=host.querySelector('.rvx-live-pages');pages.innerHTML='';
    const w=paperPageWidthMM(),h=paperPageHeightMM(),p=cp168RvxProfile();document.body.style.setProperty('--revtex-page-width',w+'mm');document.body.style.setProperty('--revtex-page-height',h+'mm');document.body.style.setProperty('--revtex-font','"STIX","STIXGeneral","Times New Roman",Times,serif');document.body.style.setProperty('--revtex-body-pt',p.fontPt+'pt');document.body.style.setProperty('--revtex-leading',p.leadingPt+'pt');host.style.width=w+'mm';
    const {front,abstracts,normal}=rvxUnits(),cols=revtexEffectiveColumns(),soc=String(settings.revtexSociety||'aps');let state=rvxCreatePage(pages,1,cols);if(p.preprint)state.page.classList.add('rvx-front-page');front.forEach(n=>state.full.appendChild(n));
    let notes=[...state.full.querySelectorAll('.revtex-author-notes')];notes.forEach(n=>n.remove());
    if(p.preprint){
      const apsSeparate=soc==='aps'&&!settings.revtexTitlePage;
      if(!apsSeparate)abstracts.forEach(n=>state.full.appendChild(n));
      if(!apsSeparate)notes.forEach(n=>state.page.appendChild(n));
      rvxResizeColumns(state);state=rvxCreatePage(pages,2,cols);
      if(apsSeparate){abstracts.forEach(n=>state.full.appendChild(n));notes.forEach(n=>state.page.appendChild(n));rvxResizeColumns(state);}
    }else{abstracts.forEach(n=>state.full.appendChild(n));notes.forEach(n=>state.page.appendChild(n));rvxResizeColumns(state);if(state.columns[0].clientHeight<90)state=rvxCreatePage(pages,2,cols);}
    const floats=normal.filter(x=>x.float),flow=normal.filter(x=>!x.float);if(p.preprint){let flushed=false;flow.forEach(unit=>{if(unit.wide&&!flushed){floats.forEach(f=>{state=rvxPlaceUnit(state,f,pages,cols);});flushed=true;}state=rvxPlaceUnit(state,unit,pages,cols);});if(!flushed)floats.forEach(f=>{state=rvxPlaceUnit(state,f,pages,cols);});}else{flow.forEach(unit=>{state=rvxPlaceUnit(state,unit,pages,cols);});floats.forEach(f=>{state=rvxPlaceUnit(state,f,pages,cols);});}
    rvxLastPageCount=pages.children.length||1;rvxUpdateToolbar(host,rvxLastPageCount);host.querySelectorAll('.rvx-edit-target').forEach(x=>x.classList.remove('rvx-edit-target'));if(peIndex>=0)host.querySelector('[data-rvx-source-index="'+peIndex+'"]')?.classList.add('rvx-edit-target');const pb=document.getElementById('paper-bg');if(pb){pb.innerHTML='';pb.style.display='none';}editor.style.minHeight='';return rvxLastPageCount;
  }finally{rvxLayoutBusy=false;}
}
export function rvxScheduleLayout(immediate=false){clearTimeout(rvxLayoutTimer);rvxLayoutTimer=setTimeout(()=>{try{rvxRenderPages();}catch(e){console.error('CP165 REVTeX WYSIWYG layout',e);}},immediate?0:90);}

export function paginatePaper(){forgetLayout();if(isRevtexTheme())return rvxRenderPages();return paginatePaperBase();}
export function revtexApplyThemeProfileLayer1(){const r=revtexApplyThemeProfileBase();const b=document.body,on=isRevtexTheme();b.classList.toggle('revtex-two-column',on&&revtexEffectiveColumns()===2);b.classList.toggle('revtex-one-column',on&&revtexEffectiveColumns()===1);if(on)rvxScheduleLayout();else{const h=document.getElementById('revtex-wysiwyg');if(h)h.style.display='none';}return r;}

export function revtexApplyThemeProfile(){
  const r=revtexApplyThemeProfileLayer1(),b=document.body,on=isRevtexTheme();
  ['rvx-society-aps','rvx-society-aip','rvx-society-aapm','rvx-society-sor','rvx-journal-prl','rvx-mode-preprint','rvx-mode-reprint','rvx-titlepage'].forEach(c=>b.classList.remove(c));
  if(on){b.classList.add('rvx-society-'+String(settings.revtexSociety||'aps'));if(settings.revtexJournal==='prl')b.classList.add('rvx-journal-prl');b.classList.add(['reprint','galley'].includes(String(settings.revtexMode||''))?'rvx-mode-reprint':'rvx-mode-preprint');if(settings.revtexTitlePage)b.classList.add('rvx-titlepage');const p=cp168OfficialProfile();b.style.setProperty('--revtex-font','"STIX","STIXGeneral","Times New Roman",Times,serif');b.style.setProperty('--revtex-body-pt',p.fontPt+'pt');b.style.setProperty('--revtex-leading',p.leadingPt+'pt');}
  return r;
}
export function revtexApplyThemeProfileBase(){
  normalizeRevtexSettings();
  let pageRule=document.getElementById('cp163-revtex-page-rule');
  if(!pageRule){pageRule=document.createElement('style');pageRule.id='cp163-revtex-page-rule';document.head.appendChild(pageRule);}
  const pageCss='@page{size:'+paperCssPageSize()+';margin:0}';if(pageRule.textContent!==pageCss)pageRule.textContent=pageCss;   // 沒變就不寫：改寫 <style> 會讓瀏覽器重查整份文件
  const b=document.body,on=isRevtexTheme();
  ['revtex-thesis','revtex-reprint','revtex-manuscript','revtex-fleqn','revtex-tight','revtex-draft'].forEach(c=>b.classList.remove(c));
  const rvxVars=['--revtex-page-width','--revtex-page-height','--revtex-text-width','--revtex-top-margin','--revtex-bottom-margin','--revtex-font','--revtex-body-pt','--revtex-leading'];
  if(!on){
    rvxVars.forEach(p=>{editor.style.removeProperty(p);b.style.removeProperty(p);});
    return;
  }
  const sz=revtexPaperSizeMM(),w=settings.revtexLandscape?sz[1]:sz[0],h=settings.revtexLandscape?sz[0]:sz[1];
  const marginX=settings.revtexMode==='reprint'?18.5:25.4;
  const font=settings.revtexFont==='palatino'?'Palatino Linotype,Book Antiqua,Palatino,serif':settings.revtexFont==='modern'?'Latin Modern Roman,Computer Modern Serif,serif':'Times New Roman,Times,Georgia,serif';
  const pt=revtexModeFontSize().replace('pt','');
  b.classList.add('revtex-thesis');
  b.classList.toggle('revtex-reprint',settings.revtexMode==='reprint');
  b.classList.toggle('revtex-manuscript',settings.revtexMode==='manuscript');
  b.classList.toggle('revtex-fleqn',!!settings.revtexFleqn);
  b.classList.toggle('revtex-tight',!!settings.revtexTightenLines);
  b.classList.toggle('revtex-draft',!!settings.revtexDraft);
  b.style.setProperty('--revtex-page-width',w+'mm');b.style.setProperty('--revtex-page-height',h+'mm');
  b.style.setProperty('--revtex-text-width',Math.max(90,w-2*marginX)+'mm');
  b.style.setProperty('--revtex-top-margin',(settings.revtexMode==='manuscript'?25.4:19.05)+'mm');
  b.style.setProperty('--revtex-bottom-margin',(settings.revtexMode==='manuscript'?25.4:22.86)+'mm');
  b.style.setProperty('--revtex-font',font);b.style.setProperty('--revtex-body-pt',pt+'pt');
  b.style.setProperty('--revtex-leading',settings.revtexMode==='manuscript'?'1.95':settings.revtexMode==='reprint'?'1.28':'1.62');
}
