import {
  cmdCodeBlock,
  cmdHR,
  cmdHeading,
  cmdMathBlock,
  cmdOL,
  cmdQuote,
  cmdTable,
  cmdTask,
  cmdUL,
} from '../commands/paragraph-commands.ts';
import {
  cmdBold,
  cmdClearFormat,
  cmdCode,
  cmdImage,
  cmdInlineMath,
  cmdItalic,
  cmdLink,
  cmdMark,
  cmdStrike,
  cmdUnderline,
} from '../commands/rendered-format.ts';
import { peIndex } from '../core/edit-state.ts';
import { TT } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  TB_DEFAULT_ITEMS,
  normalizeToolbarItems,
  setTB_DEFAULT_ITEMS,
  setTB_TOOL_IDS,
} from '../core/settings-schema.ts';
import { $, activeIndex, blocks, editor, redoStack, settings, srcview, undoStack } from '../core/state.ts';
import { cmdRedo, cmdUndo } from '../editor/history.ts';
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
import { RE } from '../markdown/code-highlight.ts';
import { noIndentParts } from '../markdown/indent.ts';
import { persist, saveComposing } from '../storage/workspace.ts';
import { showModal } from '../widgets/modal.ts';

/* ============================================================
   CP135(0.9.115)— 編輯區頂部格式工具列
   ・工具列是 #editor-wrap 內的 flex 子項，位於模板提示列與文字視口之間；
     因此只縮短右側內容欄，不改側邊欄的 top／height。
   ・寬畫面顯示使用者勾選的全部工具；實際寬度不足時才由右向左收進 ⋯。
   ・工具目錄涵蓋論文與一般 Markdown 常用的行內、段落、列表、圖片、公式、
     程式碼區塊、表格與分隔線；顯示項目可儲存到 settings.toolbarItems。
   ・mousedown 保留目前 selection；所有動作仍走既有 cmd* 家族，不另建編輯核心。
   ============================================================ */
export function tbActiveSet(tags, insidePre){
  const t = tags || [];
  return {
    bold: t.indexOf('strong') >= 0 || t.indexOf('b') >= 0,
    italic: t.indexOf('em') >= 0 || t.indexOf('i') >= 0,
    underline: t.indexOf('u') >= 0 || t.indexOf('ins') >= 0,
    strike: t.indexOf('s') >= 0 || t.indexOf('del') >= 0,
    mark: t.indexOf('mark') >= 0,
    code: !insidePre && t.indexOf('code') >= 0,
    link: t.indexOf('a') >= 0
  };
}
/* 保留 CP54 幾何 helper 供歷史測試／外掛相容；CP135 工具列本身不再使用 fixed placement。 */
export function tbPlacement(rect, barW, barH, vw, vh){
  let left = rect.left + Math.round((rect.width - barW) / 2);
  let top  = rect.bottom - barH - 16;
  if (vw && left + barW > vw - 8) left = vw - 8 - barW;
  if (left < 8) left = 8;
  if (vh && top + barH > vh - 8) top = vh - 8 - barH;
  if (top < 8) top = 8;
  return { left: Math.round(left), top: Math.round(top) };
}
export let tbBar, tbTip, tbMore;
/*@ekd-icons-begin@*/
/* 1.2.7 介面圖示（M33，Jason 11-08：圖示大小、上下位置不一，刪除線與行內程式碼看不清）。
   全部同一個 20×20 格線、線寬 1.5、圓角端點；工具列、標題列、公式輸入、字色按鈕都從這裡取。
   來源是文件資料夾「[1.2.8] 介面與論文工具重構/圖示/icons.mjs」（1.2.7 建立），由 build_icons.mjs 寫入，不要手改這一段。 */
export const EKD_ICONS = Object.freeze({
 "undo": "<path d=\"M7 4 3.5 7.5 7 11\"/><path d=\"M3.5 7.5H12a4.25 4.25 0 0 1 0 8.5H9.5\"/>",
 "redo": "<path d=\"m13 4 3.5 3.5L13 11\"/><path d=\"M16.5 7.5H8a4.25 4.25 0 0 0 0 8.5h2.5\"/>",
 "bold": "<path class=\"b\" d=\"M6.2 4.2h4.6a2.9 2.9 0 0 1 0 5.8H6.2zM6.2 10h5.4a3 3 0 0 1 0 6H6.2z\"/>",
 "italic": "<path d=\"M9 4.2h5.5M5.5 15.8H11M11.8 4.2 8.2 15.8\"/>",
 "underline": "<path d=\"M6 4.2v5.4a4 4 0 0 0 8 0V4.2M5 16.3h10\"/>",
 "strike": "<path d=\"M13.6 6.4C13.1 5 11.8 4.2 10 4.2c-2.2 0-3.6 1.1-3.6 2.6 0 1.2.8 1.9 2.2 2.4\"/><path d=\"M3.5 10h13\"/><path d=\"M11.8 11c1.2.5 1.9 1.2 1.9 2.3 0 1.6-1.5 2.5-3.7 2.5-1.9 0-3.4-.8-3.9-2.2\"/>",
 "mark": "<rect class=\"mk\" x=\"2.75\" y=\"2.75\" width=\"14.5\" height=\"14.5\" rx=\"3\"/><path class=\"mi\" d=\"M6.3 14.6 10 5.2l3.7 9.4M7.6 11.4h4.8\"/>",
 "code": "<path d=\"M6.5 6 3 10l3.5 4M13.5 6l3.5 4-3.5 4M11.3 4.6 8.7 15.4\"/>",
 "link": "<path d=\"M8.6 11.4a3.1 3.1 0 0 0 4.4 0l2.5-2.5a3.1 3.1 0 1 0-4.4-4.4l-.9.9\"/><path d=\"M11.4 8.6a3.1 3.1 0 0 0-4.4 0l-2.5 2.5a3.1 3.1 0 1 0 4.4 4.4l.9-.9\"/>",
 "image": "<rect x=\"3\" y=\"4\" width=\"14\" height=\"12\" rx=\"2\"/><circle cx=\"7.4\" cy=\"8\" r=\"1.3\"/><path d=\"m3.6 14.2 3.9-3.6 3 2.6 2.3-2 3.6 3\"/>",
 "inlineMath": "<path d=\"m4 8.5 5.5 7.5M9.5 8.5 4 16\"/><path class=\"t\" d=\"M11.8 5.6a1.5 1.5 0 1 1 2.6 1L11.9 9.4h3\"/>",
 "quote": "<path class=\"f\" d=\"M4.6 10.5h3.3v3.8H4.6zM11.6 10.5h3.3v3.8h-3.3z\"/><path d=\"M4.6 10.5c0-2.5 1-4.1 3.1-4.9M11.6 10.5c0-2.5 1-4.1 3.1-4.9\"/>",
 "ul": "<circle class=\"f\" cx=\"4.5\" cy=\"5\" r=\"1.1\"/><circle class=\"f\" cx=\"4.5\" cy=\"10\" r=\"1.1\"/><circle class=\"f\" cx=\"4.5\" cy=\"15\" r=\"1.1\"/><path d=\"M8 5h9M8 10h9M8 15h9\"/>",
 "ol": "<path class=\"t\" d=\"m4.2 3.9.9-.6v3.3M3.9 8.9a.95.95 0 0 1 1.8.3c0 .4-.2.7-.6 1l-1.2 1.2h1.9M3.9 13.6h1.8l-1 1.1c.6 0 1 .4 1 .9s-.4.9-1 .9c-.4 0-.7-.1-.9-.4\"/><path d=\"M9 5h8M9 10h8M9 15h8\"/>",
 "task": "<rect x=\"3.5\" y=\"3.5\" width=\"13\" height=\"13\" rx=\"2.5\"/><path d=\"m7 10.2 2.1 2.1 4-4.3\"/>",
 "codeBlock": "<path d=\"M7.5 4C6 4 5.5 4.8 5.5 6v1.7c0 1-.5 1.8-1.7 2.3 1.2.5 1.7 1.3 1.7 2.3V14c0 1.2.5 2 2 2M12.5 4c1.5 0 2 .8 2 2v1.7c0 1 .5 1.8 1.7 2.3-1.2.5-1.7 1.3-1.7 2.3V14c0 1.2-.5 2-2 2\"/>",
 "mathBlock": "<path class=\"d\" d=\"M3 3.8h14M3 16.2h14\"/><path d=\"M12.8 7.4v-.9H7.2l3 3.5-3 3.5h5.6v-.9\"/>",
 "sigma": "<path d=\"M14.8 6V4.2H5.2l5.2 5.8-5.2 5.8h9.6V14\"/>",
 "table": "<rect x=\"3\" y=\"4\" width=\"14\" height=\"12\" rx=\"1.5\"/><path d=\"M3 8.3h14M8 8.3V16M12.5 8.3V16\"/>",
 "hr": "<path class=\"d\" d=\"M5.5 5.5h9M5.5 14.5h9\"/><path d=\"M3 10h14\"/>",
 "clear": "<path d=\"M4.5 4.5h9M9 4.5v11M12.8 12.2l3.8 3.8M16.6 12.2 12.8 16\"/>",
 "more": "<circle class=\"f\" cx=\"5\" cy=\"10\" r=\"1.25\"/><circle class=\"f\" cx=\"10\" cy=\"10\" r=\"1.25\"/><circle class=\"f\" cx=\"15\" cy=\"10\" r=\"1.25\"/>",
 "textColor": "<path d=\"M4.9 13.5 10 2l5.1 11.5M6.6 9.8h6.8\"/><rect class=\"cb\" x=\"3.5\" y=\"15.25\" width=\"13\" height=\"3\" rx=\"1.1\"/>",
 "sidebar": "<rect x=\"3\" y=\"4\" width=\"14\" height=\"12\" rx=\"2\"/><path d=\"M8 4v12\"/>",
 "source": "<path d=\"M7 6 3 10l4 4M13 6l4 4-4 4\"/>",
 "fontSmaller": "<path d=\"M2.6 16.4 6.7 6.6l4.1 9.8M4.1 13h5.2\"/><path d=\"M12.5 6h5\"/>",
 "fontLarger": "<path d=\"M2.6 16.4 6.7 6.6l4.1 9.8M4.1 13h5.2\"/><path d=\"M12.5 6h5M15 3.5v5\"/>",
 "fontReset": "<path d=\"M2.6 16.4 6.7 6.6l4.1 9.8M4.1 13h5.2\"/><path d=\"M16.5 3.4A3 3 0 1 1 12.28 4.73\"/><path class=\"f\" d=\"M13.08 3.01L11.06 4.39L13.33 5.44z\"/>",
 "sun": "<circle cx=\"10\" cy=\"10\" r=\"3.2\"/><path d=\"M10 2.8v1.8M10 15.4v1.8M2.8 10h1.8M15.4 10h1.8M4.91 4.91l1.27 1.27M13.82 13.82l1.27 1.27M4.91 15.09l1.27-1.27M13.82 6.18l1.27-1.27\"/>",
 "moon": "<path d=\"M16.48 10.57A6.48 6.48 0 1 1 9.43 3.52a5.04 5.04 0 0 0 7.05 7.05z\"/>"
});
export function ekdIcon(name){ const body = EKD_ICONS[name]; return body ? '<svg class="ekd-ic" viewBox="0 0 20 20" aria-hidden="true" focusable="false">' + body + '</svg>' : ''; }
/*@ekd-icons-end@*/
export let TB_CATALOG;
export let tbOverflowIds = [];
export let tbLayoutW = -1;
export let tbLayoutRAF = 0;
export function tbTool(id){ return TB_CATALOG.find(x => x.id === id) || null; }
export function tbVisible(){ return !!settings.showToolbar; }
/* 1.2.6：「⋯」改放在 .tb-items 最後（第二排末尾），被收起的工具在它下方的小框裡以
   原本的圖示排列（.tb-overflow-pop，放在 #ty-toolbar 裡，沿用格式鈕的樣式、
   滑過提示與點擊委派）。滑鼠移到「⋯」就彈出，離開「⋯」與小框一小段時間後收起；
   觸控用點的開關。原本右上角的大「⋯」與純文字清單不再使用。 */
export let tbOverflowTimer = 0;
export function tbOverflowParts(){
  return { more: tbBar.querySelector('.tb-overflow-btn'), pop: tbBar.querySelector('.tb-overflow-pop') };
}
export function tbOverflowOpen(){ const p = tbOverflowParts().pop; return !!(p && !p.hidden); }
export function tbOverflowHide(){
  clearTimeout(tbOverflowTimer); tbOverflowTimer = 0;
  const { more, pop } = tbOverflowParts();
  if (pop && !pop.hidden){ pop.hidden = true; pop.textContent = ''; }
  if (more) more.setAttribute('aria-expanded','false');
}
export function tbOverflowPlace(){
  const { more, pop } = tbOverflowParts();
  if (!more || !pop || pop.hidden || more.hidden) return;
  const bar = tbBar.getBoundingClientRect(), mr = more.getBoundingClientRect();
  /* 右緣對齊「⋯」，往左展開；最寬不超過格式列，像格式列多出來的第三、四排。 */
  const right = Math.max(6, Math.round(bar.right - mr.right));
  pop.style.right = right + 'px';
  pop.style.maxWidth = Math.max(120, Math.round(bar.width - right - 6)) + 'px';
  let lastTop = null;
  pop.querySelectorAll('.tb-btn').forEach(b => {
    b.classList.remove('row-start');
    const t = b.offsetTop;
    if (lastTop === null || Math.abs(t - lastTop) >= 4){ b.classList.add('row-start'); lastTop = t; }
  });
}
export function tbOverflowShow(){
  const { more, pop } = tbOverflowParts();
  if (!more || !pop || more.hidden || !tbOverflowIds.length) return;
  clearTimeout(tbOverflowTimer); tbOverflowTimer = 0;
  tbMore.classList.add('tb-hidden'); tbMore.dataset.kind = '';
  pop.textContent = '';
  let prevGroup = '';
  const add = (id, zh, en, html, cls, group) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tb-btn' + (cls ? ' ' + cls : '') + (prevGroup && prevGroup !== group ? ' group-start' : '');
    b.dataset.action = id; b.dataset.group = group;
    b.setAttribute('data-zh', zh); b.setAttribute('data-en', en); b.setAttribute('aria-label', TT(zh, en));
    b.innerHTML = html; pop.appendChild(b); prevGroup = group;
  };
  tbOverflowIds.forEach(id => { const t = tbTool(id); if (t) add(t.id, t.zh, t.en, t.html, t.cls, t.group); });
  add('customize', '自訂工具列…', 'Customize toolbar…',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    '', 'customize');
  pop.hidden = false; more.setAttribute('aria-expanded','true');
  tbOverflowPlace(); tbUpdateActive();
}
export function tbOverflowLater(){
  clearTimeout(tbOverflowTimer);
  tbOverflowTimer = setTimeout(tbOverflowHide, 220);
}
export function tbMoreHide(){
  tbMore.classList.add('tb-hidden'); tbMore.dataset.kind = '';
  tbOverflowHide();
}
export function tbCurrentRaw(){
  if (settings.srcmode && srcview){
    const v = srcview.value || '', p = srcview.selectionStart || 0;
    const a = v.lastIndexOf('\n', Math.max(0,p-1)) + 1, z0 = v.indexOf('\n',p), z = z0 < 0 ? v.length : z0;
    return v.slice(a,z);
  }
  const pe = $('#pe-text');
  if (peIndex >= 0 && pe && document.activeElement === pe) return pe.value || '';
  let i = activeIndex;
  if (i < 0){ const sel = getSelection(); const n = sel && sel.anchorNode, el = n === editor ? editor.children[sel.anchorOffset] : n ? blockElOf(n) : null; if (el) i = blockIndexOf(el); }   // 剛換文件時，游標在整份的開頭
  return i >= 0 && i < blocks.length ? String(blocks[i] || '') : '';
}
export function tbParagraphName(){
  const raw = noIndentParts(tbCurrentRaw()).body;
  const m = raw.match(/^(#{1,6})\s+/);
  if (m) return 'H' + m[1].length;
  if (/^>\s?/.test(raw)) return TT('引言','Quote');
  if (RE.task.test(raw)) return TT('工作','Task');
  if (/^\s*[-*+]\s+/.test(raw)) return TT('清單','List');
  if (/^\s*\d+\.\s+/.test(raw)) return TT('編號','Numbered');
  return TT('段落','Paragraph');
}
export function tbBuild(){
  normalizeToolbarItems();
  const row=document.createElement('div'); row.className='tb-row';
  const history=document.createElement('div'); history.className='tb-history'; history.setAttribute('aria-label',TT('編輯歷史','Edit history'));
  const historyButton=(id,zh,en,svg)=>{
    const b=document.createElement('button'); b.className='tb-btn'; b.type='button'; b.dataset.action=id;
    b.setAttribute('data-zh',zh); b.setAttribute('data-en',en); b.setAttribute('aria-label',TT(zh,en)); b.title=TT(zh,en); b.innerHTML=svg; return b;
  };
  history.appendChild(historyButton('undo','復原','Undo',ekdIcon('undo')));
  history.appendChild(historyButton('redo','重做','Redo',ekdIcon('redo')));
  const host=document.createElement('div'); host.className='tb-items';
  let prevGroup='';
  settings.toolbarItems.forEach(id=>{
    const tool=tbTool(id); if(!tool)return;
    const btn=document.createElement('button');
    btn.className='tb-btn'+(tool.cls?' '+tool.cls:'')+(prevGroup&&prevGroup!==tool.group?' group-start':'');
    btn.type='button';btn.dataset.action=tool.id;btn.dataset.group=tool.group;
    btn.setAttribute('data-zh',tool.zh);btn.setAttribute('data-en',tool.en);
    btn.setAttribute('aria-label',TT(tool.zh,tool.en));btn.title=TT(tool.zh,tool.en);btn.innerHTML=tool.html;
    host.appendChild(btn);prevGroup=tool.group;
  });
  /* 1.2.6：「⋯」是 .tb-items 的最後一顆（第二排末尾），沒有 title——滑過直接彈出小框，
     不再疊一個瀏覽器原生提示。 */
  const more=document.createElement('button');more.className='tb-btn tb-overflow-btn';more.type='button';more.dataset.action='more';
  more.setAttribute('aria-label',TT('收起的格式工具','Hidden formatting tools'));more.setAttribute('aria-haspopup','true');more.setAttribute('aria-expanded','false');
  more.innerHTML=ekdIcon('more');more.hidden=true;host.appendChild(more);
  const pop=document.createElement('div');pop.className='tb-overflow-pop';pop.hidden=true;pop.setAttribute('role','toolbar');
  pop.setAttribute('aria-label',TT('收起的格式工具','Hidden formatting tools'));
  row.appendChild(history);row.appendChild(host);
  tbBar.textContent='';tbBar.appendChild(row);tbBar.appendChild(pop);tbLayoutW=-1;
  tbUpdateParagraphLabel(); tbUpdateHistory(); tbPositionNow();
}
export function tbLayout(){
  cancelAnimationFrame(tbLayoutRAF); tbLayoutRAF = 0;
  if (!tbVisible() || !tbBar.isConnected) return;
  const host = tbBar.querySelector('.tb-items'), more = host && host.querySelector('.tb-overflow-btn');
  if (!host || !more || !host.getClientRects().length) return;
  const before = tbOverflowIds.join(',');
  const btns = [...host.querySelectorAll('.tb-btn[data-action]:not(.tb-overflow-btn)')];
  btns.forEach(b => b.classList.remove('tb-hidden-by-width','first-visible','row-start'));
  tbBar.classList.remove('tb-two');
  more.hidden = true; tbOverflowIds = [];
  /* 1.1.5.6.2：三段式。一排放得下 → 就一排；放不下 → 攤成兩排；
     兩排還放不下 → 才由右往左收進「⋯」。
     兩排時 flex-wrap 讓 scrollWidth 永遠等於 clientWidth，量不出溢出，
     所以第三段改用畫面上不同的頂緣座標判斷排數。 */
  const items = [...host.children];   // 包含不可拆開的字色雙鈕，不把它收進「⋯」
  const rowCount = () => {
    const tops = [];
    for (const b of items){
      const {top:t, width} = b.getBoundingClientRect();
      if (!width) continue;
      if (!tops.some(x => Math.abs(x - t) < 4)) tops.push(t);
    }
    return tops.length || 1;
  };
  /* scrollWidth 會四捨五入；分屏遇到不足一像素的差距仍比較實際右緣。 */
  const edge = host.getBoundingClientRect().right;
  if (host.scrollWidth > host.clientWidth || items.some(b => b.getBoundingClientRect().right > edge)){
    tbBar.classList.add('tb-two');
    if (rowCount() > 2){
      more.hidden = false;
      for (let i = btns.length - 1; i >= 0 && rowCount() > 2; i--){
        const b = btns[i];
        b.classList.add('tb-hidden-by-width');
        tbOverflowIds.unshift(b.dataset.action);
      }
    }
  }
  const vis = btns.filter(b => !b.classList.contains('tb-hidden-by-width'));
  if (vis.length) vis[0].classList.add('first-visible');
  /* 每一排的第一顆不畫群組分隔線，否則第二排開頭會冒出一條懸空的短豎線。 */
  let lastTop = null;
  for (const b of vis){
    const t = b.offsetTop;
    if (lastTop === null || Math.abs(t - lastTop) >= 4){ b.classList.add('row-start'); lastTop = t; }
  }
  tbLayoutW = host.getBoundingClientRect().width;
  if (more.hidden) tbMoreHide();
  else if (tbOverflowOpen()){
    if (before !== tbOverflowIds.join(',')) tbOverflowShow(); else tbOverflowPlace();
  }
}
/* 1.2.6：記錄 .tb-items 的實際可用寬度，非整條工具列寬度。#editor-wrap 變寬變窄時（拖視窗、拖分隔線、
   左右寬度重新分配），在 ResizeObserver 回呼裡「當場」重排，這一格畫面繪製前就
   排好。原本延到下一格才排，中間那一格用舊排法套新寬度，兩排會被擠成三排再
   彈回來；拖動視窗時每一格都重演一次，就是使用者看到的不停閃爍。
   （記錄寬度的 tbLayoutW 宣告在 tbOverflowIds 旁邊。） */
export function tbPositionNow(){
  /* CP54 API 相容名；CP135 不設定 left/top，只重新計算寬度收納。 */
  if (!tbVisible()) return;
  tbBar.style.left = ''; tbBar.style.top = '';
  if (!tbLayoutRAF) tbLayoutRAF = requestAnimationFrame(tbLayout);
}
export function tbSync(){
  tbBar.classList.toggle('tb-hidden', !tbVisible());
  tbTip.classList.add('tb-hidden'); tbMoreHide();
  if (tbVisible()){ tbUpdateActive(); tbPositionNow(); }
}
export function tbUpdateParagraphLabel(){
  const el = tbBar.querySelector('.tb-paragraph-label'); if (el) el.textContent = tbParagraphName();
}
export function tbNativeHistoryContext(){
  const pe=$('#pe-text'), ae=document.activeElement;
  /* 工具列按鈕本身會奪走 focus；source mode 仍然由 srcview 擁有歷史。 */
  return !!settings.srcmode || ae===srcview || (pe && ae===pe);
}
export function tbUpdateHistory(){
  if (!tbBar) return;
  const native=tbNativeHistoryContext();
  const u=tbBar.querySelector('.tb-btn[data-action="undo"]'), r=tbBar.querySelector('.tb-btn[data-action="redo"]');
  if (u) u.disabled=!native && !undoStack.length;
  if (r) r.disabled=!native && !redoStack.length;
}
export function tbRunHistory(kind){
  if (typeof saveComposing === 'function' && saveComposing()) return;
  const pe=$('#pe-text'), ae=document.activeElement;
  if (settings.srcmode){
    if (kind==='undo') cmdUndo(); else cmdRedo();
    tbUpdateHistory(); return;
  }
  if (pe && ae===pe){
    try { (ae as HTMLElement).focus(); if (document.execCommand && document.execCommand(kind)){ tbUpdateHistory(); return; } } catch(_){ }
  }
  if (kind==='undo') cmdUndo(); else cmdRedo();
  tbUpdateHistory();
}
export function tbUpdateActive(){
  if (!tbVisible()) return;
  let st = { bold:false, italic:false, underline:false, strike:false, mark:false, code:false, link:false };
  const sel = getSelection(), n = sel && sel.rangeCount ? sel.anchorNode : null;
  const host = n ? (n.nodeType === 1 ? n : n.parentElement) : null;
  if (host && editor.contains(host)){
    const tags = []; let insidePre = false, cur = host;
    while (cur && cur !== editor){
      const tg = ((cur as HTMLElement).tagName || '').toLowerCase(); if (tg) tags.push(tg);
      if (tg === 'pre') insidePre = true; cur = cur.parentElement;
    }
    st = tbActiveSet(tags, insidePre);
  }
  Object.keys(st).forEach(k => {
    tbBar.querySelectorAll('.tb-btn[data-action="' + k + '"]').forEach(b => b.classList.toggle('active', !!st[k]));
  });
  tbUpdateParagraphLabel();
  tbUpdateHistory();
}
export function tbTipShow(btn){
  const txt = TT(btn.getAttribute('data-zh') || '', btn.getAttribute('data-en') || '');
  if (!txt) return;
  tbTip.textContent = txt; tbTip.classList.remove('tb-hidden');
  const br = btn.getBoundingClientRect(), tr = tbTip.getBoundingClientRect();
  let left = Math.round(br.left + (br.width - tr.width) / 2);
  left = Math.max(6, Math.min(left, innerWidth - tr.width - 6));
  tbTip.style.left = left + 'px'; tbTip.style.top = Math.round(br.bottom + 6) + 'px';
}
export function tbAppendMenuItem(item){
  const d = document.createElement('div'); d.className = 'tbm-item';
  if (item.checked != null){ d.setAttribute('role','menuitemradio'); d.setAttribute('aria-checked', item.checked ? 'true' : 'false'); }
  else d.setAttribute('role','menuitem');
  const l = document.createElement('span'); l.textContent = TT(item.zh, item.en);
  const k = document.createElement('span'); k.className = 'tbm-k'; k.textContent = item.k || '';
  d.appendChild(l); d.appendChild(k);
  d.addEventListener('mousedown', e => {
    e.preventDefault(); e.stopPropagation(); tbMoreHide();
    item.run(); tbUpdateActive();
  });
  tbMore.appendChild(d); return d;
}
export function tbPopupPlace(anchorBtn){
  tbMore.classList.remove('tb-hidden');
  const br = anchorBtn.getBoundingClientRect(), mr = tbMore.getBoundingClientRect();
  let left = Math.round(br.left + (br.width - mr.width) / 2);
  if (left + mr.width > innerWidth - 8) left = innerWidth - 8 - mr.width;
  if (left < 8) left = 8;
  let top = Math.round(br.bottom + 7);
  if (top + mr.height > innerHeight - 8) top = Math.max(8, Math.round(br.top - mr.height - 7));
  tbMore.style.left = left + 'px'; tbMore.style.top = top + 'px';
}
export function tbParagraphShow(anchorBtn){
  const raw = noIndentParts(tbCurrentRaw()).body, m = raw.match(/^(#{1,6})\s+/), current = m ? Number(m[1].length) : 0;
  tbMore.textContent = ''; tbMore.setAttribute('role','menu');
  const head = document.createElement('div'); head.className = 'tbm-section'; head.textContent = TT('段落樣式','Paragraph style'); tbMore.appendChild(head);
  [{n:0,zh:'正文段落',en:'Body paragraph'},...Array.from({length:6},(_,i)=>({n:i+1,zh:'標題 '+(i+1),en:'Heading '+(i+1)}))]
    .forEach(x => tbAppendMenuItem({ zh:x.zh, en:x.en, checked:current===x.n, run:cmdHeading(x.n) }));
  tbPopupPlace(anchorBtn);
}
export function toolbarCustomizerHTML(){
  /* 1.2.7（M32）：改成三欄的緊湊清單：勾選框、圖示、名稱、快捷鍵。以前每項一張大卡片，
     每張都重複寫「可從頂部工具列直接使用」。 */
  normalizeToolbarItems();
  return `<div class="ekt"><h2>${TT('自訂工具列','Customize toolbar')}</h2>
    <p class="ekt-lead">${TT('勾選要放在格式工具列上的按鈕。視窗太窄時，放不下的會收進第二排最後的「⋯」。',"Choose toolbar buttons to display. On narrow windows, overflow items move under “⋯” on row 2.")}</p>
    <div class="ekt-grid" id="tb-custom-list">${TB_CATALOG.map(t => `<label class="ekt-item"><input type="checkbox" data-tb-custom="${t.id}" ${settings.toolbarItems.includes(t.id)?'checked':''}><span class="ekt-icon" aria-hidden="true">${t.id === 'paragraph' ? '<span class="ekt-text">¶</span>' : t.html}</span><span class="ekt-name">${TT(t.zh,t.en)}</span>${t.k ? `<kbd class="ekt-key">${t.k}</kbd>` : ''}</label>`).join('')}</div>
    <div class="ekt-foot"><button class="ekt-link" id="tb-custom-reset" type="button">${TT('全部勾回預設','Restore default')}</button></div></div>`;
}
export function showToolbarCustomizer(){
  showModal(toolbarCustomizerHTML());
  const box = $('#modal');
  const commit = () => {
    settings.toolbarItems = [...box.querySelectorAll('[data-tb-custom]:checked')].map(x => x.dataset.tbCustom);
    normalizeToolbarItems(); tbBuild(); tbSync(); persist();
  };
  box.querySelectorAll('[data-tb-custom]').forEach(x => x.addEventListener('change', commit));
  const rst = $('#tb-custom-reset'); if (rst) rst.addEventListener('click', () => {
    settings.toolbarItems = [...TB_DEFAULT_ITEMS];
    box.querySelectorAll('[data-tb-custom]').forEach(x => { x.checked = true; });
    tbBuild(); tbSync(); persist();
  });
}
export function cmdToolbar(){ settings.showToolbar = !settings.showToolbar; tbSync(); persist(); Workbench.buildMenubar(); }
export let tbLastPointer = 'mouse';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
tbBar = $('#ty-toolbar');
tbTip = $('#ty-tbtip');
tbMore = $('#ty-tbmore');
window.ekdIcon = ekdIcon;
TB_CATALOG = Object.freeze([
  { id:'paragraph', group:'paragraph', zh:'段落樣式', en:'Paragraph style', html:'<span class="tb-paragraph-label">段落</span><span class="tb-chevron">▾</span>', cls:'tb-paragraph' },
  { id:'bold', group:'inline', zh:'粗體', en:'Bold', k:'⌘B', html:ekdIcon('bold'), run:cmdBold },
  { id:'italic', group:'inline', zh:'斜體', en:'Italic', k:'⌘I', html:ekdIcon('italic'), run:cmdItalic },
  { id:'underline', group:'inline', zh:'底線', en:'Underline', k:'⌘U', html:ekdIcon('underline'), run:cmdUnderline },
  { id:'strike', group:'inline', zh:'刪除線', en:'Strikethrough', html:ekdIcon('strike'), run:cmdStrike },
  { id:'mark', group:'inline', zh:'標記', en:'Highlight', html:ekdIcon('mark'), run:cmdMark },
  { id:'code', group:'inline', zh:'行內程式碼', en:'Inline code', k:'⌘E', html:ekdIcon('code'), run:cmdCode },
  { id:'link', group:'insert', zh:'連結', en:'Link', k:'⌘K', html:ekdIcon('link'), run:cmdLink },
  { id:'image', group:'insert', zh:'圖片', en:'Image', html:ekdIcon('image'), run:cmdImage },
  { id:'inlineMath', group:'insert', zh:'行內數學', en:'Inline math', html:ekdIcon('inlineMath'), run:cmdInlineMath },
  { id:'quote', group:'block', zh:'引言', en:'Block quote', html:ekdIcon('quote'), run:cmdQuote },
  { id:'ul', group:'block', zh:'項目清單', en:'Bullet list', html:ekdIcon('ul'), run:cmdUL },
  { id:'ol', group:'block', zh:'編號清單', en:'Numbered list', html:ekdIcon('ol'), run:cmdOL },
  { id:'task', group:'block', zh:'工作清單', en:'Task list', html:ekdIcon('task'), run:cmdTask },
  { id:'codeBlock', group:'structure', zh:'程式碼區塊', en:'Code block', html:ekdIcon('codeBlock'), run:cmdCodeBlock },
  { id:'mathBlock', group:'structure', zh:'區塊公式', en:'Display math', html:ekdIcon('mathBlock'), run:cmdMathBlock },
  { id:'table', group:'structure', zh:'表格', en:'Table', k:'⌥⌘T', html:ekdIcon('table'), run:cmdTable },
  { id:'hr', group:'structure', zh:'水平分隔線', en:'Horizontal rule', html:ekdIcon('hr'), run:cmdHR },
  { id:'clear', group:'cleanup', zh:'清除格式', en:'Clear formatting', k:'⌘\\', html:ekdIcon('clear'), run:cmdClearFormat }
]);
setTB_DEFAULT_ITEMS(Object.freeze(TB_CATALOG.map(x => x.id)));
setTB_TOOL_IDS(new Set(TB_DEFAULT_ITEMS));
tbBar.addEventListener('mousedown', e => {
  const btn = e.target && e.target.closest ? e.target.closest('.tb-btn[data-action]') : null;
  if (!btn) return;
  e.preventDefault(); e.stopPropagation();
  if (btn.disabled) return;
  const id = btn.dataset.action;
  if (id === 'undo' || id === 'redo'){ tbMoreHide(); tbRunHistory(id); return; }
  if (id === 'paragraph'){
    if (!tbMore.classList.contains('tb-hidden') && tbMore.dataset.kind === 'paragraph') tbMoreHide();
    else { tbOverflowHide(); tbMore.dataset.kind = 'paragraph'; tbParagraphShow(btn); }
    return;
  }
  if (id === 'more'){
    /* 滑鼠：移過去就已經打開，按下去不要反而關掉；觸控／筆：點一下開、再點一下關。 */
    if (tbOverflowOpen() && tbLastPointer !== 'mouse') tbOverflowHide(); else tbOverflowShow();
    return;
  }
  if (id === 'customize'){ tbMoreHide(); showToolbarCustomizer(); return; }
  const tool = tbTool(id); tbMoreHide();
  if (tool && tool.run) tool.run();
  tbUpdateActive();
});
tbBar.addEventListener('mouseover', e => { const b = e.target && e.target.closest ? e.target.closest('.tb-btn[data-action]') : null; if (b && !b.classList.contains('tb-overflow-btn')) tbTipShow(b); else tbTip.classList.add('tb-hidden'); });
tbBar.addEventListener('pointerdown', e => { tbLastPointer = e.pointerType || 'mouse'; }, true);
tbBar.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse' || !e.target || !e.target.closest) return;
  if (e.target.closest('.tb-overflow-btn')){ if (tbOverflowOpen()) { clearTimeout(tbOverflowTimer); tbOverflowTimer = 0; } else tbOverflowShow(); }
  else if (e.target.closest('.tb-overflow-pop')){ clearTimeout(tbOverflowTimer); tbOverflowTimer = 0; }
  else if (tbOverflowOpen()) tbOverflowLater();
});
tbBar.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && tbOverflowOpen()) tbOverflowLater(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && tbOverflowOpen()) tbOverflowHide(); });
tbBar.addEventListener('mouseleave', () => tbTip.classList.add('tb-hidden'));
document.addEventListener('selectionchange', () => { if (tbVisible()) tbUpdateActive(); });
window.addEventListener('resize', tbPositionNow);
/* 初次量測後，論文、公式及字色工具才可能掛入；切換模式也會顯隱論文鈕。
   這些都不改變 #editor-wrap 寬度。只追蹤影響排版的直接增刪及側組顯隱，
   忽略排版本身的「⋯」與浮窗變動。 */
if (typeof MutationObserver === 'function'){
  new MutationObserver(changes => {
    const affectsLayout = changes.some(({type, target, oldValue}) => {
      if (type === 'childList') return (target as HTMLElement).matches('.tb-row,.tb-items');
      return (target as HTMLElement).closest('.tb-row') && !(target as HTMLElement).closest('.tb-items') && (target as HTMLElement).hidden !== (oldValue !== null);
    });
    if (affectsLayout) tbLayout();
  }).observe(tbBar, {childList:true, subtree:true, attributeFilter:['hidden'], attributeOldValue:true});
}
if (document.fonts){
  document.fonts.ready.then(tbPositionNow);
  document.fonts.addEventListener('loadingdone', tbPositionNow);
}
if (typeof ResizeObserver === 'function'){
  const tbWrapEl = $('#editor-wrap');
  if (tbWrapEl) new ResizeObserver(() => {
    if (!tbVisible() || !tbBar.isConnected) return;
    const host = tbBar.querySelector('.tb-items');
    if (host && host.getBoundingClientRect().width !== tbLayoutW) tbLayout();
  }).observe(tbWrapEl);
}
document.addEventListener('mousedown', e => {
  if ((!tbMore.classList.contains('tb-hidden') || tbOverflowOpen()) && !tbMore.contains(e.target) && !tbBar.contains(e.target)) tbMoreHide();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !tbMore.classList.contains('tb-hidden')) tbMoreHide(); });
tbSync();
}
