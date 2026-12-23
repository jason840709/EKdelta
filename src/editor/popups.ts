/* 編輯區上方的浮動選單：目前開著哪一個、怎麼收起來。 */
export let ctxMenuEl = null;
export function hideCtxMenu(){
  if (ctxMenuEl) ctxMenuEl.style.display = 'none';
}

/* CP49:表格右鍵選單 — body 層單例固定定位;mousedown preventDefault 防奪儲存格焦點 */
export let tblMenuEl = null;
export function tblMenuOpen(){
  return !!(tblMenuEl && tblMenuEl.style.display === 'block');
}
export function hideTblMenu(){
  if (tblMenuEl) tblMenuEl.style.display = 'none';
}
/* CP119:表格版面面板。面板在 editor 外，但 blur 守門會保留表格編輯狀態；
   所有控制直接更新目前 table DOM 與同一份 Markdown metadata，不重掛、不奪 select 焦點。 */
export let tblLayoutEl = null;
export function tblLayoutOpen(){ return !!(tblLayoutEl && !tblLayoutEl.classList.contains('tlp-hidden')); }
export function hideTblLayout(){ if (tblLayoutEl) tblLayoutEl.classList.add('tlp-hidden'); }

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCtxMenuEl(value) { ctxMenuEl = value; return value; }
export function setTblLayoutEl(value) { tblLayoutEl = value; return value; }
export function setTblMenuEl(value) { tblMenuEl = value; return value; }
