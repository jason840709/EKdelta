/* 表格編輯畫面的產生、欄寬與焦點。 */
import { tableEdit } from '../core/edit-state.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { setSuppressSel, suppressSel } from '../core/state.ts';
import { viewZoomFactor } from '../layout/zoom.ts';
import {
  tableLayoutAttrs,
  tableLayoutClean,
  tableLayoutColgroup,
  tableLayoutIsDefault,
} from '../markdown/table-syntax.ts';

/* CP49:對齊三鈕 active 態 ← 目前欄的 align(Markdown showAlignCol 對應) */
export function updateTblBarState(){
  if (!tableEdit) return;
  const bar = tableEdit.el.querySelector('.tbl-bar');
  if (!bar) return;
  const a = tableEdit.model.align[tableEdit.cell.c] || '';
  const want = a ? 'align' + a[0].toUpperCase() + a.slice(1) : '';
  bar.querySelectorAll('.tb-al').forEach(x => x.classList.toggle('active', x.dataset.tact === want));
  const one = bar.querySelector('[data-tact="singlePage"]');
  if (one) one.classList.toggle('active', (tableEdit.model.layout || {}).page === 'single');
}
export const twStore = new WeakMap();      /* 區塊元素 → { n:欄數, w:[px…] } */
export function twFirstRowCells(table){
  const tr = table.querySelector('tr');
  return tr ? Array.prototype.slice.call(tr.children) : [];
}
export function twMeasure(table){
  const z = Math.max(.01, viewZoomFactor());
  return twFirstRowCells(table).map(function(c){ return Math.round(c.getBoundingClientRect().width / z); });
}
export function twApply(table, widths){
  let cg = table.querySelector('colgroup');
  const n = twFirstRowCells(table).length;
  if (!cg){
    cg = document.createElement('colgroup');
    for (let i = 0; i < n; i++) cg.appendChild(document.createElement('col'));
    table.insertBefore(cg, table.firstChild);
  }
  const cols = cg.children;
  let sum = 0;
  for (let i = 0; i < cols.length && i < widths.length; i++){
    cols[i].style.width = widths[i] + 'px';
    sum += widths[i];
  }
  table.style.tableLayout = 'fixed';
  table.style.width = sum + 'px';
}
export function twRestore(blockEl){
  if (!blockEl) return;
  const table = blockEl.querySelector('table.md-table');
  if (!table) return;
  if (table.dataset.tcols === '1') return;           // CP119:持久比例已由 renderer 套好
  const rec = twStore.get(blockEl);
  if (!rec) return;
  if (twFirstRowCells(table).length !== rec.n){ twStore.delete(blockEl); return; }
  twApply(table, rec.w);
}
export function applyTableLayoutDOM(table, layout){
  if (!table) return;
  const nc = Math.max(1, twFirstRowCells(table).length || 1), x = tableLayoutClean(layout, nc);
  ['tlayout','tpage','twidth','tfont','tline','tpadx','tpady','tcols'].forEach(k => delete table.dataset[k]);
  ['--tbl-width','--tbl-font-scale','--tbl-line','--tbl-pad-x','--tbl-pad-y',
   '--tbl-auto-width','--tbl-auto-font','--tbl-auto-line','--tbl-auto-pad-x','--tbl-auto-pad-y','--tbl-auto-margin'].forEach(k => table.style.removeProperty(k));
  delete table.dataset.tsingleOk; delete table.dataset.tsingleFailed; delete table.dataset.tsingleProfile;
  table.style.removeProperty('width');
  let cg = table.querySelector(':scope > colgroup');
  if (tableLayoutIsDefault(x, nc)){
    if (cg) cg.remove();
    table.style.removeProperty('table-layout'); table.style.removeProperty('width');
    return;
  }
  table.dataset.tlayout = '1'; table.dataset.tpage = x.page;
  if (x.width){ table.dataset.twidth = String(x.width); table.style.setProperty('--tbl-width', x.width + '%'); }
  if (x.font){ table.dataset.tfont = String(x.font); table.style.setProperty('--tbl-font-scale', String(x.font / 100)); }
  if (x.line){ table.dataset.tline = String(x.line); table.style.setProperty('--tbl-line', String(x.line)); }
  if (x.padX >= 0){ table.dataset.tpadx = String(x.padX); table.style.setProperty('--tbl-pad-x', x.padX + 'px'); }
  if (x.padY >= 0){ table.dataset.tpady = String(x.padY); table.style.setProperty('--tbl-pad-y', x.padY + 'px'); }
  if (x.cols.length){
    table.dataset.tcols = '1';
    if (!cg){ cg = document.createElement('colgroup'); table.insertBefore(cg, table.firstChild); }
    while (cg.children.length < nc) cg.appendChild(document.createElement('col'));
    while (cg.children.length > nc) cg.lastElementChild.remove();
    x.cols.forEach((v,i) => cg.children[i].style.width = v + '%');
    table.style.tableLayout = 'fixed';
  } else if (cg){ cg.remove(); table.style.removeProperty('table-layout'); }
}
export function tblToolbarHTML(){
  const b = (act, label, title, cls?) =>
    `<button type="button" data-tact="${act}"${cls ? ` class="${cls}"` : ''} title="${title}" tabindex="-1">${label}</button>`;
  return `<div class="tbl-bar" contenteditable="false">` +
    b('rowAbove', '↑＋列', '在目前列上方插入一列') +
    b('rowBelow', '↓＋列', '在目前列下方插入一列(⌘Enter)') +
    b('rowDel',   '－列',  '刪除目前列(⌘⇧⌫)') +
    `<span class="tb-sep"></span>` +
    b('colLeft',  '←＋欄', '在目前欄左方插入一欄') +
    b('colRight', '→＋欄', '在目前欄右方插入一欄') +
    b('colDel',   '－欄',  '刪除目前欄') +
    `<span class="tb-sep"></span>` +
    b('alignLeft',   '左', '本欄靠左(再按取消)', 'tb-al') +
    b('alignCenter', '中', '本欄置中(再按取消)', 'tb-al') +
    b('alignRight',  '右', '本欄靠右(再按取消)', 'tb-al') +
    `<span class="tb-sep"></span>` +
    b('singlePage', '單頁', '填滿單頁：Markdown 顯示緊湊預覽，A4 模式實際整頁適配', 'tb-page') +
    b('layoutPanel', '版面…', '設定寬度、字級、行距、儲存格間距與分頁方式') +
    `<span class="tb-sep"></span>` +
    b('tblDel', '刪表', '刪除整個表格') +
    b('exit',  '完成', '完成表格編輯(Esc)') +
    `</div>`;
}
export function tableEditCellHTML(c){
  const h = escapeHtml(c);
  return h || '<br data-table-empty-line="1">';
}
export function tableEditHTML(m){
  /* Avoid Chromium inserting U+00A0 between two typed spaces. */
  const spaces = tableEdit?.cp162dExact ? 'white-space:pre-wrap;' : '';
  const at = c => {
    const style = spaces + (m.align[c] ? 'text-align:'+m.align[c] : '');
    return style ? ' style="' + style + '"' : '';
  };
  const nc = m.rows[0].length;
  let h = tblToolbarHTML() + '<table class="md-table"' + tableLayoutAttrs(m.layout, nc) + '>' +
          tableLayoutColgroup(m.layout, nc) + '<thead><tr>';
  m.rows[0].forEach((c, ci) =>
    h += `<th contenteditable="true" tabindex="-1" data-r="0" data-c="${ci}"${at(ci)}>${tableEditCellHTML(c)}</th>`);
  h += '</tr></thead><tbody>';
  for (let r = 1; r < m.rows.length; r++){
    h += '<tr>';
    m.rows[r].forEach((c, ci) =>
      h += `<td contenteditable="true" tabindex="-1" data-r="${r}" data-c="${ci}"${at(ci)}>${tableEditCellHTML(c)}</td>`);
    h += '</tr>';
  }
  return h + '</tbody></table>';
}
export function focusTableCell(r, c, toEnd){
  if (!tableEdit) return;
  const cell = tableEdit.el.querySelector(`[data-r="${r}"][data-c="${c}"]`);
  if (!cell) return;
  tableEdit.cell = { r, c };
  setSuppressSel(suppressSel + 1);
  const rg = document.createRange();
  rg.selectNodeContents(cell); rg.collapse(!toEnd);
  const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
  cell.focus();
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  updateTblBarState();
}
