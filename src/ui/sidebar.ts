/* 側邊欄：檔案、大綱、搜尋三個分頁。 */
import { BUILTIN_DOC_ORDER, isBuiltinFile } from '../core/builtin-files.ts';
import { TT } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, $$, activeId, files, settings } from '../core/state.ts';
import { deleteFile, renameFile, switchFile } from '../documents/files.ts';
import { cmdSidebar } from '../source/source-view.ts';
import { renderOutlinePane } from './outline.ts';
import { renderSearchPane } from './search-pane.ts';

/* ---------- §10 側邊欄 ---------- */
/* CP118:側邊欄頁籤的單一同步入口。
   sidebarTab 會進持久化設定；啟動／還原備份時 DOM 仍保留 HTML 初始的 files.on，
   舊版 renderSidebar() 只畫內容、不校正頁籤樣式，因而可能出現「檔案」亮著但內容是大綱。
   每次渲染先消毒狀態並同步三個頁籤，再依同一個 tab 畫面板，避免標籤與內容分離。 */
export const SIDEBAR_TABS = ['files', 'outline', 'search'];
export function syncSidebarTabState(){
  const tab = SIDEBAR_TABS.includes(settings.sidebarTab) ? settings.sidebarTab : 'files';
  settings.sidebarTab = tab;
  $$('.sb-tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
  return tab;
}
export function switchTab(tab){
  settings.sidebarTab = tab;
  renderSidebar();
}
export function openGlobalSearch(){
  if (!settings.sidebar) cmdSidebar();
  switchTab('search');
  const inp = $('#fs-input');
  if (inp){ inp.focus(); inp.select(); }
}

/* 檔案列表：每份文件的那一列建好就留著，之後只改名稱、目前文件的標示，以及增減的列。
   幾百份文件時，切換文件不必把整個列表重畫一次。
   鍵是文件編號；介面語言會影響提示文字，換語言就全部重建。 */
interface FileRow { row: HTMLElement; label: HTMLElement; name: string; builtin: boolean; measured: boolean }
let fileRows = new Map<string, FileRow>(), fileRowsLang = '';
let fileSeparator: HTMLElement | null = null;
/** 目前列表是照哪些文件畫的，以及標示著「目前文件」的是哪一份。 */
let filesShown = { list: [] as { file: any; name: string }[], active: null as string | null };
function makeFileRow(f, builtin): FileRow {
  const row = document.createElement('div');
  row.className = 'file-item' + (builtin ? ' builtin' : '');
  row.title = builtin ? TT('內建文件：可暫時編輯，切換文件後恢復目前版本原文','Built-in document: editable temporarily; restored after switching files') : '';
  row.innerHTML = `<svg class="fi-icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>` +
    `<span class="fi-name">${escapeHtml(f.name)}</span>` +
    (builtin ? '' : `<span class="fi-x" title="${TT('關閉檔案','Close file')}">×</span>`);
  const id = f.id;
  row.addEventListener('click', e => {
    if (!builtin && (e.target as HTMLElement).classList.contains('fi-x')){ deleteFile(id); return; }
    switchFile(id);
  });
  if (!builtin) row.addEventListener('dblclick', () => renameFile(id));
  return { row, label: row.querySelector('.fi-name'), name: f.name, builtin, measured: false };
}
/** 離開檔案列表前，記下每一列實際多高。再回來時，看不到的列就先留好同樣的高度、不排裡面的字，
    捲動範圍和全部排好時完全一樣。名稱用的文字不同，列高會差一兩個像素，所以要逐列量。 */
function rememberRowHeights(){
  const fresh = [...fileRows.values()].filter(item => !item.measured && item.row.isConnected);
  if (!fresh.length) return;
  const style = getComputedStyle(fresh[0].row), padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const heights = fresh.map(item => item.row.getBoundingClientRect().height);
  fresh.forEach((item, i) => {
    if (!heights[i]) return;
    item.measured = true;
    item.row.style.containIntrinsicBlockSize = `${heights[i] - padding}px`;
    item.row.style.contentVisibility = 'auto';
  });
}
function renderFileList(body: HTMLElement): void {
  if (fileRowsLang !== settings.lang){ fileRows = new Map(); fileRowsLang = settings.lang; }
  /* 最常見的情形：文件都沒變，只是換了目前這一份。 */
  const { list, active } = filesShown, next = fileRows.get(activeId ?? '');
  if (next && next.row.parentNode === body && fileRows.size === files.length && list.length === files.length && files.every((f, i) => f === list[i].file && f.name === list[i].name)){
    if (active !== activeId){ fileRows.get(active ?? '')?.row.classList.remove('on'); next.row.classList.add('on'); }
    filesShown.active = activeId;
    return;
  }
  const kept = new Map<string, FileRow>(), order: HTMLElement[] = [];
  const show = f => {
    const builtin = isBuiltinFile(f);
    let item = kept.has(f.id) ? undefined : fileRows.get(f.id);   // 編號萬一重複，後面的另外建一列
    if (!item || item.builtin !== builtin) item = makeFileRow(f, builtin);
    if (!kept.has(f.id)) kept.set(f.id, item);
    if (item.name !== f.name){
      item.name = f.name; item.label.innerHTML = escapeHtml(f.name);
      item.measured = false; item.row.style.contentVisibility = item.row.style.containIntrinsicBlockSize = '';
    }
    if (item.row.classList.contains('on') !== (f.id === activeId)) item.row.classList.toggle('on');
    order.push(item.row);
  };
  BUILTIN_DOC_ORDER.map(kind => files.find(f => isBuiltinFile(f) && f.builtinKind === kind)).filter(Boolean).forEach(show);
  if (!fileSeparator){
    fileSeparator = document.createElement('div');
    fileSeparator.className = 'file-separator';
    fileSeparator.setAttribute('aria-hidden', 'true');
  }
  order.push(fileSeparator);
  files.filter(f => !isBuiltinFile(f)).forEach(show);
  fileRows = kept;
  filesShown = { list: files.map(file => ({ file, name: file.name })), active: activeId };
  /* 先拿掉不要的，剩下的順序多半已經正確，只有新加的要插進去。.ekd-glide 是 glide.ts 畫的選取底塊。 */
  const wanted = new Set<Node>(order);
  let at: ChildNode | null = null;
  for (let el = body.lastChild; el;){
    const before = el.previousSibling;
    if (wanted.has(el)) at = el;
    else if (!(el as HTMLElement).classList?.contains('ekd-glide') || !order[0].isConnected) el.remove();
    el = before;
  }
  for (const row of order) if (row === at) at = at.nextSibling; else body.insertBefore(row, at);
}

export function renderSidebar(){
  const tab = syncSidebarTabState();   /* CP118:頁籤樣式、設定值、面板內容共用同一狀態 */
  const body = $('#sb-body');
  if (tab !== 'files') rememberRowHeights();
  if (tab === 'search'){ renderSearchPane(body); return; }   // CP61:搜尋面板自管骨架(保輸入焦點),不走 innerHTML 清空
  if (tab === 'outline'){ renderOutlinePane(body); return; }   /* CP65:大綱面板自管骨架(過濾框保輸入焦點),同 CP61 模式 */
  renderFileList(body);
}
