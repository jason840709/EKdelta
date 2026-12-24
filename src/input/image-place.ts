/* 圖片要放在原稿的哪裡。

   讀圖、寫進資料夾都要一點時間，期間使用者可能繼續打字、移動游標，甚至刪掉附近的段落。
   所以貼上或放開的當下先記住位置和整份的樣子，圖準備好時換算成現在的位置再放進去：
   圖在當初的地方，這期間打的字和游標都照舊，選到的字也要等圖真的讀到了才換掉。 */
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { activeIndex, blocks, editor, inPaperMode, settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { activate, commitMathEdit, deactivate, insertBlockAfter, onEdited } from '../editor/block-lifecycle.ts';
import { blockCommandPoint } from '../editor/block-selection.ts';
import { type Point, followPoint, textBetween } from '../editor/follow-point.ts';
import { pushUndo } from '../editor/history.ts';
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
import { type SourceRange, replaceInSource } from '../editor/selection-source.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { enterTableEdit, exitTableEdit, syncTableFromDOM } from '../tables/exact-table.ts';
import { selected } from './selection-edit.ts';

/** 把圖片的原稿放進記住的位置。連續放好幾張時，後一張接在前一張後面。 */
export type PutImage = (md: string) => void;

const pointAt = (node: Node | null, offset: number): Point | null => {
  const p = node && editor.contains(node) ? blockCommandPoint(node, offset) : null;
  return p && !p.stale && p.off != null ? { i: p.i, off: p.off } : null;
};
const current = (): string[] => serialize(true);

/** 貼上：游標所在的地方；有選取就換掉選到的字。沒有游標時是 undefined，圖片放到文件最後面。 */
export function placeAtCaret(): PutImage | undefined {
  if (inPaperMode() || settings.srcmode) return;
  if (tableEdit) return placeInCell();
  const sel = getSelection();
  if (!sel?.rangeCount) return;
  let range = selected();
  if (!range) {
    if (sel.isCollapsed || mathEditInfo?.isMath) rawAtCaret();
    const r = getSelection()!.getRangeAt(0), a = pointAt(r.startContainer, r.startOffset), b = pointAt(r.endContainer, r.endOffset);
    if (!a || !b) return;
    range = { i: a.i, from: a.off, j: b.i, to: b.off };
  }
  return put(range);
}

/** 拖放：畫面上的那一點。表格進入那一格；程式碼、獨立公式、分隔線不能從中間插入，在它後面另起一段。
    那一點不在內容上時，先結束正在編輯的段落，圖片放到文件最後面。 */
export function placeAtPoint(x: number, y: number): PutImage | undefined {
  if (inPaperMode() || settings.srcmode) return;
  const at = document.caretRangeFromPoint?.(x, y), node = at?.startContainer, el = node && editor.contains(node) ? blockElOf(node) : null;
  if (!node || !el) { commitMathEdit(); exitTableEdit(); deactivate(true); return; }
  if (tableEdit && (tableEdit as { el: HTMLElement }).el.contains(node)) { getSelection()?.collapse(node, at.startOffset); return placeInCell(); }
  const cell = (node instanceof Element ? node : node.parentElement)?.closest<HTMLTableCellElement>('table.md-table :is(td,th)');
  const point = cell ? null : pointAt(node, at.startOffset), i = point?.i ?? blockIndexOf(el);
  commitMathEdit(); exitTableEdit(); deactivate(true);
  if (cell) {
    enterTableEdit(i, { r: [...cell.closest('table')!.rows].indexOf(cell.parentElement as HTMLTableRowElement), c: cell.cellIndex });
    return placeInCell();
  }
  if (!point || ['code', 'math', 'hr'].includes(blockType(blocks[i]))) return put({ i, from: 0, j: i, to: 0 }, true);
  activate(i, point.off);
  return put({ i, from: point.off, j: i, to: point.off });
}

/** 游標所在的段落換成整段原始碼的樣子，游標留在同一個字旁邊。在公式裡時移到公式後面，圖片不能放進公式。 */
function rawAtCaret(): void {
  const sel = getSelection(), info = mathEditEl ? mathEditInfo : null;
  if (activeIndex >= 0) return;
  const point = pointAt(sel?.anchorNode ?? null, sel?.anchorOffset ?? 0);
  if (!point) return;
  const { i } = point, before = blocks[i].length;
  commitMathEdit();
  let { off } = point;
  if (info?.isMath) for (off = info.end + blocks[i].length - before; blocks[i][off] === '$'; off++);
  activate(i, off);
}

/** apart：放在第 i 段後面，自成一段。 */
function put(range: SourceRange, apart = false): PutImage {
  let before = current(), from: Point = { i: range.i, off: range.from }, to: Point = { i: range.j, off: range.to }, { all } = range;
  return (md) => {
    if (settings.srcmode || inPaperMode()) { toast(TT('已切換檢視模式，請回到一般畫面再貼一次圖片。', 'The view mode changed. Paste the image again in the normal view.')); return; }
    if (tableEdit) exitTableEdit();
    const now = current(), sel = getSelection(), caret = sel?.rangeCount ? pointAt(sel.focusNode, sel.focusOffset) : null;
    const a = followPoint(before, now, from.i, from.off), b = followPoint(before, now, to.i, to.off);
    const same = textBetween(before, from, to) === textBetween(now, a, b), end = same ? b : a;   // 選到的字這期間被改過就不刪，圖放在它前面
    const stayed = !caret || [a, end].some((p) => p.i === caret.i && p.off === caret.off);
    let done: Point;
    if (apart) { commitMathEdit(); deactivate(true); pushUndo(); insertBlockAfter(a.i, md); done = { i: a.i + 1, off: md.length }; onEdited(); }
    else done = replaceInSource({ i: a.i, from: a.off, j: end.i, to: end.off, all: all && same }, md);
    before = current();
    const back = stayed ? done : followPoint(now, before, caret.i, caret.off);
    activate(back.i, back.off);
    from = to = done; apart = false; all = false;
  };
}

/** 表格裡的某一格。期間離開了那一格，就回去放。 */
function placeInCell(): PutImage {
  const before = current(), { i, cell: { r, c } } = tableEdit as unknown as { i: number; cell: { r: number; c: number } };
  return (md) => {
    const open = tableEdit as unknown as { i: number; cell: { r: number; c: number } } | null, here = followPoint(before, current(), i, 0).i;
    if (!open || open.i !== here || open.cell.r !== r || open.cell.c !== c) { exitTableEdit(); commitMathEdit(); deactivate(true); enterTableEdit(here, { r, c }); }
    document.execCommand('insertText', false, md);
    syncTableFromDOM(); onEdited();
  };
}
