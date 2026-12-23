/* 快捷鍵一覽。 */
import { TL, TT, isEN } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, $$ } from '../core/state.ts';
import { COMMANDS } from './command-registry.ts';
import { showModal } from '../widgets/modal.ts';

export const SHORTCUT_PLATFORM_LABELS = Object.freeze({ mac:'macOS', windows:'Windows', linux:'Linux' });
export const SHORTCUT_CODE_LABELS = Object.freeze({
  Backquote:'`', Backslash:'\\', BracketLeft:'[', BracketRight:']', Equal:'=', Minus:'-', Comma:',', Slash:'/',
  Space:'Space', Enter:'Enter', Escape:'Esc', Tab:'Tab', Backspace:'Backspace', Delete:'Delete',
  ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→', PageUp:'PgUp', PageDown:'PgDn', Home:'Home', End:'End'
});
export const SHORTCUT_DISPLAY_SIGS = Object.freeze({
  'para.h1':['M-Digit1','M-Digit2','M-Digit3','M-Digit4','M-Digit5','M-Digit6'],
  'edit.replace':{mac:['MA-KeyF'],windows:['M-KeyH','MA-KeyF'],linux:['M-KeyH','MA-KeyF']},
  'edit.findNext':['M-KeyG','-F3'], 'edit.findPrev':['MS-KeyG','S-F3'],
  'view.outline':{mac:['MC-Digit1'],windows:['MS-Digit1'],linux:['MS-Digit1']},
  'view.filetree':{mac:['MC-Digit3'],windows:['MS-Digit3'],linux:['MS-Digit3']},
  'format.strike':{mac:['MS-KeyX','CS-Backquote'],windows:['MS-KeyX','AS-Digit5'],linux:['MS-KeyX','AS-Digit5']}
});
export let shortcutPlatform;
export function shortcutSigListFor(command, platform){
  const override=SHORTCUT_DISPLAY_SIGS[command.id];
  if (Array.isArray(override)) return override;
  if (override && override[platform]) return override[platform];
  return command.sigs || [];
}
export function shortcutCodeLabel(code){
  if (SHORTCUT_CODE_LABELS[code]) return SHORTCUT_CODE_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F\d+$/.test(code)) return code;
  return code.replace(/^Numpad/,'Num ');
}
export function shortcutSigLabel(sig, platform){
  const cut=sig.indexOf('-');
  const mods=cut<0?'':sig.slice(0,cut), code=cut<0?sig:sig.slice(cut+1);
  if (platform!=='mac' && mods.includes('C')) return '';
  if (platform==='mac' && sig==='AS-Digit5') return '';
  const key=shortcutCodeLabel(code);
  if (platform==='mac'){
    let out='';
    if (mods.includes('C')) out+='⌃';
    if (mods.includes('A')) out+='⌥';
    if (mods.includes('S')) out+='⇧';
    if (mods.includes('M')) out+='⌘';
    return out+key;
  }
  const parts=[];
  if (mods.includes('M')) parts.push('Ctrl');
  if (mods.includes('A')) parts.push('Alt');
  if (mods.includes('S')) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}
export function shortcutKeysForCommand(command, platform){
  const out=[];
  shortcutSigListFor(command,platform).forEach(sig=>{
    const label=shortcutSigLabel(sig,platform);
    if (label && !out.includes(label)) out.push(label);
  });
  return out;
}
export function shortcutKbdHTML(keys){
  if (!keys || !keys.length) return `<span class="shortcut-menu-only">${TT('僅選單','Menu only')}</span>`;
  return keys.map(k=>`<kbd>${escapeHtml(k)}</kbd>`).join('');
}
export function shortcutContextRows(platform){
  const key=(mac,win,linux=win)=>platform==='mac'?mac:(platform==='linux'?linux:win);
  return isEN() ? [
    ['Native editing','Cut, copy, smart paste, and select all',key('⌘X / ⌘C / ⌘V / ⌘A','Ctrl+X / Ctrl+C / Ctrl+V / Ctrl+A')],
    ['Paragraph editing','New paragraph or continue a list; line break; indent or outdent a list item','Enter / Shift+Enter / Tab / Shift+Tab'],
    ['General close / exit','Close the active menu, dialog, completion panel, or multi-line editor','Esc'],
    ['Rendered links','Open the destination without entering source editing',key('⌘+click','Ctrl+click')],
    ['Find bar','Next or previous match; show Replace; close',key('Enter / ⌘G / ⇧⌘G / ⌥⌘F / Esc','Enter / Ctrl+G / Ctrl+Shift+G / Ctrl+H / Esc')],
    ['Quick Open','Move selection; open; close','↑ ↓ / Enter / Esc'],
    ['Outline filter','Jump to the first result; clear or leave the filter','Enter / Esc'],
    ['Search all files','Run immediately; leave the input','Enter / Esc'],
    ['Completion','Move; jump five; first/last; apply; close','↑ ↓ / PgUp PgDn / Home End / Enter / Esc'],
    ['Inline formula / style / plain editor','Commit; cancel; indent or outdent a list item','Enter or Tab / Esc / Tab or Shift+Tab'],
    ['Table cells','Previous/next cell; next row; move row; leave table editing','Shift+Tab / Tab / Enter / ↑ ↓ / Esc'],
    ['Table structure','Add row below; delete row; move row or column',key('⌘Enter / ⇧⌘Backspace / ⌥+arrows','Ctrl+Enter / Ctrl+Shift+Backspace / Alt+arrows')],
    ['Paper floating editor','Commit; cancel; insert two spaces; paragraph/format commands; native undo/redo',key('⌘Enter / Esc / Tab / ⌘1–⌘6 / ⌘Z','Ctrl+Enter / Esc / Tab / Ctrl+1–Ctrl+6 / Ctrl+Z')],
    ['Image zoom field','Apply the value; use the numeric field step','Enter / ↑ ↓'],
    ['Source Mode','Native undo/find plus the forwarded safe commands',key('⌘Z / ⌘F / ⌘/','Ctrl+Z / Ctrl+F / Ctrl+/')],
    ['Menu-only file actions','The browser or OS may intercept these; use File → New/Open',key('⌘N* / ⌘O*','Ctrl+N* / Ctrl+O*')],
  ] : [
    ['原生編輯','剪下、複製、智慧貼上與全選',key('⌘X / ⌘C / ⌘V / ⌘A','Ctrl+X / Ctrl+C / Ctrl+V / Ctrl+A')],
    ['段落編輯','新增段落／接續清單、同段換行、清單縮排或反縮排','Enter / Shift+Enter / Tab / Shift+Tab'],
    ['一般關閉／跳出','關閉目前選單、對話框、補全面板或多行編輯區塊','Esc'],
    ['渲染後連結','不展開原始碼，直接開啟目的地',key('⌘＋點擊','Ctrl＋點擊')],
    ['尋找列','下一筆／上一筆、顯示取代、關閉',key('Enter / ⌘G / ⇧⌘G / ⌥⌘F / Esc','Enter / Ctrl+G / Ctrl+Shift+G / Ctrl+H / Esc')],
    ['快速開檔','移動選項、開啟、關閉','↑ ↓ / Enter / Esc'],
    ['大綱過濾','跳到第一筆結果、清空或離開過濾框','Enter / Esc'],
    ['全文件搜尋','立即搜尋、離開輸入框','Enter / Esc'],
    ['自動補全','移動、跨五筆、首尾、套用、關閉','↑ ↓ / PgUp PgDn / Home End / Enter / Esc'],
    ['行內公式／樣式／純文字編輯','提交、取消、清單項縮排／反縮排','Enter 或 Tab / Esc / Tab 或 Shift+Tab'],
    ['表格逐格編輯','前後格、下一列、上下換列、離開表格編輯','Shift+Tab / Tab / Enter / ↑ ↓ / Esc'],
    ['表格結構','下方插列、刪除列、搬移列／欄',key('⌘Enter / ⇧⌘Backspace / ⌥＋方向鍵','Ctrl+Enter / Ctrl+Shift+Backspace / Alt＋方向鍵')],
    ['Paper 浮動編輯框','提交、取消、插入兩個空格、段落／格式指令與原生復原重做',key('⌘Enter / Esc / Tab / ⌘1–⌘6 / ⌘Z','Ctrl+Enter / Esc / Tab / Ctrl+1–Ctrl+6 / Ctrl+Z')],
    ['圖片縮放數值欄','套用數值、依數字欄步進調整','Enter / ↑ ↓'],
    ['原始碼模式','原生復原／尋找，以及轉送的安全指令',key('⌘Z / ⌘F / ⌘/','Ctrl+Z / Ctrl+F / Ctrl+/')],
    ['僅選單可用的檔案操作','瀏覽器／系統可能攔截，請用「檔案 → 新增／開啟」',key('⌘N* / ⌘O*','Ctrl+N* / Ctrl+O*')],
  ];
}
export function shortcutReferenceBody(platform){
  const groups=[], seen={};
  COMMANDS.forEach(c=>{
    if (c.hide || !c.group) return;
    if (!seen[c.group]){ seen[c.group]=[]; groups.push([c.group,seen[c.group]]); }
    seen[c.group].push(c);
  });
  const commandHtml=groups.map(([group,commands])=>`<section class="shortcut-group">
    <h3 class="shortcut-group-title">${escapeHtml(TL(group))}</h3>
    ${commands.map(c=>`<div class="shortcut-command-row"><span class="shortcut-command-label">${escapeHtml(TL(c.label))}</span><span class="shortcut-keys">${shortcutKbdHTML(shortcutKeysForCommand(c,platform))}</span></div>`).join('')}
  </section>`).join('');
  const contextHtml=shortcutContextRows(platform).map(row=>`<div class="shortcut-context-row">
    <span class="shortcut-context-copy"><span class="shortcut-context-name">${escapeHtml(row[0])}</span><span class="shortcut-context-desc">${escapeHtml(row[1])}</span></span>
    <span class="shortcut-keys">${shortcutKbdHTML(String(row[2]).split(/\s+\/\s+/))}</span>
  </div>`).join('');
  const note=isEN()
    ? `The selected platform changes only this reference display; it does not remap the program. “Menu only” means the current browser-safe command registry has no reliable shortcut on that platform. Browser-reserved keys such as New/Open may still be intercepted. Markdown quick input includes <b># heading</b>, <b>- list</b>, <b>1. numbered</b>, <b>&gt; quote</b>, <b>- [ ] task</b>, a code fence or <b>$$</b> followed by Enter, <b>---</b>, <b>==highlight==</b>, and <b>$E=mc^2$</b>.`
    : `上方系統切換只改變這份速查表的顯示，不會重新綁定程式快捷鍵。「僅選單」代表目前瀏覽器安全範圍內沒有可靠的該系統按鍵；新增／開啟等保留鍵仍可能被瀏覽器攔截。Markdown 快速輸入包含 <b># 標題</b>、<b>- 清單</b>、<b>1. 編號</b>、<b>&gt; 引言</b>、<b>- [ ] 任務</b>、程式碼圍欄或 <b>$$</b> 後按 Enter、<b>---</b>、<b>==螢光==</b> 與 <b>$E=mc^2$</b>。`;
  return `<div class="shortcut-command-grid">${commandHtml}</div>
    <h3 class="shortcut-context-title">${TT('情境操作','Context controls')}</h3>
    <div class="shortcut-context-list">${contextHtml}</div>
    <div class="shortcut-note">${note}</div>`;
}
export function renderShortcutReference(){
  $$('.shortcut-platform-btn').forEach(btn=>{
    const active=btn.dataset.platform===shortcutPlatform;
    btn.setAttribute('aria-selected',active?'true':'false');
    btn.tabIndex=active?0:-1;
  });
  const body=$('#shortcut-content');
  if (body) body.innerHTML=shortcutReferenceBody(shortcutPlatform);
}
export function showShortcuts(){
  const tabs=Object.entries(SHORTCUT_PLATFORM_LABELS).map(([id,label])=>`<button class="shortcut-platform-btn" type="button" role="tab" data-platform="${id}" aria-selected="false">${label}</button>`).join('');
  showModal(`<div class="shortcut-shell">
    <header class="shortcut-head"><div class="shortcut-title-wrap"><h2>${TT('Markdown 與快捷鍵速查','Markdown & Shortcut Reference')}</h2></div><div class="shortcut-platform-switch" role="tablist" aria-label="${TT('快捷鍵作業系統','Shortcut operating system')}">${tabs}</div></header>
    <div id="shortcut-content" class="shortcut-content"></div>
  </div>`);
  $('#modal').classList.add('shortcut-modal');
  $$('.shortcut-platform-btn').forEach(btn=>{
    btn.addEventListener('click',()=>{ shortcutPlatform=btn.dataset.platform; renderShortcutReference(); });
    btn.addEventListener('keydown',e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const order=['mac','windows','linux']; let i=order.indexOf(shortcutPlatform);
      if (e.key==='Home') i=0; else if (e.key==='End') i=order.length-1; else i=(i+(e.key==='ArrowRight'?1:-1)+order.length)%order.length;
      shortcutPlatform=order[i]; renderShortcutReference();
      const next=$(`.shortcut-platform-btn[data-platform="${shortcutPlatform}"]`); if(next) next.focus();
    });
  });
  renderShortcutReference();
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setShortcutPlatform(value) { shortcutPlatform = value; return value; }
