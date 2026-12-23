import { TT } from '../../core/i18n.ts';
import { escapeHtml } from '../../core/settings-rules.ts';
import { settings } from '../../core/state.ts';
import { REVTEX_JOURNALS, revtexEffectiveSides } from '../../markdown/revtex/options.ts';

export function revtexOptionHTML(list,current){return list.map(x=>'<option value="'+escapeHtml(x[0])+'" '+(x[0]===current?'selected':'')+'>'+escapeHtml(x[1])+'</option>').join('');}
export const REVTEX_JOURNAL_NOTES=Object.freeze({
  aps:"APS style for Physical Review title blocks, affiliations, headings, and citations.",
  aip:"AIP style for AIP journal front matter, citations, and defaults.",
  aapm:"AAPM style for Medical Physics conventions.",
  sor:"SOR style for Journal of Rheology conventions."
});
export function revtexJournalLabel(){const list=REVTEX_JOURNALS[settings.revtexSociety]||REVTEX_JOURNALS.aps;return (list.find(x=>x[0]===settings.revtexJournal)||list[0]||['',''])[1];}
export function revtexSidesLabel(){return revtexEffectiveSides()==='twoside'?TT('雙面／鏡像裝訂邊','Two-sided / mirrored margins'):TT('單面／相同頁邊','One-sided / same margins');}
export function revtexPresetKey(){if(settings.revtexMode==='reprint'&&settings.revtexColumns==='twocolumn')return 'publication';if(settings.revtexMode==='manuscript'&&settings.revtexColumns==='onecolumn')return 'manuscript';if(settings.revtexMode==='preprint'&&settings.revtexColumns==='onecolumn')return 'review';return 'custom';}
