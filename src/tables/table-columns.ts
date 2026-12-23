import { setTableEdit, tableEdit } from '../core/edit-state.ts';
import { blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { cp162Schedule } from '../editor/containers/projection.ts';
import { Editing } from '../core/services/editing.ts';
import { hideTblLayout, hideTblMenu } from '../editor/popups.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { buildTableRaw } from '../markdown/table-syntax.ts';
import { focusTableCell, tableEditHTML, twRestore } from './table-dom.ts';

export function syncTableFromDOMBase(){
  if (!tableEdit) return;
  tableEdit.el.querySelectorAll('[data-r]').forEach(cell => {
    const r = +cell.dataset.r, c = +cell.dataset.c;
    if (tableEdit.model.rows[r]) tableEdit.model.rows[r][c] = cell.textContent.replace(/\n+/g, ' ').trim();
  });
  blocks[tableEdit.i] = buildTableRaw(tableEdit.model);
}
export function rebuildTableEditBase(){
  const m = tableEdit.model;
  const r = Math.min(tableEdit.cell.r, m.rows.length - 1);
  const c = Math.min(tableEdit.cell.c, m.rows[0].length - 1);
  setSuppressSel(suppressSel + 1);
  tableEdit.el.innerHTML = tableEditHTML(m);
  twRestore(tableEdit.el);                          /* CP57:欄寬套回(欄數變 → 自動放棄) */
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  blocks[tableEdit.i] = buildTableRaw(m);
  focusTableCell(r, c, true);
  onEdited();
}
export function exitTableEditBase(){
  if (!tableEdit) return;
  hideTblMenu();                                    // CP49
  hideTblLayout();                                  // CP119
  Editing.syncTableFromDOM();
  const { i, el } = tableEdit;
  setTableEdit(null);
  setSuppressSel(suppressSel + 1);
  el.className = 'block';
  el.innerHTML = renderBlockHTML(blocks[i]);
  twRestore(el);                                    /* CP57:欄寬套回 */
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  onEdited();
}
/* ===== CP119/CP57:表格欄寬拖曳（即時 px、放手後持久百分比） =====
   拖曳途中仍沿用 CP57 的 px colgroup，維持 Excel 式即時手感；mouseup 後把各欄
   換算為百分比與表格寬度，寫入 ekdeta-html-table 隱藏註解。換主題、重開文件、
   Markdown/A4 版心切換時都能重建；結構增刪欄會安全清掉舊比例，欄左右搬移則跟著搬。
   twStore 保留作舊 session 相容備援，持久 colgroup 存在時 twRestore 不再覆蓋。 */
export function twZone(x, edges, tol){
  const t = tol == null ? 5 : tol;
  for (let k = 0; k < edges.length; k++)
    if (Math.abs(x - edges[k]) <= t) return k;
  return -1;
}
export function twApplyDrag(widths, k, dx, min){
  const m = min == null ? 40 : min;
  const w = widths.slice();
  if (k < 0 || k >= w.length) return w;
  w[k] = Math.max(m, Math.round(widths[k] + dx));
  return w;
}
export function twEdges(widths){
  const out = [];
  let s = 0;
  widths.forEach(function(v){ s += v; out.push(s); });
  return out;
}
export let twHover = null, twDrag = null;
export function twTableAtBase(target){
  const cell = target && target.closest ? target.closest('th,td') : null;
  if (!cell) return null;
  const table = cell.closest('table.md-table');
  if (!table || !editor.contains(table)) return null;
  return table;
}
export function exitTableEditLayer1(){const r=exitTableEditBase();cp162Schedule();return r;}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setTwDrag(value) { twDrag = value; return value; }
export function setTwHover(value) { twHover = value; return value; }
