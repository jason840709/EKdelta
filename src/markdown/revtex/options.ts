/* REVTeX 的期刊、紙張與類別選項。 */
import { TT } from '../../core/i18n.ts';
import { Journal } from '../../core/services/journal.ts';
import { settings } from '../../core/state.ts';

export function revtexEffectiveColumns(){
  if(String(settings.revtexSociety||'')==='sor' && String(settings.revtexJournal||'')==='jor') return 1;
  return revtexEffectiveColumnsBase();
}

/* ============================================================
   CP163 — REVTeX 4.2 International Paper Mode
   Source of truth: REVTeX 4.2f TDS package (revtex4-2.cls and *.rtx).
   The canonical Markdown remains authoritative; this layer only projects it
   into a REVTeX-oriented preview and a journal-ready .tex document.
   ============================================================ */
export const REVTEX_JOURNALS = Object.freeze({
  aps:Object.freeze([
    ['pra','Physical Review A'],['prb','Physical Review B'],['prc','Physical Review C'],
    ['prd','Physical Review D'],['pre','Physical Review E'],['prl','Physical Review Letters'],
    ['prab','Physical Review Accelerators and Beams'],['prper','Physical Review Physics Education Research'],
    ['rmp','Reviews of Modern Physics'],['prx','Physical Review X'],['prapplied','Physical Review Applied'],
    ['prmaterials','Physical Review Materials'],['prfluids','Physical Review Fluids'],['physrev','Physical Review family']
  ]),
  aip:Object.freeze([
    ['jcp','Journal of Chemical Physics'],['pop','Physics of Plasmas'],['rsi','Review of Scientific Instruments'],
    ['jap','Journal of Applied Physics'],['apl','Applied Physics Letters'],['apm','APL Materials'],
    ['cha','Chaos'],['pof','Physics of Fluids'],['bmf','Biomicrofluidics'],['rse','Journal of Renewable and Sustainable Energy'],
    ['jmp','Journal of Mathematical Physics'],['adv','AIP Advances'],['sd','Structural Dynamics'],
    ['jor','Journal of Rheology'],['cp','Chemical Physics Reviews']
  ]),
  aapm:Object.freeze([['mph','Medical Physics']]),
  sor:Object.freeze([['jor','Journal of Rheology']])
});
export const REVTEX_ENUMS = Object.freeze({
  society:['aps','aip','aapm','sor'],
  mode:['checkin','preprint','reprint','manuscript','galley'],
  address:['groupedaddress','unsortedaddress','runinaddress','superscriptaddress'],
  paper:['letterpaper','a4paper','a5paper','b5paper','legalpaper','executivepaper'],
  fontSize:['auto','10pt','11pt','12pt'], columns:['auto','onecolumn','twocolumn'],
  citation:['numerical','author-year'], sides:['auto','oneside','twoside'],
  bottom:['auto','raggedbottom','flushbottom'], floats:['auto','floats','endfloats'],
  font:['times','palatino','modern']
});
export const REVTEX_DEFAULTS = Object.freeze({
  society:'aps',journal:'prl',mode:'reprint',address:'superscriptaddress',paper:'letterpaper',fontSize:'auto',
  columns:'twocolumn',citation:'numerical',sides:'twoside',bottom:'auto',floats:'auto',font:'times',
  showPacs:false,showKeys:true,longBibliography:true,eprint:true,bibnotes:false,footInBib:false,
  preprintNumbers:true,balanceLastPage:true,tightenLines:false,lengthCheck:false,eqSecNum:false,
  secNumArabic:false,fleqn:false,floatFix:true,lineNumbers:false,draft:false,titlePage:false,
  landscape:false,amsmath:true,amssymb:true,hyperref:true,extraOptions:''
});
export const REVTEX_PAPER_MM = Object.freeze({
  letterpaper:[215.9,279.4],a4paper:[210,297],a5paper:[148,210],b5paper:[176,250],
  legalpaper:[215.9,355.6],executivepaper:[184.15,266.7]
});
export function isRevtexTheme(){ return settings.theme === 'revtex'; }
export function revtexEnum(value, key){
  const list=REVTEX_ENUMS[key]||[];
  return list.includes(value)?value:REVTEX_DEFAULTS[key];
}
export function revtexModeFontSize(){
  const explicit=String(settings.revtexFontSize||'auto').toLowerCase();
  if(explicit!=='auto')return explicit;
  return ['preprint','manuscript','checkin'].includes(String(settings.revtexMode||'reprint').toLowerCase())?'12pt':'10pt';
}
export function revtexLegacyUnsafeLargeTypeGrid(){
  const mode=String(settings.revtexMode||'reprint').toLowerCase();
  const cols=String(settings.revtexColumns||'auto').toLowerCase();
  const size=String(settings.revtexFontSize||'auto').toLowerCase();
  return String(settings.revtexSociety||'aps').toLowerCase()==='aip'
    && mode==='reprint' && String(settings.revtexPaper||'letterpaper').toLowerCase()==='letterpaper'
    && cols!=='onecolumn' && (size==='11pt'||size==='12pt');
}
export function normalizeRevtexSettings(){
  /* 在國際期刊模式中，所有入口（舊偏好設定、版面面板、emitter）共用文件級
     白名單正規化器。isApplying() 是重入護欄：文件模組套用主題時會再次經過
     本函式，該內層只需返回，不可遞迴建立第二次投影。 */
  try{
    const D=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    const intl=Journal&&typeof Journal.isIntlMode==='function'&&Journal.isIntlMode();
    if(D&&intl&&typeof D.normalizeRuntime==='function'){
      if(typeof D.isApplying==='function'&&D.isApplying())return false;
      return !!D.normalizeRuntime(null,{replace:false,reason:'legacy-normalize'}).changed;
    }
  }catch(_){}
  let changed=false;
  const set=(k,v)=>{const prop='revtex'+k[0].toUpperCase()+k.slice(1);if(settings[prop]!==v){settings[prop]=v;changed=true;}};
  set('society',revtexEnum(settings.revtexSociety,'society'));
  const js=REVTEX_JOURNALS[settings.revtexSociety]||REVTEX_JOURNALS.aps;
  const journal=js.some(x=>x[0]===settings.revtexJournal)?settings.revtexJournal:js[0][0];set('journal',journal);
  ['mode','address','paper','fontSize','columns','citation','sides','bottom','floats','font'].forEach(k=>set(k,revtexEnum(settings['revtex'+k[0].toUpperCase()+k.slice(1)],k)));
  Object.keys(REVTEX_DEFAULTS).forEach(k=>{
    if(['society','journal','mode','address','paper','fontSize','columns','citation','sides','bottom','floats','font','extraOptions'].includes(k))return;
    const prop='revtex'+k[0].toUpperCase()+k.slice(1);const v=settings[prop]===undefined?REVTEX_DEFAULTS[k]:!!settings[prop];set(k,v);
  });
  const extra=String(settings.revtexExtraOptions||'').split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^[a-z][a-z0-9-]*$/.test(x));
  set('extraOptions',[...new Set(extra)].join(','));
  return changed;
}
export function revtexClassOptions(){
  normalizeRevtexSettings();
  /* 1.2.6：畫面上顯示的 \documentclass 選項與 main.tex 實際寫的是同一份（18.js classOptions），
     不再兩套各算各的（C 報告 X-01、X-E）。發射器還沒載入的極早期才用下面的舊算法。 */
  try{const K=Journal,E=K&&typeof K.need==='function'?K.need('emit'):null;if(E&&typeof E.classOptions==='function')return E.classOptions(settings);}catch(_){}
  return revtexClassOptionsLegacy();
}
export function revtexClassOptionsLegacy(){
  const o=[settings.revtexSociety,settings.revtexJournal,settings.revtexMode,settings.revtexAddress,settings.revtexPaper];
  const fontSize=String(settings.revtexFontSize||'auto');
  if(fontSize!=='auto'&&!revtexLegacyUnsafeLargeTypeGrid())o.push(fontSize);
  if(settings.revtexColumns!=='auto')o.push(settings.revtexColumns);
  o.push(settings.revtexCitation);
  if(settings.revtexSides!=='auto')o.push(settings.revtexSides);
  if(settings.revtexBottom!=='auto')o.push(settings.revtexBottom);
  if(settings.revtexFloats!=='auto')o.push(settings.revtexFloats);
  const endfloats=String(settings.revtexEndfloats||'inline');
  if(endfloats==='endfloats'||endfloats==='endfloats*')o.push(endfloats);
  if(settings.revtexBottomAlign==='raggedbottom')o.push('raggedbottom');
  if(settings.revtexAltaffilStyle==='letter')o.push('altaffilletter');
  o.push(settings.revtexShowPacs?'showpacs':'noshowpacs');
  o.push(settings.revtexShowKeys?'showkeys':'noshowkeys');
  o.push(settings.revtexPreprintNumbers?'preprintnumbers':'nopreprintnumbers');
  o.push(settings.revtexLongBibliography?'longbibliography':'nolongbibliography');
  o.push(settings.revtexEprint?'eprint':'noeprint');
  o.push(settings.revtexBibnotes?'bibnotes':'nobibnotes');
  o.push(settings.revtexFootInBib?'footinbib':'nofootinbib');
  o.push(settings.revtexBalanceLastPage?'balancelastpage':'nobalancelastpage');
  if(settings.revtexTightenLines)o.push('tightenlines');
  if(settings.revtexLengthCheck)o.push('lengthcheck');
  if(settings.revtexEqSecNum)o.push('eqsecnum');
  if(settings.revtexSecNumArabic)o.push('secnumarabic');
  if(settings.revtexFleqn)o.push('fleqn');
  if(settings.revtexFloatFix)o.push('floatfix');
  if(settings.revtexLineNumbers)o.push('linenumbers');
  if(settings.revtexDraft)o.push('draft'); else o.push('final');
  const titlePage=settings.revtexTitlePage;
  if(titlePage===true||titlePage==='on'||titlePage==='titlepage')o.push('titlepage');
  else if(titlePage==='off'||titlePage==='notitlepage')o.push('notitlepage');
  if(settings.revtexAmsmath)o.push('amsmath');
  if(settings.revtexAmssymb)o.push('amssymb');
  if(settings.revtexLandscape)o.push('landscape');
  String(settings.revtexExtraOptions||'').split(',').filter(Boolean).forEach(x=>o.push(x));
  return [...new Set(o)];
}
export function revtexPaperSizeMM(){ return REVTEX_PAPER_MM[settings.revtexPaper]||REVTEX_PAPER_MM.letterpaper; }
export function revtexEffectiveColumnsBase(){if(settings.revtexColumns==='twocolumn')return 2;if(settings.revtexColumns==='onecolumn')return 1;return ['reprint','galley'].includes(settings.revtexMode)?2:1;}
export function revtexEffectiveSides(){if(settings.revtexSides==='twoside')return 'twoside';if(settings.revtexSides==='oneside')return 'oneside';return settings.revtexMode==='reprint'?'twoside':'oneside';}
export function revtexColumnsLabel(){return revtexEffectiveColumns()===2?TT('雙欄（左右兩排）','Two columns'):TT('單欄（整頁一排）','One column');}
