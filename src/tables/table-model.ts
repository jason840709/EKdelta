import { setTableEdit, tableEdit } from '../core/edit-state.ts';
import { toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { activate, commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { markUndoPlace, pushUndo } from '../editor/history.ts';
import { Editing } from '../core/services/editing.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { markdownTableHasOuterPipes } from '../markdown/code-highlight.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { parseTableModel } from '../markdown/table-syntax.ts';
import { focusTableCell, tableEditHTML, twRestore } from './table-dom.ts';

export function enterTableEditBase(i, focusCell, skipUndo){
  if ((tableEdit && tableEdit.i === i) || blockType(blocks[i] ?? '') !== 'table') return;   // 不是表格的段落一旦當成表格開，離開時會被改寫
  if (blockType(blocks[i] ?? '') === 'table' && !markdownTableHasOuterPipes(blocks[i] ?? '')){
    /* Markdown 相容無外框表格：現有 table serializer 會補上外框 pipe。為遵守 exact-raw
       契約，CP162B1／CP162B2A 不讓 WYSIWYG table editor 靜默正規化，改開原始碼區塊。 */
    commitMathEdit();Editing.exitTableEdit();deactivate(true);if(!skipUndo)pushUndo();activate(i,0);
    toast('無外框表格以原始碼編輯，避免改寫原始格式');return;
  }
  commitMathEdit();
  Editing.exitTableEdit();
  deactivate(true);
  if (!skipUndo) pushUndo();
  const el = editor.children[i];
  if (!el) return;
  setTableEdit({ i, el, model: parseTableModel(blocks[i] ?? ''), cell: focusCell || { r: 0, c: 0 } });
  if (!skipUndo) markUndoPlace({ i, cell: { ...tableEdit.cell } });
  setSuppressSel(suppressSel + 1);
  el.className = 'block table-editing';
  el.innerHTML = tableEditHTML(tableEdit.model);
  twRestore(el);                                    /* CP57:欄寬套回 */
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  focusTableCell(tableEdit.cell.r, tableEdit.cell.c, true);
  Workbench.updateBlockInfo();
  schedulePaginate();
}
