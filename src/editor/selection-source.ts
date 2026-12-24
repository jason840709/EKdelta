/* 把畫面上選取的文字換算回原稿，並從原稿改掉它。

   沒有在編輯的段落，畫面上是排好的樣子，不能讓瀏覽器直接改：它改的是畫面，原稿不知道，下一次重畫就蓋掉了。
   所以打字、刪除、Enter、組字、貼上、剪下遇到這種選取範圍，都先用這裡的函式從原稿改掉，
   再把游標放回正在編輯的地方，接下來的動作就和平常一樣。
   已經在編輯框或原始碼段落裡的選取不歸這裡管，瀏覽器自己處理就是對的。 */
import { cp162DEdit, mathEditEl, tableEdit } from '../core/edit-state.ts';
import { Editing } from '../core/services/editing.ts';
import { blocks, editor, inPaperMode, settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { cutRange } from '../markdown/format/cut.ts';
import { inlineFormatRanges } from '../markdown/format/ranges.ts';
import { markdownFenceClose, markdownFenceOpen } from '../markdown/code-highlight.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { blockCommandPoint, paragraphFormatParts } from './block-selection.ts';
import { pushUndo } from './history.ts';
import { paperFenceProjection, paperHeadingProjection } from './rendered-mapping.ts';

/** 原稿裡的一段範圍：從第 i 段的第 from 個字，到第 j 段的第 to 個字。current：第 i 段還沒寫回的最新內容。 */
export interface SourceRange { i: number; from: number; j: number; to: number; current?: string; all?: boolean }

/** 原生全選會把端點放在第一個和最後一個可見字，無法區別「只選內文」。
    明確選到編輯區兩端，欄位、表格與其他模式仍由瀏覽器處理。 */
export function selectDocument(): boolean {
  const sel = getSelection();
  if (!sel || document.activeElement !== editor || settings.srcmode || inPaperMode() || tableEdit || cp162DEdit) return false;
  sel.selectAllChildren(editor);
  return true;
}

const elementOf = (node: Node | null): Element | null => (node instanceof Element ? node : node?.parentElement ?? null);
/** 這個位置在哪個編輯框裡；沒有就是 null。 */
const hostOf = (node: Node | null): Element | null => (mathEditEl?.contains(node) ? mathEditEl : elementOf(node)?.closest('.block.active,textarea,input') ?? null);

/** 選取範圍在原稿的位置。沒有選取、本來就在編輯框裡、或換算不出來時是 null，照原本的方式處理。 */
export function selectionInSource(): SourceRange | null {
  if (settings.srcmode || tableEdit || cp162DEdit) return null;
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed || !editor.contains(sel.anchorNode) || !editor.contains(sel.focusNode)) return null;
  const range = sel.getRangeAt(0), first = hostOf(range.startContainer), last = hostOf(range.endContainer);
  if (range.startContainer === editor && range.startOffset === 0 && range.endContainer === editor && range.endOffset === editor.childNodes.length)
    return { i: 0, from: 0, j: blocks.length - 1, to: blocks.at(-1)!.length, all: true };
  if (first && first === last) return null;
  const a = pointOf(range.startContainer, range.startOffset, 'start'), b = pointOf(range.endContainer, range.endOffset, 'end');
  if (!a || !b || a.stale || b.stale || a.off == null || b.off == null || a.i > b.i || (a.i === b.i && a.off > b.off)) return null;
  if (a.i === b.i && (first ?? last) === mathEditEl && mathEditEl) return null;       // 一頭在編輯框裡：見 input/selection-edit.ts
  if (a.i === b.i && blockType(blocks[a.i] ?? '') === 'table') {                      // 同一個表格裡：見 input/selection-edit.ts
    const { i } = a, alone = blocks.every((raw, k) => k === i || !raw.trim());        // 除非整份文件就是這個表格，而且全選了
    return alone && !shownBeside(range, i, 'before') && !shownBeside(range, i, 'after') ? { i, from: 0, j: i, to: blocks[i].length } : null;
  }
  let i = a.i, from = a.off, j = b.i, to = b.off;
  /* 連按三下選整段時，瀏覽器給的結尾是「下一段的最前面」；使用者看到的只有這一段 */
  if (j === i + 1 && from <= bodyOf(blocks[i] ?? '') && to <= bodyOf(blocks[j] ?? '')) { j = i; to = blocks[i].length; }
  if (i !== j) {   // 表格與獨立公式不能只拿一半：跨段選取只碰到一部分時，整個留著；從頭選到尾就整個都要
    const solid = (k: number) => ['table', 'math'].includes(blockType(blocks[k] ?? ''));
    if (solid(i) && from > 0) { if (shownBeside(range, i, 'before')) i++; from = 0; }
    if (solid(j) && to < blocks[j].length) { if (shownBeside(range, j, 'after')) j--; to = blocks[j].length; }
  }
  /* 從第一段的開頭選到最後一段的結尾，就是整段整段地選，前面的「## 」「- 」也算在內；否則複製出去標題和清單都會變成內文 */
  if (i < j && fromTop(blocks[i], from) && toBottom(blocks[j], to)) { from = 0; to = blocks[j].length; }
  return { i, from, j, to };
}

/** 選取的一頭換算成原稿的位置。全選時，那一頭可能在勾選框之類的元件旁邊，換算不出來，就看它裡面最近的字。 */
function pointOf(node: Node, offset: number, side: 'start' | 'end'): ReturnType<typeof blockCommandPoint> {
  const point = blockCommandPoint(node, offset);
  if (point || node.nodeType === Node.TEXT_NODE) return point;
  const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT), beside = node.childNodes[side === 'start' ? offset : offset - 1] ?? node;
  walk.currentNode = beside;
  if (side === 'start') { const text = walk.nextNode(); return text && blockCommandPoint(text, 0); }
  let last: Node = beside; while (last.lastChild) last = last.lastChild;
  if (last.nodeType !== Node.TEXT_NODE) { walk.currentNode = last; last = walk.previousNode()!; }
  return last && blockCommandPoint(last, last.nodeValue!.length);
}
/** 選取的起點前面、終點後面只剩看不到的東西：標記、程式碼的圍欄。 */
const isCode = (raw: string): boolean => blockType(raw) === 'code';
/** 只認解析成對的標記。單獨的 *、= 或看似網址的字串可能就是使用者留下的文字。 */
function onlyMarkers(raw: string, start: number, end: number): boolean {
  if (start >= end) return true;
  const { syntax, protectedMask } = inlineFormatRanges(raw);
  for (let k = start; k < end; k++) if (!syntax[k] || protectedMask[k]) return false;
  return true;
}
const fromTop = (raw: string, from: number): boolean => (isCode(raw) ? from <= paperFenceProjection(raw, 'code').start : onlyMarkers(raw, bodyOf(raw), from));
function toBottom(raw: string, to: number): boolean {
  if (!isCode(raw)) {
    const heading = blockType(raw) === 'h' ? paperHeadingProjection(raw) : null;
    return onlyMarkers(raw, to, heading?.end ?? raw.trimEnd().length);
  }
  const last = raw.lastIndexOf('\n');
  return to === raw.length || (last >= 0 && to === last && markdownFenceClose(raw.slice(last + 1), markdownFenceOpen(raw.split('\n', 1)[0])));
}
/** 第 i 段裡，選取範圍的前面或後面還有沒有看得到的字。 */
function shownBeside(range: Range, i: number, side: 'before' | 'after'): boolean {
  const el = editor.children[i], rest = document.createRange();
  rest.selectNodeContents(el);
  if (side === 'before') rest.setEnd(range.startContainer, range.startOffset); else rest.setStart(range.endContainer, range.endOffset);
  return !!rest.toString().replace(/[\u200b\s]+/g, '');
}
const bodyOf = (raw: string): number => (raw.includes('\n') ? 0 : paragraphFormatParts(raw).bodyStart);
/** 跨段選取的一頭在程式碼裡：不能和別段的文字接在一起，否則會留下半個圍欄，後面整份文件都變成程式碼。
    回傳留下來的程式碼（圍欄完整）；整段都選到了是空字串；不是程式碼就是 null。 */
function codeKept(raw: string, at: number, part: 'first' | 'last'): string | null {
  const lines = raw.split('\n'), open = markdownFenceOpen(lines[0]);
  if (!open || blockType(raw) !== 'code') return null;
  const closed = lines.length > 1 && markdownFenceClose(lines.at(-1)!, open), start = lines[0].length + 1, end = Math.max(start, closed ? raw.length - lines.at(-1)!.length - 1 : raw.length);
  const cutAt = Math.min(end, Math.max(start, at)), kept = part === 'first' ? raw.slice(start, cutAt) : raw.slice(cutAt, end);
  return kept.trim() ? lines[0] + '\n' + kept.replace(/\n$/, '') + '\n' + (closed ? lines.at(-1) : open.run) : '';
}

interface Piece { before: string; after: string; text: string; /** 不能和前面接在一起、要自成一段的後半 */ apart?: string }
function cut(range: SourceRange, keep = false): Piece {
  if (range.all) return { before: '', after: '', text: serialize() };
  const first = range.current ?? blocks[range.i] ?? '', last = blocks[range.j] ?? '';
  if (range.i === range.j) return cutRange(first, range.from, range.to, bodyOf(first), keep);
  const middle = blocks.slice(range.i + 1, range.j), head = codeKept(first, range.from, 'first'), tail = codeKept(last, range.to, 'last');
  const a = head === null ? cutRange(first, range.from, first.length, Math.min(range.from, bodyOf(first))) : { before: head, after: '', text: first.slice(range.from) };
  const b = tail === null ? cutRange(last, 0, range.to, bodyOf(last)) : { before: '', after: tail, text: last.slice(0, range.to) };
  const text = [a.text, ...middle, (tail === null ? last.slice(0, bodyOf(last)) : '') + b.text].join('\n');
  return (head || tail) && b.after ? { before: a.before, after: '', text, apart: tail === null ? last.slice(0, bodyOf(last)) + b.after : b.after } : { before: a.before, after: b.after, text };
}
/** 選取範圍的原稿，粗體等格式保持成對；給複製、剪下用。 */
export const sourceOf = (range: SourceRange): string => cut(range).text;

/** 把選取範圍換成 text，回傳游標應該在的位置（第幾段、第幾個字）。只改原稿與畫面，還沒開啟編輯。 */
export function replaceInSource(range: SourceRange, text = ''): { i: number; off: number } {
  Editing.commitMathEdit();                      // 編輯框裡還沒寫回的先寫回；換算出來的位置就是以它為準
  Editing.deactivate(true);
  pushUndo();
  const { before, after, apart } = cut({ ...range, current: undefined }, !!text), { i } = range;
  /* 前半是程式碼時，新打的字接在最後一行程式碼後面，不是圍欄後面 */
  const fence = before.includes('\n') && apart !== undefined ? before.lastIndexOf('\n') : -1, at = fence > 0 ? fence : before.length;
  blocks[i] = before.slice(0, at) + text + before.slice(at) + after;
  if (apart !== undefined) blocks[range.j] = apart;
  Editing.removeBlocks(i + 1, range.j - i - (apart === undefined ? 0 : 1));
  if (apart !== undefined) { Editing.rerender(i + 1); if (before.trim() || text) Editing.insertBlockAfter(i, ''); }
  Editing.rerender(i);
  if (inPaperMode()) getSelection()?.removeAllRanges();   // 論文頁面永遠是排好的樣子，不開啟編輯
  Editing.onEdited();
  return { i, off: at + text.length };
}
