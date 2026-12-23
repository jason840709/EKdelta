import { caretOffsetIn, setCaret, setCaretRange } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { activeIndex, blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { structuredLocalText } from '../document/current-text.ts';
import { onEdited } from './block-lifecycle.ts';
import { pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { refreshBlockMathPreview, showMathPreview } from './math-preview.ts';
import { schedulePaginate } from '../layout/schedule.ts';

/* ============ CP79:⌘D 選取單字 / ⇧⌘D 刪除單字 ============ */
/* 純函式:游標位移 → 單字範圍 [s,e)。有 Intl.Segmenter 走 ICU 詞界(CJK 斷詞友善),
   無則退類別運行(拉丁詞/假名/諺文/漢字各自成類,標點單字元)。
   錨定:游標右側非空白優先,否則左側;兩側皆空白 → 選整段空白運行。 */
export function wordSpanAt(text, off){
  if (typeof text !== 'string' || !text.length) return [0, 0];
  const n = text.length;
  if (!(off >= 0)) off = 0;
  if (off > n) off = n;
  const isSp = ch => /\s/.test(ch);
  let a = -1;
  if (off < n && !isSp(text[off])) a = off;
  else if (off > 0 && !isSp(text[off - 1])) a = off - 1;
  if (a < 0){
    let s = off, e = off;
    while (s > 0 && isSp(text[s - 1])) s--;
    while (e < n && isSp(text[e])) e++;
    return [s, e];
  }
  if (typeof Intl !== 'undefined' && Intl.Segmenter){
    try {
      for (const seg of new Intl.Segmenter(undefined, { granularity:'word' }).segment(text)){
        if (seg.index <= a && a < seg.index + seg.segment.length)
          return [seg.index, seg.index + seg.segment.length];
      }
    } catch(_){ /* 環境異常 → 走後備 */ }
  }
  const cls = ch =>
    /[A-Za-z0-9_\u00C0-\u024F]/.test(ch) ? 'w' :
    /[\u3040-\u30FF]/.test(ch)           ? 'j' :
    /[\uAC00-\uD7AF]/.test(ch)           ? 'k' :
    /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/.test(ch) ? 'c' :
    isSp(ch) ? 's' : 'p';
  const c0 = cls(text[a]);
  if (c0 === 'p') return [a, a + 1];
  let s = a, e = a + 1;
  while (s > 0 && cls(text[s - 1]) === c0) s--;
  while (e < n && cls(text[e]) === c0) e++;
  return [s, e];
}
/* 目前編輯焦點所在的可編輯容器(區塊原始碼態/行內浮層/表格儲存格) */
export function wordEditCtx(){
  if (mathEditEl) return { kind:'math', el: mathEditEl, text: structuredLocalText(mathEditEl, mathEditInfo) };
  if (tableEdit){
    const sel = getSelection();
    let cell = null;
    if (sel.rangeCount){
      let nd = sel.getRangeAt(0).startContainer;
      if (nd.nodeType !== 1) nd = nd.parentNode;
      cell = nd && (nd as HTMLElement).closest ? (nd as HTMLElement).closest('[data-r]') : null;
      if (cell && !tableEdit.el.contains(cell)) cell = null;
    }
    if (!cell) cell = tableEdit.el.querySelector(`[data-r="${tableEdit.cell.r}"][data-c="${tableEdit.cell.c}"]`);
    return cell ? { kind:'cell', el: cell, text: cell.textContent } : null;
  }
  const i = activeIndex, el = i >= 0 ? editor.children[i] : null;
  if (!el || !el.classList.contains('active')) return null;
  return { kind:'block', el, i, text: blocks[i] ?? '' };
}
export function cmdSelectWord(){
  const ctx = wordEditCtx();
  if (!ctx) return;
  const r = wordSpanAt(ctx.text, caretOffsetIn(ctx.el));
  if (r[1] > r[0]) setCaretRange(ctx.el, r[0], r[1]);
}
export function cmdDeleteWord(){
  const ctx = wordEditCtx();
  if (!ctx) return;
  const r = wordSpanAt(ctx.text, caretOffsetIn(ctx.el));
  const s = r[0], e = r[1];
  if (e <= s) return;
  const next = ctx.text.slice(0, s) + ctx.text.slice(e);
  if (ctx.kind === 'math'){
    /* 沿 acApply mathEl 分支:浮層提交時整包入 undo,此處不 pushUndo */
    ctx.el.textContent = next;
    setCaret(ctx.el, s);
    if (mathEditInfo && mathEditInfo.isMath) showMathPreview(ctx.el, ctx.el.textContent);
    return;
  }
  pushUndo();
  if (ctx.kind === 'cell'){
    setSuppressSel(suppressSel + 1);
    ctx.el.textContent = next;
    setCaret(ctx.el, s);
    requestAnimationFrame(function(){ setSuppressSel(Math.max(0, suppressSel - 1)); });
    Editing.syncTableFromDOM();
    onEdited(); Workbench.updateBlockInfo(); schedulePaginate();
    return;
  }
  blocks[ctx.i] = next;
  setSuppressSel(suppressSel + 1);
  ctx.el.textContent = next;
  setCaret(ctx.el, s);
  requestAnimationFrame(function(){ setSuppressSel(Math.max(0, suppressSel - 1)); });
  onEdited(); Workbench.updateBlockInfo(); refreshBlockMathPreview(); schedulePaginate();
}
/* ============ CP80:⌘L 選取表格列 / 目前行 ============ */
/* 純函式:游標位移 → 換行界定的行範圍 [s,e)(不含換行字元本身)。
   off=0 特判:lastIndexOf('\n', -1) 會被夾成 fromIndex 0 而誤命中首字元換行。
   游標恰在 \n 上=選它左側那一行;單行文本=全選。 */
export function lineSpanAt(text, off){
  if (typeof text !== 'string' || !text.length) return [0, 0];
  const n = text.length;
  if (!(off >= 0)) off = 0;
  if (off > n) off = n;
  const s = off === 0 ? 0 : text.lastIndexOf('\n', off - 1) + 1;
  let e = text.indexOf('\n', off);
  if (e < 0) e = n;
  return [s, e];
}
export function cmdSelectRow(){
  const ctx = wordEditCtx();
  if (!ctx) return;
  if (ctx.kind === 'cell'){
    /* Markdown _selectLine 語意:儲存格內=選取整列 <tr>(跨儲存格 Range,供複製/檢視) */
    const tr = ctx.el.closest('tr');
    if (!tr) return;
    setSuppressSel(suppressSel + 1);
    const rg = document.createRange(); rg.selectNodeContents(tr);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg);
    requestAnimationFrame(function(){ setSuppressSel(Math.max(0, suppressSel - 1)); });
    return;
  }
  const r = lineSpanAt(ctx.text, caretOffsetIn(ctx.el));
  if (r[1] > r[0]) setCaretRange(ctx.el, r[0], r[1]);
}
