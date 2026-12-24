import { caretOffsetIn, setCaret, setCaretRange } from '../core/caret.ts';
import { cp162DEdit, mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { activeIndex, blocks, editor, setComposing } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { pushUndoSoft } from '../editor/history.ts';
import { normalizeStructuredSentinel } from '../editor/inline-math-edit.ts';
import { ilArmUndo } from '../editor/inline-text-edit.ts';
import { refreshBlockMathPreview, showMathPreview } from '../editor/math-preview.ts';
import { blockElOf, offsetInBlock } from '../editor/rendered-mapping.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { syncTableFromDOM } from '../tables/exact-table.ts';
import { prepareComposition } from './input.ts';

/* 自動配對(規格 §5.4,Checkpoint 4.1 智慧升級):
   ‧ 括號/引號:插入配對、跳過既有閉合、選取包覆
   ‧ Markdown 記號 * _ ~ = $:打一個 → x|x;在 x|x 中再打一個 → xx|xx(粗體/螢光/顯示公式一氣呵成)
   ‧ 防呆:英數字後不配對(2*3、snake_case、100$)、don't 撇號、行首連打 ` 走圍欄流程、
     code/math/table 區塊內不配對 Markdown 記號、IME 組字期間不介入 */
export const PAIR_OPEN  = { '(':')', '[':']', '{':'}' };
export const PAIR_SAME  = new Set(['"', "'", '`', '*', '_', '~', '=', '$']);
export const PAIR_WRAP  = { '*':'*','_':'_','~':'~','=':'=','$':'$','"':'"',"'":"'",'`':'`', ...PAIR_OPEN };
export const PAIR_CLOSE = new Set([')', ']', '}']);
export const PAIR_DEL   = { ...PAIR_OPEN, '"':'"', "'":"'", '`':'`', '*':'*','_':'_','~':'~','=':'=','$':'$' };
export const PAIR_GROW  = '*_~=$';                    // 支援 x|x → xx|xx 擴展的記號
export function pairApply(el, next, caret, selEnd?){
  blocks[activeIndex] = next;
  el.textContent = next;
  el.className = activeClassFor(next);
  if (selEnd !== undefined) setCaretRange(el, caret, selEnd);
  else setCaret(el, caret);
  onEdited();
}
export function tryAutoPair(e){
  if (activeIndex < 0 || e.metaKey || e.ctrlKey || e.altKey) return false;
  const ch = e.key;
  if (ch.length !== 1 || (!(ch in PAIR_WRAP) && !PAIR_CLOSE.has(ch))) return false;
  const el = editor.children[activeIndex];
  const src = getRawText(el);
  const sel = getSelection();
  const bt = blockType(src);

  /* 選取包覆:任何配對字元都可一鍵包住選取文字 */
  if (ch in PAIR_WRAP && !sel.isCollapsed && blockElOf(sel.focusNode) === el && blockElOf(sel.anchorNode) === el){
    const a = offsetInBlock(el, sel.anchorNode, sel.anchorOffset);
    const b = offsetInBlock(el, sel.focusNode, sel.focusOffset);
    const s0 = Math.min(a, b), e0 = Math.max(a, b);
    pushUndoSoft();
    pairApply(el, src.slice(0, s0) + ch + src.slice(s0, e0) + PAIR_WRAP[ch] + src.slice(e0), s0 + 1, e0 + 1);
    return true;
  }
  if (!sel.isCollapsed) return false;
  const off = caretOffsetIn(el);
  const prev = src[off - 1] || '', next = src[off] || '';

  if (PAIR_CLOSE.has(ch) && next === ch){ setCaret(el, off + 1); return true; }   // 跳過閉合括號

  if (PAIR_SAME.has(ch)){
    if (next === ch){
      /* 智慧擴展:恰為 x|x 時再打 x → xx|xx(例:$|$ → $$|$$、*|* → **|**) */
      if (PAIR_GROW.includes(ch) && prev === ch && src[off - 2] !== ch && src[off + 1] !== ch){
        pushUndoSoft();
        pairApply(el, src.slice(0, off) + ch + src[off] + ch + src.slice(off + 1), off + 1);
        return true;
      }
      setCaret(el, off + 1); return true;                    // 其餘:跳過既有閉合
    }
    if (ch === "'" && /[A-Za-z0-9]/.test(prev)) return false;             // don't
    if (PAIR_GROW.includes(ch)){
      if (/[A-Za-z0-9]/.test(prev)) return false;                          // 2*3、a_b、100$
      if (bt === 'code' || bt === 'math' || bt === 'table') return false;  // 原始區塊內不配對記號
      if (ch === '$' && /[0-9]/.test(next)) return false;                  // 游標插在數字前
    }
    if (ch === '`'){
      if (bt === 'code' || bt === 'table') return false;
      if (/^`+$/.test(src.slice(0, off))) return false;                    // 行首連打 ` → 圍欄流程
    }
    pushUndoSoft();
    pairApply(el, src.slice(0, off) + ch + ch + src.slice(off), off + 1);
    return true;
  }
  if (ch in PAIR_OPEN){
    pushUndoSoft();
    pairApply(el, src.slice(0, off) + ch + PAIR_OPEN[ch] + src.slice(off), off + 1);
    return true;
  }
  return false;
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

/* ---------- §6 鍵盤事件 ---------- */
editor.addEventListener('compositionstart', () => { prepareComposition(); setComposing(true); ilArmUndo(); });  /* T8 v1.1:IME 組字前武裝 il 快照 */
editor.addEventListener('compositionend',   () => {
  setComposing(false);
  if(cp162DEdit)return;
  if (mathEditEl){ normalizeStructuredSentinel(); if (mathEditInfo && mathEditInfo.isMath) showMathPreview(mathEditEl, mathEditEl.textContent); onEdited(); return; }
  if (tableEdit){ syncTableFromDOM(); onEdited(); return; }
  if (activeIndex >= 0 && editor.children[activeIndex])
    blocks[activeIndex] = getRawText(editor.children[activeIndex]);
  refreshBlockMathPreview();
  onEdited();
});
}
