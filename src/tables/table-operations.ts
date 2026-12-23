import { setTableEdit, tableEdit } from '../core/edit-state.ts';
import { isEN, toast } from '../core/i18n.ts';
import { blocks, inPaperMode, setSuppressSel, suppressSel } from '../core/state.ts';
import { onEdited, removeBlockAt } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { hideTblLayout, hideTblMenu, setTblLayoutEl, tblLayoutEl } from '../editor/popups.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { buildTableRaw, buildTableRawPadded, tableLayoutClean } from '../markdown/table-syntax.ts';
import { exitTableEdit, rebuildTableEdit, syncTableFromDOM } from './exact-table.ts';
import { applyTableLayoutDOM, twRestore, updateTblBarState } from './table-dom.ts';

/* CP49:表格結構操作核心 — 純函式(模型+游標進、新游標或 err 出),t10 測試行式抽取。
   對齊=Markdown md-align-gp 語意(同值再按=取消回預設);欄搬移連 align 一起搬
   (Markdown moveTableCol 有做 align splice,漏了就是換欄後對齊跟錯欄的 bug)。 */
export function applyTableOp(m, act, r, c){
  const nc = m.rows[0].length;
  const blank = () => Array(nc).fill('');
  if (act === 'rowAbove'){ const at = Math.max(1, r); m.rows.splice(at, 0, blank()); return { r: at, c }; }
  if (act === 'rowBelow'){ const at = r === 0 ? 1 : r + 1; m.rows.splice(at, 0, blank()); return { r: at, c }; }
  if (act === 'rowDel'){
    if (r === 0) return { err: '表頭列不可刪除' };
    if (m.rows.length <= 2) return { err: '至少保留一列內容' };
    m.rows.splice(r, 1); return { r: Math.min(r, m.rows.length - 1), c };
  }
  if (act === 'rowUp'){
    if (r === 0) return { err: '表頭列不可搬移' };
    if (r === 1) return { err: '已在內容第一列' };
    const t = m.rows[r - 1]; m.rows[r - 1] = m.rows[r]; m.rows[r] = t;
    return { r: r - 1, c };
  }
  if (act === 'rowDown'){
    if (r === 0) return { err: '表頭列不可搬移' };
    if (r >= m.rows.length - 1) return { err: '已在最後一列' };
    const t = m.rows[r + 1]; m.rows[r + 1] = m.rows[r]; m.rows[r] = t;
    return { r: r + 1, c };
  }
  if (act === 'colLeft'){ m.rows.forEach(row => row.splice(c, 0, '')); m.align.splice(c, 0, ''); if (m.layout) m.layout.cols = []; return { r, c }; }
  if (act === 'colRight'){ m.rows.forEach(row => row.splice(c + 1, 0, '')); m.align.splice(c + 1, 0, ''); if (m.layout) m.layout.cols = []; return { r, c: c + 1 }; }
  if (act === 'colDel'){
    if (nc <= 1) return { err: '至少保留一欄' };
    m.rows.forEach(row => row.splice(c, 1)); m.align.splice(c, 1); if (m.layout) m.layout.cols = [];
    return { r, c: Math.min(c, nc - 2) };
  }
  if (act === 'colPrev'){
    if (c === 0) return { err: '已在第一欄' };
    m.rows.forEach(row => { const t = row[c - 1]; row[c - 1] = row[c]; row[c] = t; });
    const a = m.align[c - 1]; m.align[c - 1] = m.align[c]; m.align[c] = a;
    if (m.layout && m.layout.cols && m.layout.cols.length === nc){ const w=m.layout.cols[c-1]; m.layout.cols[c-1]=m.layout.cols[c]; m.layout.cols[c]=w; }
    return { r, c: c - 1 };
  }
  if (act === 'colNext'){
    if (c >= nc - 1) return { err: '已在最後一欄' };
    m.rows.forEach(row => { const t = row[c + 1]; row[c + 1] = row[c]; row[c] = t; });
    const a = m.align[c + 1]; m.align[c + 1] = m.align[c]; m.align[c] = a;
    if (m.layout && m.layout.cols && m.layout.cols.length === nc){ const w=m.layout.cols[c+1]; m.layout.cols[c+1]=m.layout.cols[c]; m.layout.cols[c]=w; }
    return { r, c: c + 1 };
  }
  if (act === 'alignLeft' || act === 'alignCenter' || act === 'alignRight'){
    const x = act === 'alignLeft' ? 'left' : act === 'alignCenter' ? 'center' : 'right';
    m.align[c] = m.align[c] === x ? '' : x;
    return { r, c };
  }
  return null;
}
export function tableOp(act){
  if (!tableEdit) return;
  if (act === 'exit'){ exitTableEdit(); return; }
  if (act === 'tblDel'){ deleteTableBlock(); return; }
  if (act === 'singlePage'){ toggleTableSinglePage(); return; }  // CP119
  if (act === 'layoutPanel'){ showTblLayout(); return; }          // CP119
  if (act === 'reformat'){ reformatTable(); return; }            // CP50
  syncTableFromDOM();
  const { r, c } = tableEdit.cell;
  const res = applyTableOp(tableEdit.model, act, r, c);
  if (!res) return;
  if (res.err){ toast(res.err); return; }
  tableEdit.cell = { r: res.r, c: res.c };
  pushUndo();
  rebuildTableEdit();
}
/* CP49:刪除整個表格(Markdown md-delete-table)。先收齊儲存格未同步輸入再快照,
   ⌘Z 才能整表帶內容復原;唯一區塊時降為空段落(Markdown deleteTable 同款防呆)。 */
export function deleteTableBlock(){
  if (!tableEdit) return;
  syncTableFromDOM();
  const { i, el } = tableEdit;
  setTableEdit(null);
  hideTblMenu();
  hideTblLayout();
  pushUndo();
  if (blocks.length <= 1){
    blocks[i] = '';
    el.className = 'block';
    el.innerHTML = renderBlockHTML('');
  } else {
    el.className = 'block';
    removeBlockAt(i);
  }
  onEdited();
  toast('已刪除表格(⌘Z 可復原)');
}
/* CP50:重新格式化(指南 §7.2)— 欄寬對齊的一次性漂亮序列化,寫回後退出編輯
   (不走 exitTableEdit:其 sync 會以緊湊形覆蓋)。模型不變,可 ⌘Z。 */
export function reformatTable(){
  if (!tableEdit) return;
  hideTblMenu();
  hideTblLayout();
  syncTableFromDOM();
  const { i, el } = tableEdit;
  pushUndo();
  blocks[i] = buildTableRawPadded(tableEdit.model);
  setTableEdit(null);
  setSuppressSel(suppressSel + 1);
  el.className = 'block';
  el.innerHTML = renderBlockHTML(blocks[i]);
  twRestore(el);                                    /* CP57:欄寬套回 */
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  onEdited();
  toast('已重新格式化(欄寬對齊)');
}
export function tblLayoutOptions(vals, cur){
  return vals.map(v => '<option value="' + v[0] + '"' + (String(v[0]) === String(cur) ? ' selected' : '') + '>' + v[1] + '</option>').join('');
}
export function tblLayoutApply(patch){
  if (!tableEdit) return;
  syncTableFromDOM();
  if (!tableEdit.layoutUndo){ pushUndo(); tableEdit.layoutUndo = true; }
  const nc = tableEdit.model.rows[0].length;
  const x = tableLayoutClean(tableEdit.model.layout, nc);
  Object.keys(patch || {}).forEach(k => x[k] = patch[k]);
  tableEdit.model.layout = tableLayoutClean(x, nc);
  blocks[tableEdit.i] = buildTableRaw(tableEdit.model);
  applyTableLayoutDOM(tableEdit.el.querySelector('table.md-table'), tableEdit.model.layout);
  updateTblBarState();
  onEdited();
}
export function tblLayoutPreset(kind){
  if (kind === 'standard') tblLayoutApply({page:'auto',width:0,font:0,line:0,padX:-1,padY:-1});
  if (kind === 'compact')  tblLayoutApply({page:'auto',width:100,font:95,line:1.35,padX:8,padY:3});
  if (kind === 'tight')    tblLayoutApply({page:'auto',width:100,font:90,line:1.15,padX:6,padY:1});
  if (kind === 'single')   tblLayoutApply({page:'single',width:100,font:0,line:0,padX:-1,padY:-1});
  showTblLayout();
}
export function toggleTableSinglePage(){
  if (!tableEdit) return;
  const on = (tableEdit.model.layout || {}).page === 'single';
  tblLayoutApply({page:on ? 'auto' : 'single'});
  toast(on ? '已關閉填滿單頁' : (inPaperMode() ? '已開啟填滿單頁；完成表格編輯後會依 A4 版心適配' : '已開啟填滿單頁；Markdown 顯示緊湊預覽'));
}
export function showTblLayout(){
  if (!tableEdit) return;
  syncTableFromDOM();
  if (tblLayoutEl) tblLayoutEl.remove();
  const x = tableLayoutClean(tableEdit.model.layout, tableEdit.model.rows[0].length);
  const en = isEN();
  setTblLayoutEl(document.createElement('div'));
  tblLayoutEl.id = 'tbl-layout-panel';
  const note = inPaperMode()
    ? (en ? 'A4 mode: Single-page fit measures the real page body, moves the whole table to a clean page, then reduces spacing before font size. If the minimum still does not fit, normal row pagination is restored.' : 'A4 模式：填滿單頁會量測真實版心，先把整表移到完整頁，再先縮間距、最後才縮字；最低規格仍放不下時，安全回退為逐列跨頁。')
    : (en ? 'Markdown mode: the same settings are shown as a compact, width-aware preview. No A4 blank space or page jump is inserted; real single-page fitting starts only in Paper/TW_THESIS mode.' : 'Markdown 模式：同一組設定只顯示為緊湊、適寬預覽，不插入 A4 空白，也不強制跳頁；切到 Paper／TW_THESIS 後才執行真正的單頁量測。');
  tblLayoutEl.innerHTML =
    '<div class="tlp-head"><span>' + (en ? 'Table layout' : '表格版面') + '</span><button type="button" data-tlclose title="' + (en?'Close':'關閉') + '">×</button></div>' +
    '<div class="tlp-body"><div class="tlp-note">' + note + '</div>' +
    '<div class="tlp-presets">' +
      '<button type="button" data-tlpreset="standard">' + (en?'Standard':'標準') + '</button>' +
      '<button type="button" data-tlpreset="compact">' + (en?'Compact':'緊湊') + '</button>' +
      '<button type="button" data-tlpreset="tight">' + (en?'Tight':'極緊湊') + '</button>' +
      '<button type="button" data-tlpreset="single">' + (en?'Fit one page':'填滿單頁') + '</button></div>' +
    '<div class="tlp-grid">' +
      '<label>' + (en?'Pagination':'分頁方式') + '</label><select data-tlkey="page">' + tblLayoutOptions([['auto',en?'Automatic':'自動'],['keep',en?'Keep table together':'整表同頁'],['single',en?'Fit to one page':'填滿單頁']],x.page) + '</select>' +
      '<label>' + (en?'Table width':'表格寬度') + '</label><select data-tlkey="width">' + tblLayoutOptions([[0,en?'Automatic':'自動'],[75,'75%'],[90,'90%'],[100,'100%']],x.width) + '</select>' +
      '<label>' + (en?'Font size':'字體大小') + '</label><select data-tlkey="font">' + tblLayoutOptions([[0,en?'Automatic':'自動'],[100,'100%'],[95,'95%'],[90,'90%'],[85,'85%'],[80,'80%'],[75,'75%']],x.font) + '</select>' +
      '<label>' + (en?'Line height':'表格行距') + '</label><select data-tlkey="line">' + tblLayoutOptions([[0,en?'Automatic':'自動'],[1.7,'1.70'],[1.5,'1.50'],[1.35,'1.35'],[1.25,'1.25'],[1.15,'1.15'],[1.05,'1.05'],[1,'1.00']],x.line) + '</select>' +
      '<label>' + (en?'Column padding':'欄左右間距') + '</label><select data-tlkey="padX">' + tblLayoutOptions([[-1,en?'Automatic':'自動'],[15,'15 px'],[12,'12 px'],[10,'10 px'],[8,'8 px'],[6,'6 px'],[4,'4 px'],[2,'2 px']],x.padX) + '</select>' +
      '<label>' + (en?'Row padding':'列上下間距') + '</label><select data-tlkey="padY">' + tblLayoutOptions([[-1,en?'Automatic':'自動'],[6,'6 px'],[5,'5 px'],[4,'4 px'],[3,'3 px'],[2,'2 px'],[1,'1 px'],[0,'0 px']],x.padY) + '</select>' +
    '</div><p class="tlp-status">' + (en?'Column-edge dragging is now saved as percentages and survives theme changes and reopening.':'拖曳欄界後會保存為百分比；換主題、重開文件與切換版心都會保留。') + '</p>' +
    '<div class="tlp-foot"><button type="button" data-tlresetcols>' + (en?'Reset column widths':'重設欄寬') + '</button><button type="button" data-tlclose>' + (en?'Done':'完成') + '</button></div></div>';
  document.body.appendChild(tblLayoutEl);
  tblLayoutEl.addEventListener('mousedown', e => e.stopPropagation());
  tblLayoutEl.addEventListener('click', e => {
    const p = e.target.closest && e.target.closest('[data-tlpreset]');
    if (p){ e.preventDefault(); tblLayoutPreset(p.dataset.tlpreset); return; }
    if (e.target.closest && e.target.closest('[data-tlresetcols]')){ e.preventDefault(); tblLayoutApply({cols:[]}); showTblLayout(); return; }
    if (e.target.closest && e.target.closest('[data-tlclose]')){ e.preventDefault(); hideTblLayout(); return; }
  });
  tblLayoutEl.addEventListener('change', e => {
    const k = e.target && e.target.dataset ? e.target.dataset.tlkey : '';
    if (!k) return;
    let v = e.target.value;
    if (k !== 'page') v = Number(v);
    tblLayoutApply({[k]:v});
  });
  const tr = tableEdit.el.querySelector('table.md-table').getBoundingClientRect();
  tblLayoutEl.style.left = Math.max(8, Math.min(innerWidth - 368, tr.right - 360)) + 'px';
  tblLayoutEl.style.top = Math.max(8, Math.min(innerHeight - 628, tr.top + 38)) + 'px';
}
