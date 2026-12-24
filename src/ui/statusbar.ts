import { isBuiltinFile } from '../core/builtin-files.ts';
import { tableEdit } from '../core/edit-state.ts';
import { TT, activeFile, isEN } from '../core/i18n.ts';
import {
  $,
  activeIndex,
  blocks,
  editor,
  saveTimer,
  setSaveTimer,
  setUiTimer,
  settings,
  uiTimer,
} from '../core/state.ts';
import { currentBlocks } from '../document/current-text.ts';
import { content } from '../editor/hollow.ts';
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
import { losslessScheduleSync } from '../document/lossless-bridge.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { saveNow } from '../storage/workspace.ts';
import { fhApply, findOpen } from './find.ts';
import { renderSidebar } from './sidebar.ts';
import { cntText, countBlocks } from './word-count.ts';

/* ---------- §11 狀態列 / 標題 ---------- */
export function updateCounts(){
  if (selCountOn) return; /* CP69：選取統計顯示中勿覆寫（清除選取時 selCountSync 回呼本函式復原） */
  const c = countBlocks(currentBlocks());
  $('#word-count').textContent = isEN()
    ? `${c.n} words · ${c.chars} chars`
    : `${c.n} 字 · ${c.chars} 字元`;
}
/** 跨過這麼多段的選取，中間各段從原稿算，和整份文件的統計同一套算法：遠處的段落不一定有內容在畫面上。 */
const MANY = 400;
function countSelected(sel: Selection | null): { n: number; chars: number } | null {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0), { startContainer: from, endContainer: to } = range;
  if (!editor.contains(range.commonAncestorContainer)) return null;
  const first = from === editor ? editor.children[range.startOffset] : blockElOf(from), last = to === editor ? editor.children[range.endOffset - 1] : blockElOf(to);
  const a = first ? blockIndexOf(first) : -1, b = last ? blockIndexOf(last) : -1;
  if (a < 0 || b - a <= MANY) {
    for (let el: Element | null = first, k = a; el && k <= b; k++, el = el.nextElementSibling) content(el);
    const text = sel.toString();
    return text ? cntText(text) : null;
  }
  const ends = [range.cloneRange(), range.cloneRange()];
  if (from !== editor) ends[0].setEnd(first, first.childNodes.length);
  if (to !== editor) ends[1].setStart(last, 0);
  const { n, chars } = countBlocks(currentBlocks().map((raw, k) => ((from === editor ? k >= a : k > a) && (to === editor ? k <= b : k < b) ? raw : '')));
  const [x, y] = ends.map((r, k) => cntText((k ? to : from) === editor ? '' : r.toString()));
  return { n: n + x.n + y.n, chars: chars + x.chars + y.chars };
}
/* ---------- §11b 選取範圍字數統計（CP69）----------
   純函式 cntText 供測試抽取（t30）；計數方言與整份統計同源同式。
   selectionchange 節流 150ms；只讀選取、只寫 #word-count，不碰編輯態。 */
export let selCountOn = false, selCountTimer = null;
export function selCountSync(){
  const c = countSelected(getSelection());
  if (c){
    selCountOn = true;
    $('#word-count').textContent = isEN()
      ? `${c.n} words · ${c.chars} chars selected`
      : `已選 ${c.n} 字 · ${c.chars} 字元`;
  } else if (selCountOn){
    selCountOn = false;
    updateCounts();
  }
}
export function updateBlockInfo(){
  const names = isEN()
    ? { p:'Paragraph', h:'Heading', quote:'Quote', ul:'List', ol:'List', task:'Task',
        code:'Code', table:'Table', math:'Math', hr:'Divider', empty:'Blank' }
    : { p:'段落', h:'標題', quote:'引言', ul:'清單', ol:'清單', task:'任務',
        code:'程式碼', table:'表格', math:'公式', hr:'分隔線', empty:'空白' };
  const cur = TT('目前：','Current: ');
  $('#block-info').textContent =
    tableEdit ? cur + TT('表格（編輯中）','Table (editing)') :
    activeIndex >= 0 ? cur + (names[blockType(blocks[activeIndex] ?? '')] || '') : '';
}
export function updateTitle(){
  const f = activeFile();
  $('#doc-name').textContent = f ? f.name : '未命名.md';
  document.title = (f ? f.name : 'EKdelta') + ' — EKdelta';
}
export function markDirty(){
  document.body.classList.add('dirty');
  const s = $('#save-state');
  if (isBuiltinFile(activeFile())){
    s.textContent = TT('暫時修改','Temporary edit'); s.className = 'unsaved';
  } else {
    s.textContent = TT('未儲存','Unsaved'); s.className = 'unsaved';
  }
}
export function markSaved(){
  document.body.classList.remove('dirty');
  const s = $('#save-state'); s.textContent = TT('已儲存','Saved'); s.className = 'saved';
}
/* CP14:語言切換時依目前狀態重刷儲存標籤 */
export function markSavedState(){
  document.body.classList.contains('dirty') ? markDirty() : markSaved();
}

/* 編輯後的統一排程:計數/大綱節流、自動儲存 */
export function onEditedBase(skipDirty){
  schedulePaginate();                     // 論文模式:內容變動 → 重新分頁(CP6)
  losslessScheduleSync('edit');            // CP98:以最小差異同步 exact raw 影子核心
  if (!skipDirty) markDirty();
  clearTimeout(uiTimer);
  setUiTimer(setTimeout(() => { updateCounts(); if (settings.sidebarTab==='outline' || settings.sidebarTab==='search') renderSidebar(); /* CP61:搜尋結果隨編輯刷新 */ if (findOpen()) fhApply(); /* CP67:尋找高亮隨編輯刷新 */ updateBlockInfo(); }, 250));
  clearTimeout(saveTimer);
  setSaveTimer(setTimeout(saveNow, 1200));
}
export function scheduleUI(){ clearTimeout(uiTimer); setUiTimer(setTimeout(updateBlockInfo, 60)); }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
document.addEventListener('selectionchange', () => {
  clearTimeout(selCountTimer);
  selCountTimer = setTimeout(selCountSync, 150);
});
}
