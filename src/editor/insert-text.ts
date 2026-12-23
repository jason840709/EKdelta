/* 在游標處插入文字。 */
import { caretOffsetIn, setCaret } from '../core/caret.ts';
import { activeIndex, blocks, editor } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activate, onEdited } from './block-lifecycle.ts';
import { blockElOf, blockIndexOf } from './rendered-mapping.ts';

export function insertTextAtCaret(text){
  if (activeIndex < 0){
    const el = blockElOf(getSelection().anchorNode);
    if (!el) return;
    activate(blockIndexOf(el), null);
  }
  const el = editor.children[activeIndex];
  const off = caretOffsetIn(el);
  const src = getRawText(el);
  const next = src.slice(0, off) + text + src.slice(off);
  blocks[activeIndex] = next;
  el.textContent = next;
  setCaret(el, off + text.length);
  onEdited();
}
