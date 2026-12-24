import { inlineTypedSelection } from '../commands/rendered-format.ts';
import {
  editContextStamp,
  editContextValid,
  mathEditEl,
  mathEditInfo,
  tableEdit,
} from '../core/edit-state.ts';
import { activeIndex, blocks, composing, editor, inPaperMode, setSuppressSel, settings, suppressSel } from '../core/state.ts';
import { getRawText, pendingLocalEditSource } from '../document/current-text.ts';
import { mouseGesture, routeCollapsedCaret } from '../editor/activation.ts';
import { acOnInput } from '../editor/autocomplete.ts';
import { activate, deactivate, onEdited, onSelectionChange, rerender } from '../editor/block-lifecycle.ts';
import { clearStaleMathEdit } from '../editor/edit-session.ts';
import { armUndoAfterPause, pushUndo, pushUndoSoft } from '../editor/history.ts';
import { normalizeStructuredSentinel } from '../editor/inline-math-edit.ts';
import { ilArmUndo, startPlainEdit } from '../editor/inline-text-edit.ts';
import { refreshBlockMathPreview, showMathPreview } from '../editor/math-preview.ts';
import { blockElOf, blockIndexOf, paperRawToDomPoint } from '../editor/rendered-mapping.ts';
import { syncTableFromDOM } from '../tables/exact-table.ts';
import { caretAfterGuarded, guardStart, guarded, replaceSelection, selectionInTable } from './selection-edit.ts';

/* ---------- 輸入 / 貼上 ---------- */
/* CP100b:快照拍攝時點前移 — input 事件觸發時 DOM 已含新字,舊快照因此含首鍵
   (單鍵單位的快照 undo 形同 no-op,連打靠 400ms 合併掩蓋)。beforeinput 於字元
   落地前拍,undo 邊界自此不含首鍵;composing 與公式/樣式編輯不介入。 */
/* Keep native beforeinput/input and the undo snapshot in order. Only
   commit when the browser actually inserts this key in the same file. */
export let typedSelection = null;
export function commitTypedSelection(edit, e){
  const {i, el, before, base, prefix, suffix} = edit;
  if (before.defaultPrevented || e.inputType !== 'insertText' || !e.data ||
      before.data !== e.data || e.target !== editor || !editContextValid(edit, i) ||
      editor.children[i] !== el || blocks[i] !== base) return false;
  if (mathEditEl) clearStaleMathEdit();
  deactivate(true);
  const raw = prefix + e.data + suffix, caret = prefix.length + e.data.length;
  blocks[i] = raw;
  rerender(i);
  const point = paperRawToDomPoint(el, raw, caret);
  if (!point?.node || !startPlainEdit(el, i, point.node, point.off, caret, true, true))
    activate(i, caret);
  onEdited();
  return true;
}
/* Native typing may beat selectionchange, or move beyond a local host
   while its own DOM change is suppressing that event. Resolve the current
   caret before the undo snapshot; let the browser insert the text once. */
/** 組字開始之前：選取的字先從原稿拿掉；游標所在的地方還沒開啟編輯就開啟。 */
export function prepareComposition(){
  if (mouseGesture || tableEdit || settings.srcmode || inPaperMode()) return;
  selectionInTable();
  if (!replaceSelection()) openAtCaret(getSelection());
  guardStart();
}
/* 程式自己放游標後的那一格畫面會先不理會游標通知（suppressSel），但使用者真的打字了就要開啟。 */
export function openAtCaret(sel){
  if (!sel?.rangeCount || !sel.isCollapsed || activeIndex >= 0 || mathEditEl || !editor.contains(sel.anchorNode)) return;
  if (sel.anchorNode === editor){                    // 剛開檔時游標停在整份文件的開頭，還沒進到段落裡
    const el = editor.children[Math.min(sel.anchorOffset, editor.children.length - 1)];
    if (el) sel.collapse(el, 0);
  }
  const held = suppressSel; setSuppressSel(0); onSelectionChange(); setSuppressSel(suppressSel + held);
}
export function prepareParagraphInput(e){
  if (e.inputType !== 'insertText' || e.defaultPrevented || e.target !== editor ||
      mouseGesture || tableEdit || settings.srcmode || inPaperMode()) return;
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return;
  if (!sel.isCollapsed && e.data && sel.anchorNode !== sel.focusNode){
    const el = blockElOf(sel.anchorNode);
    if (!el || el !== blockElOf(sel.focusNode) || !el.querySelector(':scope > p.md-p')) return;
    const i = blockIndexOf(el);
    if (i < 0 || i === activeIndex) return;
    const result = inlineTypedSelection(el, i, sel);
    if (result) return {i, el, before:e, base:blocks[i], ctx:editContextStamp(i), ...result};
    return;
  }
  const n = sel.anchorNode;
  /* 標題、清單、空白段落：游標在裡面，但沒有在編輯（例如換檔回來直接打字）。現在就開啟，
     否則這個字會打進畫面、接著隨畫面重畫而消失。游標剛移過來、通知還沒到的情形由 activation.ts 先補上。 */
  const openNow = () => openAtCaret(sel);
  if (!n || n.nodeType !== 3){ openNow(); return; }
  if (mathEditEl && mathEditEl.contains(n)) return;
  const p = n.parentElement.closest('p.md-p');
  if (!p || p.parentElement.parentElement !== editor){ openNow(); return; }
  if (n.parentElement.closest('a,button,[contenteditable="false"],.md-math,.md-link')) return;

  if (sel.isCollapsed){
    if (mathEditEl && !pendingLocalEditSource()) return;
    routeCollapsedCaret(sel);
    return;
  }
  /* Only a single literal text node can carry its selection to raw DOM
     unchanged. Never interpret a range crossing markup as source offsets. */
  if (mathEditEl || sel.focusNode !== n || p.firstChild !== n || p.lastChild !== n) return;
  const el = p.parentElement, i = blockIndexOf(el);
  if (i < 0 || blocks[i] !== ((n as HTMLElement) as any).data) return;
  const a = sel.anchorOffset, b = sel.focusOffset;
  deactivate(true);
  activate(i, a);
  sel.setBaseAndExtent(el.firstChild, a, el.firstChild, b);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

editor.addEventListener('beforeinput', (e) => {
  typedSelection = null;
  if (composing || e.isComposing) return;
  /* 選取的字還是排好的樣子：從原稿改掉，不讓瀏覽器改畫面 */
  if (!e.defaultPrevented && (e.inputType === 'insertText' && e.data ? replaceSelection(e.data) : /^delete/.test(e.inputType) && replaceSelection('', { raw:true }))){ e.preventDefault(); return; }
  typedSelection = prepareParagraphInput(e);
  if (typedSelection){ pushUndo(); return; }
  if (e.inputType === 'insertText' && !e.defaultPrevented) guardStart();
  if (mathEditEl){ ilArmUndo(); return; }            /* T8 v1.1(CP102):il 首次變更前拍快照 */
  pushUndoSoft();
});
editor.addEventListener('input', e => {
  const edit = typedSelection; typedSelection = null;
  if (composing) return;
  caretAfterGuarded();
  if (edit && commitTypedSelection(edit, e)) return;
  if (mathEditEl){                                   // 公式/樣式／結構內容編輯:提交前不動 blocks
    normalizeStructuredSentinel();
    if (mathEditInfo && mathEditInfo.isMath) showMathPreview(mathEditEl, mathEditEl.textContent);
    if (guarded()) setTimeout(acOnInput, 0); else acOnInput();   // CP53:行內編輯中的補全重評估；墊的字拿掉之後位置才對
    return;
  }
  if (tableEdit){                                    // 表格編輯:儲存格 → 模型 → blocks 即時同步
    syncTableFromDOM();                              /* CP100b:快照已由 beforeinput 拍 */
    // Group uninterrupted cell typing by the existing 400 ms pause,
    // not the time elapsed since the user first opened the table.
    if (tableEdit.cp162dExact && (e as any).inputType === 'insertText') armUndoAfterPause();
    onEdited();
    return;
  }
  /* 快照已由 beforeinput 於字元落地前拍(CP100b)。
     即時同步權威資料:每次輸入立刻回寫 blocks[],
     徹底消除「切換檔案/失焦時機」造成的內容遺失(Checkpoint 4.1) */
  if (activeIndex >= 0 && editor.children[activeIndex])
    blocks[activeIndex] = getRawText(editor.children[activeIndex]);
  refreshBlockMathPreview();
  acOnInput();                                       // CP53:原始碼塊輸入 → 補全重評估
  onEdited();
});
}
