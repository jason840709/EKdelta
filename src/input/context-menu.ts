import { cmdCopyTex, cmdCopyWordHtml } from '../commands/copy-as.ts';
import { cmdCopyMD } from '../commands/rendered-format.ts';
import { tableEdit } from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { editor } from '../core/state.ts';
import { ctxMenuEl, hideCtxMenu, hideTblMenu, setCtxMenuEl } from '../editor/popups.ts';
import { selectDocument } from '../editor/selection-source.ts';

/* ===== CP59:全域右鍵選單 =====
   使用既有 右鍵選單(copy-as 家族+編輯操作)與 CP49 .tbl-menu 單例模式:
   body 層固定定位單例、mousedown preventDefault 防奪焦點(選取零流失 —
   copy-as 依賴當下選取)、點外 / Esc / 捲動 / resetEditModes 全關。
   範圍互斥:表格編輯內讓位給 .tbl-menu(CP49 那份是結構操作專用);
   INPUT/TEXTAREA/SELECT 交還瀏覽器原生選單(發現 2 isInputComponent 思路)。
   貼上:navigator.clipboard.readText → 合成 ClipboardEvent 餵既有 paste 管線
   (CP6 圖片、CP50 試算表、多行切塊全沿用,零重工);讀取被拒 → toast 提示
   改用 ⌘V(瀏覽器安全策略,無從繞過)。ctxClamp / ctxAllow 純函式,t20 離線測。 */
export function ctxClamp(x, y, w, h, vw, vh, pad){
  const p = pad == null ? 8 : pad;
  return { left: Math.max(p, Math.min(x, vw - w - p)),
           top:  Math.max(p, Math.min(y, vh - h - p)) };
}
export function ctxAllow(f){
  const o = f || {};
  if (o.isFormControl) return false;
  if (o.inTblEdit) return false;
  return true;
}
export function ctxMenuOpen(){
  return !!(ctxMenuEl && ctxMenuEl.style.display === 'block');
}
export function ctxPaste(){
  if (!(navigator.clipboard && navigator.clipboard.readText)){
    toast(TT('瀏覽器不允許讀剪貼簿，請用 ⌘V 貼上','Clipboard blocked — use Ctrl/⌘+V'));
    return;
  }
  navigator.clipboard.readText().then(text => {
    if (!text){ toast(TT('剪貼簿沒有文字','Clipboard has no text')); return; }
    let ev = null;
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    } catch(_){}
    if (ev && ev.clipboardData) editor.dispatchEvent(ev);
    else toast(TT('此瀏覽器不支援程式化貼上，請用 ⌘V','Paste unsupported here — use Ctrl/⌘+V'));
  }).catch(() => toast(TT('讀取剪貼簿被拒，請用 ⌘V 貼上','Clipboard read denied — use Ctrl/⌘+V')));
}
export function showCtxMenu(x, y){
  if (!ctxMenuEl){
    setCtxMenuEl(document.createElement('div'));
    ctxMenuEl.className = 'ctx-menu';
    const b = (act, label, key) =>
      `<button type="button" data-cact="${act}" tabindex="-1"><span>${label}</span>` +
      (key ? `<span class="cm-key">${key}</span>` : '') + '</button>';
    ctxMenuEl.innerHTML =
      b('copyMD',   TT('複製為 Markdown','Copy as Markdown'), '⇧⌘C') +
      b('copyTex',  TT('複製為 LaTeX','Copy as LaTeX'), '') +
      b('copyWord', TT('複製為 HTML（Word 可貼）','Copy as HTML (for Word)'), '') +
      '<div class="cm-sep"></div>' +
      b('paste',    TT('貼上','Paste'), '⌘V') +
      b('selAll',   TT('全選','Select All'), '⌘A');
    document.body.appendChild(ctxMenuEl);
    ctxMenuEl.addEventListener('mousedown', e => e.preventDefault());
    ctxMenuEl.addEventListener('contextmenu', e => e.preventDefault());
    ctxMenuEl.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('[data-cact]');
      if (!t) return;
      e.preventDefault(); e.stopPropagation();
      hideCtxMenu();
      const act = t.dataset.cact;
      if (act === 'copyMD') cmdCopyMD();
      else if (act === 'copyTex') cmdCopyTex();
      else if (act === 'copyWord') cmdCopyWordHtml();
      else if (act === 'paste') ctxPaste();
      else if (act === 'selAll' && !selectDocument()) document.execCommand('selectAll');
    });
  }
  ctxMenuEl.style.display = 'block';
  const p = ctxClamp(x, y, ctxMenuEl.offsetWidth, ctxMenuEl.offsetHeight, innerWidth, innerHeight, 8);
  ctxMenuEl.style.left = p.left + 'px';
  ctxMenuEl.style.top = p.top + 'px';
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
editor.addEventListener('contextmenu', e => {
  const flags = {
    inTblEdit: !!(tableEdit && tableEdit.el.contains(e.target)),
    isFormControl: !!((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('input,textarea,select')),
  };
  if (!ctxAllow(flags)) return;                     // 表格編輯讓位 tbl-menu;表單交原生
  e.preventDefault();
  hideTblMenu();
  showCtxMenu(e.clientX, e.clientY);
});
document.addEventListener('mousedown', e => {       // 點選單外 → 關
  if (ctxMenuOpen() && !((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('.ctx-menu'))) hideCtxMenu();
}, true);
document.addEventListener('keydown', e => {         // Esc → 關(捕獲層,焦點在哪都收得到)
  if (e.key === 'Escape' && ctxMenuOpen()){ e.preventDefault(); hideCtxMenu(); }
}, true);
addEventListener('scroll', () => hideCtxMenu(), true);
}
