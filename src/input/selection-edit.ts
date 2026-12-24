/* 輸入文字之前先把選取範圍和游標準備好。打字、刪除、Enter、組字、貼上共用。
   換算與改原稿在 editor/selection-source.ts。 */
import { inlineLocalSessionContext } from '../commands/inline-commands.ts';
import { caretOffsetIn, setCaret, setCaretRange } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { blocks, composing, editor, inPaperMode, settings } from '../core/state.ts';
import { getRawText, pendingLocalEditSource } from '../document/current-text.ts';
import { activate } from '../editor/block-lifecycle.ts';
import { paragraphFormatParts } from '../editor/block-selection.ts';
import { content } from '../editor/hollow.ts';
import { cp162EditProjectedPoint } from '../editor/containers/projection.ts';
import { startPlainEdit } from '../editor/inline-text-edit.ts';
import { blockIndexOf, offsetInBlock, paperRawToDomPoint } from '../editor/rendered-mapping.ts';
import { type SourceRange, replaceInSource, selectionInSource } from '../editor/selection-source.ts';
import { shownNeighbour } from '../markdown/format/cut.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';
import { enterTableEdit } from '../tables/exact-table.ts';

/** 選取範圍在原稿的位置；選取整個在同一個編輯框裡時是 null，由瀏覽器自己處理。 */
export function selected(): SourceRange | null {
  if (inPaperMode() || settings.srcmode) return null;
  const range = selectionInSource(), sel = getSelection();
  if (range || !mathEditEl || !sel?.rangeCount || sel.isCollapsed || mathEditEl.contains(sel.anchorNode) === mathEditEl.contains(sel.focusNode)) return range;
  const local = inlineLocalSessionContext(sel);  // 一頭在編輯框裡、另一頭在同一段的外面
  return local && !local.stale && !local.crossBlock && !local.info.isMath ? { i: local.info.i, from: local.s, j: local.info.i, to: local.e, current: local.currentRaw } : null;
}

/** 選取範圍在同一個表格裡：同一格就進入那一格、選到同樣的字，接下來由表格編輯處理；跨好幾格則不動，免得破壞框線。
    回傳 true 表示這次的動作到此為止。 */
export function selectionInTable(): boolean {
  const sel = getSelection();
  if (inPaperMode() || settings.srcmode || tableEdit || !sel?.rangeCount || sel.isCollapsed) return false;
  const cellOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLTableCellElement>('table.md-table :is(td,th)') ?? null;
  const cell = cellOf(sel.anchorNode), el = cell?.closest<HTMLElement>('.block'), table = cell?.closest('table');
  if (!cell || !el || !editor.contains(el) || !table?.contains(sel.focusNode)) return false;
  if (cellOf(sel.focusNode) !== cell) return true;
  const range = sel.getRangeAt(0), rows = [...table.rows], r = rows.indexOf(cell.parentElement as HTMLTableRowElement), c = cell.cellIndex, shown = cell.textContent ?? '';
  const from = offsetInBlock(cell, range.startContainer, range.startOffset), to = offsetInBlock(cell, range.endContainer, range.endOffset);
  enterTableEdit(blockIndexOf(el), { r, c });
  const field = tableEdit && (tableEdit as { el: HTMLElement }).el.querySelector(`[data-r="${r}"][data-c="${c}"]`);
  if (!field || field.textContent !== shown) return true;   // 格子裡有粗體等標記，顯示的字和原稿不同：先停在這一格，讓使用者看著原稿改
  setCaretRange(field, from, to);
  return false;
}

/** 選取範圍換成 text，游標放在後面。沒有選取，或選取本來就在編輯框裡，回傳 false。
    raw：用整段原始碼的樣子編輯，給接下來要分段、貼上多行的動作。 */
export function replaceSelection(text = '', { raw = false } = {}): boolean {
  const range = selected();
  if (!range) return false;
  const { i, off } = replaceInSource(range, text);
  if (raw) activate(i, off); else openAt(i, off);
  return true;
}
/** 和用滑鼠點過去一樣，開啟這個位置的編輯框。 */
function openAt(i: number, off: number): void {
  const source = blocks[i], el = editor.children[i];
  if (structuredBlockParts(source)) { cp162EditProjectedPoint({ i, off }); return; }
  content(el);
  const point = source.includes('\n') ? null : paperRawToDomPoint(el, source, off);
  if (!point?.node || !startPlainEdit(el, i, point.node, point.off, off, true, true)) activate(i, off);
}

/** 游標在編輯框的邊界，旁邊是粗體、連結這類標記：往那個方向刪掉看得到的第一個字，標記保持成對，裡面空了就一起拿掉。
    那個方向已經沒有字（段首、段尾）時回傳 false，由合併段落、取消清單的程式處理。 */
export function deleteBeside(forward: boolean): boolean {
  const sel = getSelection(), info = mathEditInfo;
  if (!mathEditEl || !info?.isPlain || !sel?.isCollapsed) return false;
  const off = mathEditEl.textContent!.slice(0, caretOffsetIn(mathEditEl)).replaceAll(GUARD, '').length, at = info.start + off;   // 空的編輯框裡墊著一個看不見的字
  if (forward ? off < getRawText(mathEditEl).length : off > 0) return false;
  const { i } = info, raw = pendingLocalEditSource()?.text ?? blocks[i];
  const found = raw.includes('\n') ? null : shownNeighbour(raw, at, forward, paragraphFormatParts(raw).bodyStart);
  if (!found) return false;
  const done = replaceInSource({ i, ...found, j: i });
  openAt(i, forward ? Math.min(at, done.off) : done.off);
  return true;
}

/* ---------- 游標停在粗體、連結等標記的旁邊 ----------
   編輯框的最前面和前一個標記的最後面，在瀏覽器眼中是同一個位置，新打的字會被放進標記裡，接著隨重畫消失；
   段落一開頭就是標記時，它前面的編輯框是空的，也一樣。所以輸入之前在框的最前面墊一個看不見的字，位置就分得清楚。
   輸入法送出文字之後還會自己擺一次游標，因此等這次輸入完全結束才拿掉墊的字；下一個按鍵先到就當場拿掉。 */
const GUARD = '\u200b';
let guard: Text | null = null;
export const guarded = (): boolean => !!guard;
export function guardStart(): void {
  const sel = getSelection();
  if (guard || !mathEditEl || mathEditEl.dataset.structEdit) return;
  /* 前面沒有標記、外層又是一整塊（段落、清單項）時，最前面就只有一種意思；外層是行內元件（待辦的文字）時不是 */
  if (mathEditEl.textContent && !(mathEditEl.previousSibling instanceof Element) && getComputedStyle(mathEditEl.parentElement!).display !== 'inline') return;
  if (!sel?.isCollapsed || !mathEditEl.contains(sel.anchorNode) || caretOffsetIn(mathEditEl) !== 0) return;
  guard = document.createTextNode(GUARD);
  mathEditEl.prepend(guard);
  mathEditEl.dataset.guard = '1';
  sel.collapse(guard, 1);
  setTimeout(() => { if (!composing) releaseGuard(); }, 0);
}
/** 輸入法直接送字時，瀏覽器照墊字之前的位置放游標，會停在新字的前面；放回新字後面。 */
export function caretAfterGuarded(): void {
  if (guard && guard.data !== GUARD && guard.parentElement === mathEditEl) getSelection()?.collapse(guard, guard.data.length);
}
/** 新的字通常就在同一個文字節點裡，所以只拿掉墊的那一個字。 */
export function releaseGuard(): void {
  if (!guard) return;
  caretAfterGuarded();
  const host = guard.parentElement, at = host && host === mathEditEl ? Math.max(0, caretOffsetIn(host) - 1) : -1;
  if (guard.data === GUARD) guard.remove(); else guard.data = guard.data.replace(GUARD, '');
  guard = null;
  if (host) delete host.dataset.guard;
  if (at >= 0) { host!.normalize(); setCaret(host, at); }
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
  for (const type of ['keydown', 'mousedown']) window.addEventListener(type, () => { if (!composing) releaseGuard(); }, true);
  window.addEventListener('compositionend', () => setTimeout(releaseGuard, 0));
}
