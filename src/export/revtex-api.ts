/* REVTeX 匯出的對外介面。 */
import DOC_INTERNATIONAL_PAPER_MD from '../../templates/international-paper.md';
import { SEED_REVTEX, setSEED_REVTEX } from '../core/builtin-files.ts';
import { revtexTexDocument } from './tex.ts';
import {
  REVTEX_JOURNALS,
  revtexClassOptions,
  revtexEffectiveColumns,
  revtexEffectiveSides,
  revtexPaperSizeMM,
} from '../markdown/revtex/options.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
setSEED_REVTEX(DOC_INTERNATIONAL_PAPER_MD);

document.addEventListener('click',ev=>{
  const a=(ev.target as HTMLElement).closest&&(ev.target as HTMLElement).closest('.revtex-citelink');if(!a)return;
  ev.preventDefault();const id='revtex-ref-'+(a as HTMLElement).dataset.ref,el=document.getElementById(id);if(!el)return;
  el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('revtex-bib-hit');setTimeout(()=>el.classList.remove('revtex-bib-hit'),1200);
});

window.__CP163_REVTEX__=Object.freeze({
  checkpoint:'CP163',version:'1.1.0',build:'CP163-REVTEX42-INTERNATIONAL-PAPER',
  policy:'canonical-markdown-reversible-revtex-projection',
  societies:Object.freeze(Object.keys(REVTEX_JOURNALS)),journals:REVTEX_JOURNALS,
  classOptions:()=>revtexClassOptions().slice(),paperMM:()=>revtexPaperSizeMM().slice(),
  exportTex:md=>revtexTexDocument(String(md||'')),template:()=>SEED_REVTEX
});
window.__CP164_REVTEX__=Object.freeze({
  checkpoint:'CP164',version:'1.1.1',build:'CP164-REVTEX-INTERACTIVE-PREFERENCES-HISTORICAL',
  policy:'canonical-markdown-reversible-revtex-projection-with-live-layout-preview',
  previewPages:3,effectiveColumns:()=>revtexEffectiveColumns(),effectiveSides:()=>revtexEffectiveSides(),
  templateWords:()=>SEED_REVTEX.trim().split(/\s+/).length,
  template:()=>SEED_REVTEX,classOptions:()=>revtexClassOptions().slice(),exportTex:md=>revtexTexDocument(String(md||''))
});
}
