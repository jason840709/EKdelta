/* 論文紙張大小。 */
import { settings } from '../core/state.ts';
import { isRevtexTheme, revtexModeFontSize, revtexPaperSizeMM } from '../markdown/revtex/options.ts';

function cp168PagePt(){return {w:paperPageWidthMM()/25.4*72,h:paperPageHeightMM()/25.4*72};}
export function cp168OfficialProfile(){
  const page=cp168PagePt(),soc=String(settings.revtexSociety||'aps'),mode=String(settings.revtexMode||'reprint'),size=revtexModeFontSize();
  const pre=!['reprint','galley'].includes(mode);
  let textWidth,textHeight,columnSep,left,top,fontPt,leadingPt;
  if(soc==='sor' && String(settings.revtexJournal||'')==='jor'){
    textWidth=396;textHeight=642;columnSep=10;left=100;top=92;fontPt=10;leadingPt=11.5;
  }else if(pre){
    textWidth=468;textHeight=665.5;columnSep=10;left=72;top=72;
    if(size==='12pt'){fontPt=12;leadingPt=14;}else if(size==='11pt'){fontPt=10.95;leadingPt=13.6;}else{fontPt=10;leadingPt=12;}
  }else{
    textWidth=510;textHeight=672;columnSep=18;left=52;top=52;fontPt=10;leadingPt=(soc==='aip'||soc==='aapm'||soc==='sor')?11.5:12;
  }
  const right=Math.max(18,page.w-left-textWidth),bottom=Math.max(18,page.h-top-textHeight);
  return {pageW:page.w,pageH:page.h,textWidth,textHeight,columnSep,left,right,top,bottom,fontPt,leadingPt,preprint:pre,society:soc,journal:String(settings.revtexJournal||'')};
}
export function paperPageWidthMM(){ if(!isRevtexTheme())return 210;const s=revtexPaperSizeMM();return settings.revtexLandscape?s[1]:s[0]; }
export function paperPageHeightMM(){ if(!isRevtexTheme())return 297;const s=revtexPaperSizeMM();return settings.revtexLandscape?s[0]:s[1]; }
export function paperPageWidthPt(){ return (paperPageWidthMM()/25.4*72).toFixed(2); }
export function paperPageHeightPt(){ return (paperPageHeightMM()/25.4*72).toFixed(2); }
export function paperCssPageSize(){
  if(!isRevtexTheme())return 'A4';
  const map={letterpaper:'letter',a4paper:'A4',a5paper:'A5',b5paper:'B5',legalpaper:'legal',executivepaper:'executive'};
  return (map[settings.revtexPaper]||'letter')+(settings.revtexLandscape?' landscape':'');
}
