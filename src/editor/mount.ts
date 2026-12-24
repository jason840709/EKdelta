/* 把一份文件掛到編輯區。 */
import { blocks, editor, setActiveIndex, setBlocks } from '../core/state.ts';
import { blocksOf } from '../document/block-list.ts';
import { losslessDecorateEditor, losslessProjectForMount } from '../document/lossless-bridge.ts';
import { setCp162C2EditContext } from './containers/edit-context.ts';
import { cp162Discard, cp162Schedule, cp162Suspend } from './containers/projection.ts';
import { decorateTwThesis } from './decorate-thesis.ts';
import { editContextInvalidateForMount } from './edit-session.ts';
import { listCompatApply } from './list-compat.ts';
import { atTop, carrySizes, keepPlace, suspendWhileMounting } from './offscreen.ts';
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
  const next = blocksOf(projected), carried = carrySizes(blocks, next), stay = placed ? null : keepPlace(blocks, next);
  setBlocks(next);
  setActiveIndex(-1);
  cp162Discard();
  editor.innerHTML = '';
  /* CP178: retain the 1.1.9.8 block boundaries without a whole-document string. */
  const frag = document.createDocumentFragment();
  const blank = document.createElement('div'), nothing = renderBlockHTML('');
  blank.className = 'block';
  const filled = blank.cloneNode() as HTMLElement; filled.innerHTML = nothing;
  const suspend = suspendWhileMounting(blocks.length, placed, carried);
  const renderAll = () => blocks.forEach((src, i) => {
    const el = blank.cloneNode() as HTMLElement, html = renderBlockHTML(src);
    if (!suspend?.(el, src, i, html)) if (src === '') el.append(filled.firstChild!.cloneNode(true)); else el.innerHTML = html;
    frag.appendChild(el);
  });
  withReferencePass(renderAll);
  editor.appendChild(frag);
  stay?.();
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
  /* 游標在編輯區裡時先拿掉，內容都放好再放回開頭（和瀏覽器自己做的結果相同）。留著的話，
     瀏覽器要替游標在全部新段落裡找位置，一百萬字會多花好幾秒重算樣式。 */
  const sel = getSelection(), caret = !!sel?.rangeCount && editor.contains(sel.anchorNode);
  if (caret) sel.removeAllRanges();
  try{r=mountDocLayer1(md, placed);}catch(error){cp162Suspend();throw error;}
  if (caret && !sel.rangeCount) sel.collapse(editor, 0);
  cp162Schedule();return r;
}
