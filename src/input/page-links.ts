import { tableEdit } from '../core/edit-state.ts';
import { editor } from '../core/state.ts';
import { hideTblLayout, hideTblMenu, tblLayoutOpen, tblMenuOpen } from '../editor/popups.ts';
import { updateTblBarState } from '../tables/table-dom.ts';
import { showTblMenu } from '../tables/table-menu.ts';
import { tableOp } from '../tables/table-operations.ts';
import { twthesisNavigate } from '../thesis/contents.ts';
import { reveal } from '../editor/offscreen.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
/* 工具列點擊(capture,先於連結/核取處理)與儲存格焦點追蹤 */
/* CP121:目錄頁碼跳轉 — capture 階段攔截，避免論文覆蓋式編輯把目錄 block 打開。
   標準 href/id 保留在 DOM；CP123 會在向量與點陣 PDF 輸出時保存同一組目的地。 */
editor.addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a.twthesis-nav-link');
  if (!a) return;
  e.preventDefault(); e.stopImmediatePropagation();
  twthesisNavigate((a as HTMLElement).dataset.twthesisNavKind, Number((a as HTMLElement).dataset.twthesisNavIndex));
}, true);
editor.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a.twthesis-nav-link');
  if (!a) return;
  e.preventDefault(); e.stopImmediatePropagation();
  twthesisNavigate((a as HTMLElement).dataset.twthesisNavKind, Number((a as HTMLElement).dataset.twthesisNavIndex));
}, true);
/* CP17:點引用 [[N]] → 捲動到對應參考文獻並淡綠高亮(捕獲相位優先於論文覆蓋式編輯) */
editor.addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('.twthesis-citelink');
  if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const ref = document.getElementById('twthesis-ref-' + (a as HTMLElement).dataset.ref);
  if (!ref) return;
  reveal(ref, { behavior: 'smooth', block: 'center' });
  editor.querySelectorAll('.twthesis-cite-hit').forEach(x => x.classList.remove('twthesis-cite-hit'));
  ref.classList.add('twthesis-cite-hit');
  setTimeout(() => ref.classList.remove('twthesis-cite-hit'), 1800);
}, true);
editor.addEventListener('click', e => {
  const tb = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('[data-tact]');
  if (tb && tableEdit){ e.preventDefault(); e.stopPropagation(); tableOp((tb as HTMLElement).dataset.tact); }
}, true);
editor.addEventListener('focusin', e => {
  if (tableEdit && (e.target as HTMLElement).dataset && (e.target as HTMLElement).dataset.r !== undefined){
    tableEdit.cell = { r: +(e.target as HTMLElement).dataset.r, c: +(e.target as HTMLElement).dataset.c };
    updateTblBarState();                            // CP49:游標換欄 → 對齊鈕 active 同步
  }
});
/* CP49:表格編輯中右鍵 → 結構操作選單(使用既有 右鍵 table 選單)。
   先以右鍵落點更新 cell(未 focus 的儲存格 focusin 不會先觸發)。 */
editor.addEventListener('contextmenu', e => {
  if (!tableEdit || !tableEdit.el.contains(e.target)) return;
  e.preventDefault();
  const cell = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('[data-r]');
  if (cell) tableEdit.cell = { r: +(cell as HTMLElement).dataset.r, c: +(cell as HTMLElement).dataset.c };
  updateTblBarState();
  showTblMenu(e.clientX, e.clientY);
});
document.addEventListener('mousedown', e => {       // CP49/CP119:點浮層外 → 關
  if (tblMenuOpen() && !((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('.tbl-menu'))) hideTblMenu();
  if (tblLayoutOpen() && !((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('#tbl-layout-panel'))) hideTblLayout();
}, true);
addEventListener('scroll', () => { hideTblMenu(); hideTblLayout(); }, true);
}
