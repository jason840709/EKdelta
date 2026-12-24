/* 重新掛載文件前，收掉已經失效的局部編輯。 */
import {
  editContextBump,
  peIndex,
  setCp162DEdit,
  setMathEditEl,
  setMathEditInfo,
  setPeContext,
  setPeIndex,
  setPeOriginal,
  setTableEdit,
} from '../core/edit-state.ts';
import { $, editor } from '../core/state.ts';
import { hideMathPreview } from './math-preview.ts';

export function clearStaleMathEdit(){setMathEditEl(null);setMathEditInfo(null);if(typeof hideMathPreview==='function')hideMathPreview();}
export const pePanel = () => $('#pe-panel');
export function paperEditCloseStale(){
  const el=peIndex>=0?editor.children[peIndex]:null;if(el)el.classList.remove('pe-target');
  setPeIndex(-1);setPeOriginal(null);setPeContext(null);
  const p=document.querySelector('#pe-panel');if(p)p.classList.add('pe-hidden');
  if(typeof hidePaperPageCaret==='function')hidePaperPageCaret();
}
export function editContextInvalidateForMount(reason){
  editContextBump(reason||'mount');clearStaleMathEdit();paperEditCloseStale();setTableEdit(null);setCp162DEdit(null);
}
export const pePageCaret = () => $('#pe-page-caret');
export function hidePaperPageCaret(){
  const c = pePageCaret();
  if (!c) return;
  c.classList.add('pe-caret-hidden');
  c.removeAttribute('data-raw-off');
}
