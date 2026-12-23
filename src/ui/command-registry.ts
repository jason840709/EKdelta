import {
  cmdCodeBlock,
  cmdHeading,
  cmdHeadingDown,
  cmdHeadingUp,
  cmdIndent,
  cmdMathBlock,
  cmdNoIndent,
  cmdOL,
  cmdOutdent,
  cmdQuote,
  cmdTable,
  cmdTask,
  cmdUL,
} from '../commands/paragraph-commands.ts';
import {
  cmdBold,
  cmdClearFormat,
  cmdCode,
  cmdCopyMD,
  cmdImage,
  cmdInlineMath,
  cmdItalic,
  cmdLink,
  cmdMark,
  cmdStrike,
  cmdUnderline,
} from '../commands/rendered-format.ts';
import { KEYMAP, eventSig, isMac, setIsMac } from '../core/keymap.ts';
import { $, composing, settings } from '../core/state.ts';
import { cmdRedo, cmdUndo } from '../editor/history.ts';
import { cmdDeleteWord, cmdSelectRow, cmdSelectWord } from '../editor/word-line-select.ts';
import { exportMD } from '../export/tex.ts';
import { ctxPaste } from '../input/context-menu.ts';
import {
  cmdFocusMode,
  cmdJumpToSelection,
  cmdSidebar,
  cmdSrcMode,
  cmdTypewriter,
} from '../source/source-view.ts';
import { saveNow } from '../storage/workspace.ts';
import { findOpen, gotoHit, openFind } from './find.ts';
import { showPrefs } from './markdown-profile.ts';
import { qoOpen } from './quick-open.ts';
import { openGlobalSearch, switchTab } from './sidebar.ts';

export const COMMANDS = [
  /* 格式 */
  { id:'format.bold',       group:'格式', label:'粗體',        mac:'⌘B',   sigs:['M-KeyB'],                 run:()=>cmdBold() },
  { id:'format.italic',     group:'格式', label:'斜體',        mac:'⌘I',   sigs:['M-KeyI'],                 run:()=>cmdItalic() },
  { id:'format.underline',  group:'格式', label:'底線',        mac:'⌘U',   sigs:['M-KeyU'],                 run:()=>cmdUnderline() },
  { id:'format.code',       group:'格式', label:'行內程式碼',  mac:'⌘E / ⇧⌘`', sigs:['M-KeyE','MS-Backquote'], run:()=>cmdCode() },
  { id:'format.strike',     group:'格式', label:'刪除線',      mac:'⇧⌘X / ⌃⇧` / Alt+Shift+5（Win/Linux）', sigs:['MS-KeyX','CS-Backquote','AS-Digit5'], run:()=>cmdStrike() },
  { id:'format.mark',       group:'格式', label:'螢光標記',    mac:'⇧⌘H', sigs:['MS-KeyH'],                run:()=>cmdMark() },
  { id:'format.math',       group:'格式', label:'行內公式 $…$', mac:'⌃⌘M', sigs:['MC-KeyM'],               run:()=>cmdInlineMath() },
  { id:'format.link',       group:'格式', label:'超連結',      mac:'⌘K',   sigs:['M-KeyK'],                 run:()=>cmdLink() },
  { id:'format.image',      group:'格式', label:'圖片',        mac:'⌃⌘I', sigs:['MC-KeyI'],                run:()=>cmdImage() },
  { id:'format.clear',      group:'格式', label:'清除格式',    mac:'⌘\\',  sigs:['M-Backslash'],            run:()=>cmdClearFormat() },
  /* 段落 */
  { id:'para.h1', group:'段落', label:'標題 1–6', mac:'⌘1–⌘6', sigs:['M-Digit1'], run:()=>cmdHeading(1)() },
  { id:'para.h2', hide:true, sigs:['M-Digit2'], run:()=>cmdHeading(2)() },
  { id:'para.h3', hide:true, sigs:['M-Digit3'], run:()=>cmdHeading(3)() },
  { id:'para.h4', hide:true, sigs:['M-Digit4'], run:()=>cmdHeading(4)() },
  { id:'para.h5', hide:true, sigs:['M-Digit5'], run:()=>cmdHeading(5)() },
  { id:'para.h6', hide:true, sigs:['M-Digit6'], run:()=>cmdHeading(6)() },
  { id:'para.p',  group:'段落', label:'一般段落', mac:'⌘0', sigs:['M-Digit0'], run:()=>cmdHeading(0)() },
  { id:'para.noindent', group:'段落', label:'切換首行縮排', mac:'⌥⌘0 / Ctrl+Alt+0', sigs:['MA-Digit0'], run:()=>cmdNoIndent() },
  { id:'para.hUp',   group:'段落', label:'提升標題級別', mac:'⌘=', sigs:['M-Equal','MS-Equal'],  run:()=>cmdHeadingUp() },
  { id:'para.hDown', group:'段落', label:'降低標題級別', mac:'⌘-', sigs:['M-Minus','MS-Minus'],  run:()=>cmdHeadingDown() },
  { id:'para.quote', group:'段落', label:'引言',     mac:'⌥⌘Q / ⇧⌘Q', sigs:['MA-KeyQ','MS-KeyQ'],      run:()=>cmdQuote() },
  { id:'para.ul',    group:'段落', label:'無序清單', mac:'⌥⌘U / ⇧⌘]', sigs:['MA-KeyU','MS-BracketRight'], run:()=>cmdUL() },
  { id:'para.ol',    group:'段落', label:'有序清單', mac:'⌥⌘O / ⇧⌘[', sigs:['MA-KeyO','MS-BracketLeft'],  run:()=>cmdOL() },
  { id:'para.task',  group:'段落', label:'任務清單', mac:'⌥⌘X', sigs:['MA-KeyX'],                run:()=>cmdTask() },
  { id:'para.codeblock', group:'段落', label:'程式碼區塊', mac:'⌥⌘C / ⇧⌘K', sigs:['MA-KeyC','MS-KeyK'], run:()=>cmdCodeBlock() },
  { id:'para.mathblock', group:'段落', label:'數學區塊',   mac:'⌥⌘B / ⇧⌘M', sigs:['MA-KeyB','MS-KeyM'], run:()=>cmdMathBlock() },
  { id:'para.table',     group:'段落', label:'表格',       mac:'⌥⌘T', sigs:['MA-KeyT'],           run:()=>cmdTable() },
  { id:'para.indent',    group:'段落', label:'增加縮排（清單）', mac:'⌘] / Tab',  sigs:['M-BracketRight'], run:()=>cmdIndent() },
  { id:'para.outdent',   group:'段落', label:'減少縮排（清單）', mac:'⌘[ / ⇧Tab', sigs:['M-BracketLeft'],  run:()=>cmdOutdent() },
  /* 編輯 */
  { id:'edit.undo', group:'編輯', label:'復原', mac:'⌘Z',  sigs:['M-KeyZ'],  run:()=>cmdUndo() },
  { id:'edit.redo', group:'編輯', label:'重做', mac:'⇧⌘Z', sigs:['MS-KeyZ'], run:()=>cmdRedo() },
  { id:'edit.copyMD', group:'編輯', label:'複製為 Markdown', mac:'⇧⌘C', sigs:['MS-KeyC'], run:()=>cmdCopyMD() },
  { id:'edit.selectWord', group:'編輯', label:'選取單字', mac:'⌘D',  sigs:['M-KeyD'],  run:()=>cmdSelectWord() },
  { id:'edit.deleteWord', group:'編輯', label:'刪除單字', mac:'⇧⌘D', sigs:['MS-KeyD'], run:()=>cmdDeleteWord() },
  { id:'edit.selectRow',  group:'編輯', label:'選取表格列', mac:'⌘L', sigs:['M-KeyL'], run:()=>cmdSelectRow() },
  { id:'edit.jumpToSel',  group:'編輯', label:'跳至選取', mac:'⌘J', sigs:['M-KeyJ'], run:()=>cmdJumpToSelection() },   /* CP104:官方 §30.2 */
  { id:'edit.find',    group:'編輯', label:'尋找',       mac:'⌘F',  sigs:['M-KeyF'],  run:()=>openFind(false) },
  { id:'edit.replace', group:'編輯', label:'尋找並取代', mac:'⌥⌘F / Ctrl+H（Win/Linux）', sigs:['MA-KeyF','M-KeyH'], run:()=>openFind(true) },   /* CP104:官方 Ctrl+H;mac ⌘H 被 OS 隱藏視窗吃掉,故僅實質惠及 Win/Linux */
  { id:'edit.pastePlain', group:'編輯', label:'貼上為純文字', mac:'⇧⌘V', sigs:['MS-KeyV'], run:()=>ctxPaste() },   /* CP74:readText 只給純文字=繞過智慧轉換 */
  { id:'app.prefs',      group:'檔案', label:'偏好設定',     mac:'⌘,',   sigs:['M-Comma'],  run:()=>showPrefs() },
  { id:'view.outline',   group:'檢視', label:'側欄:大綱',    mac:'⌘⌃1 / Ctrl+Shift+1（Win/Linux）',  sigs:['MC-Digit1','MS-Digit1'], run:()=>{ if (!settings.sidebar) cmdSidebar(); switchTab('outline'); } },
  { id:'view.filetree',  group:'檢視', label:'側欄:檔案',    mac:'⌘⌃3 / Ctrl+Shift+3（Win/Linux）',  sigs:['MC-Digit3','MS-Digit3'], run:()=>{ if (!settings.sidebar) cmdSidebar(); switchTab('files'); } },
  { id:'edit.findNext', group:'編輯', label:'下一個結果', mac:'⌘G / F3 / Enter',  sigs:['M-KeyG','-F3'],  run:()=>{ if (findOpen()) gotoHit(1); else openFind(false); } },
  { id:'edit.findPrev', group:'編輯', label:'上一個結果', mac:'⇧⌘G / ⇧F3 / ⇧Enter', sigs:['MS-KeyG','S-F3'], run:()=>{ if (findOpen()) gotoHit(-1); } },
  { id:'edit.findFiles', group:'編輯', label:'在所有檔案中尋找', mac:'⇧⌘F', sigs:['MS-KeyF'], run:()=>openGlobalSearch() },
  { id:'file.quickOpen', group:'檔案', label:'快速開檔', mac:'⌘P / ⇧⌘O', sigs:['M-KeyP','MS-KeyO'], run:()=>qoOpen() },   /* CP104:補官方 macOS ⇧⌘O */
  /* 檔案 / 檢視 */
  { id:'file.save',    group:'檔案與檢視', label:'儲存',       mac:'⌘S',  sigs:['M-KeyS'],  run:()=>saveNow(true) },
  { id:'file.saveAsMD', group:'檔案與檢視', label:'另存 Markdown 副本', mac:'⇧⌘S', sigs:['MS-KeyS'], run:()=>exportMD() },   /* CP104:官方另存/Duplicate 的瀏覽器語境等價=下載 .md 副本 */
  { id:'view.source',  group:'檔案與檢視', label:'原始碼模式', mac:'⌘/',  sigs:['M-Slash'], run:()=>cmdSrcMode() },
  { id:'view.sidebar', group:'檔案與檢視', label:'側邊欄',     mac:'⇧⌘L', sigs:['MS-KeyL'], run:()=>cmdSidebar() },
  { id:'view.focus',      group:'檔案與檢視', label:'焦點模式',   mac:'F8', sigs:['-F8'], run:()=>cmdFocusMode() },
  { id:'view.typewriter', group:'檔案與檢視', label:'打字機模式', mac:'F9', sigs:['-F9'], run:()=>cmdTypewriter() },
];
export const CMD = Object.fromEntries(COMMANDS.map(c => [c.id, c]));
export function handleShortcut(e){
  if (!e.metaKey && !e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key)) return false;
  const cmd = KEYMAP[eventSig(e)];
  if (!cmd) return false;
  e.preventDefault();
  cmd.run();
  return true;
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
setIsMac(/Mac|iP(hone|ad|od)/.test(navigator.platform || ''));
COMMANDS.forEach(c => (c.sigs || []).forEach(sig => {
  if (isMac && sig === 'AS-Digit5') return;    // Windows 專用綁定:mac 上讓給 Option 組字
  KEYMAP[sig] = c;
}));

/* document 層統一攔截(編輯器、側邊欄、渲染區皆可用) */
document.addEventListener('keydown', e => {
  if (composing || e.keyCode === 229) return;
  const t = e.target;
  if (t && (t as HTMLElement).closest && (t as HTMLElement).closest('#findbar')) return;         // 尋找列有自己的處理
  if (settings.srcmode) return;                                // 原始碼模式:交給 srcview 自身
  if ($('#modal-overlay').classList.contains('show')) return;
  handleShortcut(e);
});
}
