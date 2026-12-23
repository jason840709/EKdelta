/* 列印舊版期刊頁面。 */
import { toast } from '../core/i18n.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { cp168OfficialProfile, paperPageHeightMM, paperPageWidthMM } from '../layout/page-size.ts';
import { isRevtexTheme } from '../markdown/revtex/options.ts';
import { raf2 } from './common.ts';
import { exportPDFVectorBase } from './print-dialog.ts';
import {
  cleanupVectorPrintFrame,
  setVectorPrintCleanupTimer,
  setVectorPrintFrame,
  vectorPrintFrame,
} from './vector.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { rvxRenderPages } from '../thesis/revtex/pages.ts';

function cp168RevtexPrintHTML(){
  const pages=document.querySelector('#revtex-wysiwyg .rvx-live-pages');
  const styles=[...document.querySelectorAll('style')].map(x=>x.outerHTML).join('');
  return '<!doctype html><html><head><meta charset="utf-8">'+styles+'<style>html,body{margin:0!important;padding:0!important;background:#fff!important}.rvx-live-pages{display:block!important;gap:0!important}.rvx-live-page{display:block!important;margin:0!important;box-shadow:none!important;break-after:page!important;page-break-after:always!important}.rvx-live-page:last-child{break-after:auto!important;page-break-after:auto!important}.rvx-live-page{overflow:hidden!important;box-sizing:border-box!important}.rvx-live-toolbar{display:none!important}</style></head><body>'+(pages?pages.outerHTML:'')+'</body></html>';
}
export async function exportPDFVector(){
  if(!isRevtexTheme())return exportPDFVectorBase();
  if(vectorPrintFrame){toast('A REVTeX PDF print window is already open.');return false;}
  try{
    commitPaperEdit();commitMathEdit();exitTableEdit();deactivate(true);rvxRenderPages();await raf2();
    const fr=document.createElement('iframe');fr.setAttribute('aria-hidden','true');fr.tabIndex=-1;fr.style.cssText='position:fixed;left:-220vw;top:0;width:'+paperPageWidthMM()+'mm;height:'+paperPageHeightMM()+'mm;border:0;opacity:.01;pointer-events:none;background:#fff;z-index:-1';document.body.appendChild(fr);setVectorPrintFrame(fr);
    const doc=fr.contentDocument;doc.open();doc.write(cp168RevtexPrintHTML());doc.close();await new Promise(r=>setTimeout(r,200));
    const done=()=>cleanupVectorPrintFrame();try{fr.contentWindow.addEventListener('afterprint',done,{once:true});}catch(_){}setVectorPrintCleanupTimer(setTimeout(done,120000));fr.contentWindow.focus();fr.contentWindow.print();return true;
  }catch(err){console.error('[CP168 exportPDFVector]',err);cleanupVectorPrintFrame();toast('REVTeX PDF preparation failed: '+(err?.message||err),7000);return false;}
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

window.__CP168R1_REVTEX_COLUMN_FIX__=Object.freeze({
  checkpoint:'CP168R1',version:'1.1.2',
  policy:'column-shortcuts-change-only-revtexColumns',
  visualGate:Object.freeze({firstPageMinUsedRatio:0.35,forbidUnexpectedAbstractPage:true,measureLargestBlankBand:true})
});
window.__CP168_REVTEX_PDF_CALIBRATION__=Object.freeze({checkpoint:'CP168',version:'1.1.1',round:2,profile:cp168OfficialProfile,policy:'official-revtex-pdf-versus-html-pdf-two-round-calibration'});
}
