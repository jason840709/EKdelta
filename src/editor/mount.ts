/* 把一份文件掛到編輯區。 */
import { blocks, editor, setActiveIndex, setBlocks } from '../core/state.ts';
import { blocksOf } from '../document/block-list.ts';
import { losslessDecorateEditor, losslessProjectForMount } from '../document/lossless-bridge.ts';
import { setCp162C2EditContext } from './containers/edit-context.ts';
import { cp162Discard, cp162Schedule, cp162Suspend } from './containers/projection.ts';
import { decorateTwThesis } from './decorate-thesis.ts';
import { editContextInvalidateForMount } from './edit-session.ts';
import { listCompatApply } from './list-compat.ts';
import { atTop, carrySizes, suspendWhileMounting } from './offscreen.ts';
import { withReferencePass } from '../markdown/reference-pass.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { revtexPrimeDocument } from '../markdown/revtex/blocks.ts';
import { isRevtexTheme } from '../markdown/revtex/options.ts';

/** placed：呼叫的人接著會自己決定捲動位置（換文件、離開原始碼模式）。 */
export function mountDocBase(md, placed = false){
  placed ||= atTop();
  if(typeof editContextInvalidateForMount==='function')editContextInvalidateForMount('mountDoc');
  const projected = typeof losslessProjectForMount === 'function'
    ? losslessProjectForMount(md, 'mountDoc')
    : String(md == null ? '' : md).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const next = blocksOf(projected), carried = carrySizes(blocks, next);
  setBlocks(next);
  setActiveIndex(-1);
  cp162Discard();
  editor.innerHTML = '';
  /* CP178: retain the 1.1.9.8 block boundaries without a whole-document string. */
  const frag = document.createDocumentFragment();
  const blank = document.createElement('div');
  blank.className = 'block';
  blank.innerHTML = renderBlockHTML('');
  const suspend = suspendWhileMounting(blocks.length, placed, carried);
  const renderAll = () => blocks.forEach((src, i) => {
    const el = src === '' ? blank.cloneNode(true) as HTMLElement : document.createElement('div');
    if (src === '') renderBlockHTML(src);
    else { el.className = 'block'; el.innerHTML = renderBlockHTML(src); }
    suspend?.(el, src, i);
    frag.appendChild(el);
  });
  withReferencePass(renderAll);
  editor.appendChild(frag);
  if (typeof decorateTwThesis === 'function') decorateTwThesis();   // CP17:標記附錄區塊(供字母章號)
  if (typeof losslessDecorateEditor === 'function') losslessDecorateEditor();
  listCompatApply();                                        // CP161:清單 heading／續行相容投影
}
export function decorateRevtex(){
  let appendix=false;
  if(!isRevtexTheme()){editor.querySelectorAll(':scope > .revtex-app').forEach(el=>el.classList.remove('revtex-app'));return;}
  [...editor.children].forEach(el=>{
    el.classList.remove('revtex-app');
    if(el.querySelector('.revtex-appendix-marker'))appendix=true;
    if(appendix&&!el.querySelector('.revtex-appendix-marker'))el.classList.add('revtex-app');
  });
}

export function mountDocLayer1(md, placed?){
  if(isRevtexTheme())revtexPrimeDocument(md);
  mountDocBase(md, placed);decorateRevtex();
}

/* Lifecycle adapters. */

/* 清單投影在 mountDocBase 清空編輯區的那一刻才收掉；還沒清空就中斷時（換行位置無法確認），
   畫面會留著，所以要照舊把投影還原。 */
export function mountDoc(md, placed?: boolean){
  setCp162C2EditContext(null);let r;
  try{r=mountDocLayer1(md, placed);}catch(error){cp162Suspend();throw error;}
  cp162Schedule();return r;
}
