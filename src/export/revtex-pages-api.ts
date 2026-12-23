/* 舊版期刊頁面的對外介面。 */
import { SEED_REVTEX } from '../core/builtin-files.ts';
import { revtexTexDocument } from './tex.ts';
import { isRevtexTheme, revtexEffectiveColumns } from '../markdown/revtex/options.ts';
import { rvxLastPageCount, rvxRenderPages, rvxScheduleLayout } from '../thesis/revtex/pages.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.addEventListener('resize',()=>{if(isRevtexTheme())rvxScheduleLayout();},{passive:true});

window.__CP165_REVTEX__=Object.freeze({checkpoint:'CP165',version:'1.1.2',build:'CP165-REVTEX-TRUE-WYSIWYG-TWOCOLUMN',policy:'canonical-markdown-reversible-page-by-page-wysiwyg',render:rvxRenderPages,schedule:rvxScheduleLayout,get pageCount(){return rvxLastPageCount;},effectiveColumns:()=>revtexEffectiveColumns(),template:()=>SEED_REVTEX,exportTex:md=>revtexTexDocument(String(md||''))});
}
