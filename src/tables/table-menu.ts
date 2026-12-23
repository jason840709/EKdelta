import {
  editContextBump,
  peIndex,
  setMathEditEl,
  setMathEditInfo,
  setPeContext,
  setPeIndex,
  setPeOriginal,
  setTableEdit,
  tableEdit,
} from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { pushUndo } from '../editor/history.ts';
import { hideImgBar } from '../editor/image-toolbar.ts';
import { hideMathPreview } from '../editor/math-preview.ts';
import { hideCtxMenu, hideTblLayout, hideTblMenu, setTblMenuEl, tblMenuEl } from '../editor/popups.ts';
import { rebuildTableEdit, syncTableFromDOM } from './exact-table.ts';
import { focusTableCell } from './table-dom.ts';
import { tableOp } from './table-operations.ts';

export function showTblMenu(x, y){
  if (!tblMenuEl){
    setTblMenuEl(document.createElement('div'));
    tblMenuEl.className = 'tbl-menu';
    const b = (act, label) => `<button type="button" data-tact="${act}" tabindex="-1">${label}</button>`;
    tblMenuEl.innerHTML =
      b('rowAbove', '上方插入列') + b('rowBelow', '下方插入列 ⌘Enter') + b('rowDel', '刪除目前列 ⌘⇧⌫') +
      b('rowUp', '列上移 ⌥↑') + b('rowDown', '列下移 ⌥↓') +
      '<div class="tm-sep"></div>' +
      b('colLeft', '左方插入欄') + b('colRight', '右方插入欄') + b('colDel', '刪除目前欄') +
      b('colPrev', '欄左移 ⌥←') + b('colNext', '欄右移 ⌥→') +
      '<div class="tm-sep"></div>' +
      b('singlePage', '切換填滿單頁') + b('layoutPanel', '表格版面…') +
      b('reformat', '重新格式化(欄寬對齊)') +
      b('tblDel', '刪除整個表格');
    document.body.appendChild(tblMenuEl);
    tblMenuEl.addEventListener('mousedown', e => e.preventDefault());
    tblMenuEl.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('[data-tact]');
      if (!t) return;
      e.preventDefault(); e.stopPropagation();
      hideTblMenu();
      tableOp(t.dataset.tact);
    });
  }
  tblMenuEl.style.display = 'block';
  tblMenuEl.style.left = Math.min(x, innerWidth - tblMenuEl.offsetWidth - 8) + 'px';
  tblMenuEl.style.top = Math.min(y, innerHeight - tblMenuEl.offsetHeight - 8) + 'px';
}
export function moveCellRow(d, createIfEnd){
  if (!tableEdit) return;
  syncTableFromDOM();
  const { r, c } = tableEdit.cell;
  const nr = r + d;
  if (nr < 0) return;
  if (nr >= tableEdit.model.rows.length){
    if (!createIfEnd) return;
    pushUndo();
    tableEdit.model.rows.push(Array(tableEdit.model.rows[0].length).fill(''));
    tableEdit.cell = { r: nr, c };
    rebuildTableEdit();
    return;
  }
  focusTableCell(nr, c, true);
}
export function tabMoveCell(back){
  if (!tableEdit) return;
  syncTableFromDOM();
  const m = tableEdit.model, nc = m.rows[0].length;
  let idx = tableEdit.cell.r * nc + tableEdit.cell.c + (back ? -1 : 1);
  if (idx < 0) idx = 0;
  if (idx >= m.rows.length * nc){
    pushUndo();
    m.rows.push(Array(nc).fill(''));
    tableEdit.cell = { r: m.rows.length - 1, c: 0 };
    rebuildTableEdit();
    return;
  }
  focusTableCell(Math.floor(idx / nc), idx % nc, true);
}
/* 換文件 / 套用快照 / 進原始碼模式前:直接清空編輯狀態(DOM 即將整批重建,不需個別復原) */
export function resetEditModes(){
  editContextBump('resetEditModes');
  setMathEditEl(null); setMathEditInfo(null);
  setTableEdit(null);
  if (typeof hideTblMenu === 'function') hideTblMenu();   // CP49:重掛前收表格選單
  if (typeof hideTblLayout === 'function') hideTblLayout(); // CP119:重掛前收表格版面面板
  if (typeof hideCtxMenu === 'function') hideCtxMenu();   // CP59:重掛前收右鍵選單
  if (typeof Workbench.qoClose === 'function') Workbench.qoClose();           // CP63:重掛前收快速開檔
  hideMathPreview();
  hideImgBar();
  if (typeof peIndex !== 'undefined' && peIndex >= 0){
    setPeIndex(-1); setPeOriginal(null); setPeContext(null);
    const p = document.querySelector('#pe-panel');
    if (p) p.classList.add('pe-hidden');
  }
}
