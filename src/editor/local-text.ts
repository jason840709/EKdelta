/* 局部編輯框裡的文字與游標。 */
import { caretOffsetIn, setCaretRange } from '../core/caret.ts';
import { mathEditEl } from '../core/edit-state.ts';
import { structuredLocalText } from '../document/current-text.ts';

export function structuredLocalCaret(el, info){
  let off = caretOffsetIn(el);
  if (!(info && info.structType) || !el) return off;
  const t = el.textContent || '';
  if (t.charCodeAt(0) === 0x200B && off > 0) off--;
  return Math.max(0, off);
}
/* CP153：inline contenteditable 在只剩一個字時，Chromium 可能把第一次 Backspace
   解讀成「游標跨越宿主邊界」而非刪字。結構內容宿主改由模型位移自行刪除，
   同時以 grapheme 邊界避免把代理對或組合字拆半。 */
export function structuredSelectionOffsets(el, info){
  const sel = getSelection();
  if (!el || !sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  const measure = (node, off) => {
    const q = document.createRange();
    q.selectNodeContents(el); q.setEnd(node, off);
    let n = q.toString().length;
    const t = el.textContent || '';
    if (info && info.structType && t.charCodeAt(0) === 0x200B && n > 0) n--;
    return Math.max(0, n);
  };
  const a = measure(r.startContainer, r.startOffset), b = measure(r.endContainer, r.endOffset);
  return { start:Math.min(a,b), end:Math.max(a,b), collapsed:r.collapsed };
}
export function structuredSetLocalText(el, info, text, start, end = start){
  if (!el) return;
  text = String(text == null ? '' : text);
  const empty = !text.length;
  if (empty){ el.dataset.structEdit = '1'; el.textContent = '​'; }
  else { delete el.dataset.structEdit; el.textContent = text; }
  const add = empty ? 1 : 0;
  setCaretRange(el, Math.max(0,start)+add, Math.max(0,end)+add);
}
export function structuredGraphemeBoundary(text, off, dir){
  text = String(text == null ? '' : text);
  off = Math.max(0, Math.min(text.length, Number(off) || 0));
  if (typeof Intl !== 'undefined' && Intl.Segmenter){
    try {
      const starts = [];
      for (const x of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text)) starts.push(x.index);
      starts.push(text.length);
      if (dir < 0){ for (let i=starts.length-1;i>=0;i--) if (starts[i] < off) return starts[i]; return 0; }
      for (const x of starts) if (x > off) return x;
      return text.length;
    } catch(_){}
  }
  if (dir < 0){
    if (off <= 0) return 0;
    let i = off - 1;
    if (i > 0 && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i-1])) i--;
    return i;
  }
  if (off >= text.length) return text.length;
  let i = off + 1;
  if (i < text.length && /[\uD800-\uDBFF]/.test(text[off]) && /[\uDC00-\uDFFF]/.test(text[i])) i++;
  return i;
}
export function structuredCurrentRaw(info){
  if(!info)return '';
  return info.raw.slice(0,info.start)+structuredLocalText(mathEditEl,info)+info.raw.slice(info.end);
}
