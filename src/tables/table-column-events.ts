/* 拖曳調整欄寬。 */
import { tableEdit } from '../core/edit-state.ts';
import { blocks, editor } from '../core/state.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { blockIndexOf } from '../editor/rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { viewZoomFactor } from '../layout/zoom.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { buildTableRaw, parseTableModel, tableLayoutClean } from '../markdown/table-syntax.ts';
import { syncTableFromDOM, twTableAt } from './exact-table.ts';
import { setTwDrag, setTwHover, twApplyDrag, twDrag, twEdges, twHover, twZone } from './table-columns.ts';
import { applyTableLayoutDOM, twApply, twFirstRowCells, twMeasure, twStore } from './table-dom.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
editor.addEventListener('mousemove', function(e){
  if (twDrag) return;
  const table = twTableAt(e.target);
  if (twHover && twHover.table !== table) twHover.table.classList.remove('tw-hot');
  if (!table){ setTwHover(null); return; }
  const left = table.getBoundingClientRect().left, z = Math.max(.01, viewZoomFactor());
  const k = twZone((e.clientX - left) / z, twEdges(twMeasure(table)), 5 / z);
  table.classList.toggle('tw-hot', k >= 0);
  setTwHover(k >= 0 ? { table: table, k: k } : null);
});
editor.addEventListener('mousedown', function(e){
  if (e.button !== 0 || !twHover) return;
  const table = twTableAt(e.target);
  if (!table || table !== twHover.table) return;
  const left = table.getBoundingClientRect().left, z = Math.max(.01, viewZoomFactor());
  const w0 = twMeasure(table);
  const k = twZone((e.clientX - left) / z, twEdges(w0), 5 / z);
  if (k < 0) return;
  e.preventDefault(); e.stopPropagation();
  setTwDrag({ table: table, k: k, x0: e.clientX, w0: w0, armed:false });
  table.classList.add('tw-drag');
}, true);
document.addEventListener('mousemove', function(e){
  if (!twDrag) return;
  const dx = (e.clientX - twDrag.x0) / Math.max(.01, viewZoomFactor());
  if (!twDrag.armed && Math.abs(dx) >= 1){ pushUndo(); twDrag.armed = true; }
  twApply(twDrag.table, twApplyDrag(twDrag.w0, twDrag.k, dx, 40));
}, true);
document.addEventListener('mouseup', function(){
  if (!twDrag) return;
  const table = twDrag.table;
  table.classList.remove('tw-drag');
  const blockEl = table.closest('.block');
  const widths = twMeasure(table);
  if (blockEl) twStore.set(blockEl, { n: twFirstRowCells(table).length, w: widths });
  if (twDrag.armed && blockEl){
    const bi = blockIndexOf(blockEl);
    if (bi >= 0 && blockType(blocks[bi] || '') === 'table'){
      if (tableEdit && tableEdit.el === blockEl) syncTableFromDOM();
      const m = tableEdit && tableEdit.el === blockEl ? tableEdit.model : parseTableModel(blocks[bi]);
      const total = Math.max(1, widths.reduce((a,b)=>a+b,0));
      const cols = widths.map(v => Math.round(v / total * 1000) / 10);
      cols[cols.length - 1] = Math.round((100 - cols.slice(0,-1).reduce((a,b)=>a+b,0)) * 10) / 10;
      const edW = Math.max(1, editor.getBoundingClientRect().width / Math.max(.01, viewZoomFactor()));
      m.layout = tableLayoutClean(m.layout, widths.length);
      m.layout.cols = cols;
      m.layout.width = Math.max(75, Math.min(100, Math.round(total / edW * 100)));
      blocks[bi] = buildTableRaw(m);
      applyTableLayoutDOM(table, m.layout);
      if (tableEdit && tableEdit.el === blockEl) tableEdit.model = m;
      onEdited();
    }
  }
  schedulePaginate();   /* CP77:欄寬變更 → 重分頁使跨頁表頭浮層同步 */
  setTwDrag(null);
}, true);
}
