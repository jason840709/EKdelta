import { applyListIndent } from '../commands/list-indent.ts';
import { caretOffsetIn, setCaret, setCaretRange, showLastLine } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { activeIndex, blocks, composing, editor, settings } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import { acHandleKeydown, acVisible } from '../editor/autocomplete.ts';
import {
  activate,
  commitMathEdit,
  deactivate,
  insertBlockAfter,
  onEdited,
  removeBlockAt,
  rerender,
} from '../editor/block-lifecycle.ts';
import { captureBlockCommandSelection } from '../editor/block-selection.ts';
import { containerEdit, cp162C2HandleBoundary, cp162C2HandleEnter } from '../editor/containers/editing.ts';
import { deleteMulti, multiBlockSelection } from '../editor/cross-block.ts';
import { pushUndo, pushUndoSoft, sameUndoStep } from '../editor/history.ts';
import { caretAfterMath } from '../editor/inline-math-edit.ts';
import { insertTextAtCaret } from '../editor/insert-text.ts';
import { hideTblLayout, hideTblMenu, tblLayoutOpen, tblMenuOpen } from '../editor/popups.ts';
import { blockElOf, blockIndexOf, offsetInBlock } from '../editor/rendered-mapping.ts';
import { selectDocument } from '../editor/selection-source.ts';
import {
  applyStructuredSoftBreak,
  handleStructuredEditEnter,
  structuredBoundaryDelete,
} from '../editor/structured-edit.ts';
import { PAIR_DEL, tryAutoPair } from './shortcuts-early.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { splitMarks } from '../markdown/format/cut.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';
import { RE, SETEXT_RE, markdownFenceClose, markdownFenceOpen } from '../markdown/code-highlight.ts';
import { isMathBlockCloseLine } from '../markdown/math-render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { enterTableEdit, exitTableEdit } from '../tables/exact-table.ts';
import { focusTableCell } from '../tables/table-dom.ts';
import { moveCellRow, tabMoveCell } from '../tables/table-menu.ts';
import { tableOp } from '../tables/table-operations.ts';
import { reveal } from '../editor/offscreen.ts';
import { hiddenInitialCaret, openAtCaret } from './input.ts';
import { deleteBeside, emptyEditBox, replaceSelection, selectionInTable } from './selection-edit.ts';

export function handleEnterBase(shift){
  if (activeIndex < 0) return;
  const el = editor.children[activeIndex];
  const src = getRawText(el);
  const off = caretOffsetIn(el);
  const type = blockType(src.includes('\n') ? src : blocks[activeIndex] = src);
  /* 選了一段字再按 Enter：前半留到選取的開頭，後半從選取的結尾接續 */
  const selection = typeof captureBlockCommandSelection === 'function' ? captureBlockCommandSelection() : null;
  const end = selection?.i === activeIndex ? selection.end : off;
  if(shift){
    const ctx=containerEdit?.context;
    if(ctx&&ctx.i===activeIndex&&['list_item','blockquote'].includes(ctx.ownerType)){
      const prefix=src.slice(0,Math.min(ctx.lineStart,off));
      return applyStructuredSoftBreak(activeIndex,{head:src.slice(0,off),next:prefix+src.slice(end),offset:prefix.length},selection);
    }
  }

  /* 程式碼/表格區塊內:Enter = 區塊內換行 */
  if (src.includes('\n') || type === 'code' || type === 'table' || shift){
    pushUndoSoft();
    const next = src.slice(0, off) + '\n' + src.slice(end);
    blocks[activeIndex] = next;
    el.textContent = next; showLastLine(el);
    setCaret(el, off + 1);
    onEdited(); return;
  }

  pushUndo();
  let [a, b] = splitMarks(src, off, end);

  /* 清單自動接續;空清單項 → 跳出清單 */
  const lm = a.match(/^(\s*)([-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)(.*)$/);
  let prefix = '';
  if (lm){
    if (lm[3] === '' && b === ''){             // 空項目:降級為段落
      blocks[activeIndex] = '';
      el.className = 'block active';
      el.textContent = '';
      setCaret(el, 0); onEdited(); return;
    }
    const om=lm[2].match(/^(\d+)([.)])\s+$/);
    prefix = om ? lm[1] + (+om[1] + 1) + om[2] + ' '
                : lm[1] + lm[2].replace(/\[[xX]\]/, '[ ]');
  } else if (/^>\s?/.test(a) && b !== ''){
    prefix = '> ';
  } else if (RE.fence.test(a)){                // 輸入 ``` 後按 Enter → 展開程式碼區塊
    blocks[activeIndex] = a + '\n' + (b || '') + '\n' + a.match(RE.fence)[1];
    el.className = 'block active raw-mono';
    el.textContent = blocks[activeIndex];
    setCaret(el, a.length + 1); onEdited(); return;
  } else if (a.trim() === '$$' && b === ''){   // 輸入 $$ 後按 Enter → 展開數學區塊
    blocks[activeIndex] = '$$\n\n$$';
    el.className = 'block active raw-mono';
    el.textContent = blocks[activeIndex];
    setCaret(el, 3); onEdited(); return;
  }

  blocks[activeIndex] = a;
  deactivate(false);   // CP32:head 已寫入 a,不可再從 DOM(仍為整行)回讀覆蓋(修行中 Enter 尾文重複)
  const i = blockIndexOf(el);
  insertBlockAfter(i, prefix + b);
  activate(i + 1, prefix.length);
  if (settings.typewriter) reveal(editor.children[i+1], { block:'center' });
  onEdited();
}

export function handleBackspaceBase(){
  if (activeIndex < 0) return false;
  const el = editor.children[activeIndex];
  const off = caretOffsetIn(el);
  /* CP38 合併:Claude 版補足的 active/raw 路徑。若清單因其他操作已進入
     原始碼態,游標仍在 marker 後方時 Backspace 也應一次取消整個清單。 */
  if (getSelection().isCollapsed && off > 0){
    const srcL = getRawText(el);
    const tL = blockType(srcL);
    const pmL = srcL.match(/^(\s*[-*+]\s+(?:\[[ xX]\]\s+)?|\s*\d+[.)]\s+)/);
    if ((tL === 'ul' || tL === 'ol' || tL === 'task') && pmL && off === pmL[0].length){
      pushUndo();
      const next = srcL.slice(pmL[0].length);
      blocks[activeIndex] = next;
      el.textContent = next;
      el.className = activeClassFor(next);
      setCaret(el, 0);
      onEdited(); Workbench.updateBlockInfo(); schedulePaginate();
      return true;
    }
  }
  if (getSelection().isCollapsed && off > 0){                 // 空配對:一次刪除兩字元
    const src = getRawText(el);
    if (PAIR_DEL[src[off - 1]] && PAIR_DEL[src[off - 1]] === src[off]){
      pushUndoSoft();
      const next = src.slice(0, off - 1) + src.slice(off + 1);
      blocks[activeIndex] = next; el.textContent = next;
      el.className = activeClassFor(next);
      setCaret(el, off - 1);
      onEdited(); return true;
    }
  }
  if (off > 0 || !getSelection().isCollapsed) return false;   // 交給瀏覽器
  const i = activeIndex;
  if (i === 0) return true;                    // 文件開頭:不動作
  const cur = getRawText(el), prev = blocks[i-1];
  if (!joinable(prev, cur) || (!cur.trim() && underlines(prev, blocks[i+1]))) return true;
  pushUndo();
  deactivate(false);
  blocks[i-1] += cur;
  removeBlockAt(i);
  rerender(i-1);
  if (!cur && blockType(prev) === 'table') lastCell(i-1);
  else activate(i-1, !cur && FENCED.test(prev) && prev.includes('\n') ? prev.lastIndexOf('\n') : prev.length);   // 游標接到程式碼、公式的最後一行內容，不是圍欄後面
  onEdited(); return true;
}
/** 游標放進表格的最後一格，不是表格原始碼的最後面：在那裡打的字會接在最後一列外面。 */
function lastCell(i: number): void {
  enterTableEdit(i, { r: 0, c: 0 });
  const cell = [...(tableEdit?.el.querySelectorAll('[data-r][data-c]') ?? [])].at(-1);
  if (cell) focusTableCell(+cell.dataset.r, +cell.dataset.c, true);
}
const FENCED = /^\s*(?:`{3}|~{3}|\$\$)/;
/** 兩段能不能接成一段。程式碼、表格、公式、分隔線不能和文字接在一起，否則圍欄和框線會壞掉；其中一段是空的就沒關係。 */
const joinable = (a: string, b: string): boolean =>
  !a.trim() || !b.trim() || ![a, b].some((raw) => raw.includes('\n') || ['table', 'math', 'code', 'hr'].includes(blockType(raw)));
/** 文字下面緊接著 --- 或 ===，重新開檔就會變成底線式標題；中間的空行不能拿掉。 */
const underlines = (text: string, next?: string): boolean => !!text.trim() && !text.includes('\n') && SETEXT_RE.test(next ?? '');
/** 段尾往後刪：和下一段合併。原生的只合併畫面，下一段原文會殘留。 */
function joinNext(): void {
  const i = activeIndex, raw = getRawText(editor.children[i]), next = blocks[i+1];
  if (i + 1 >= blocks.length || !joinable(raw, next) || (!next.trim() && underlines(raw, blocks[i+2]))) return;
  pushUndo();
  blocks[i] = raw + next;
  removeBlockAt(i+1);
  activate(i, raw.length);
  onEdited();
}
/** 編輯整段原始碼時，瀏覽器準備刪的範圍（刪到行首、刪一個詞、刪到行尾）要先看過：
    跨到隔壁段落，瀏覽器只會把兩段的畫面接起來，原稿會少一段又多一段，所以改用段首、段尾的合併；
    碰到程式碼與公式的圍欄那一行，整塊會壞掉，就不刪。回傳 true 表示不讓瀏覽器自己刪。 */
export function deleteOverEdge(e: InputEvent): boolean {
  const el = activeIndex >= 0 ? editor.children[activeIndex] : null, target = e.getTargetRanges()[0], sel = getSelection();
  if (!el || !target || !sel?.isCollapsed || !el.contains(sel.anchorNode)) return false;
  const raw = getRawText(el), at = caretOffsetIn(el);
  let from = el.contains(target.startContainer) ? offsetInBlock(el, target.startContainer, target.startOffset) : -1;
  let to = el.contains(target.endContainer) ? offsetInBlock(el, target.endContainer, target.endOffset) : raw.length + 1;
  if (from === to){ if (/Backward$/.test(e.inputType)) from--; else to++; }   // 已經在行首或行尾：瀏覽器說範圍是空的，實際上會多刪一個字
  const part = (x: number, y: number) => { pushUndoSoft(); setCaretRange(el, x, y); document.execCommand('delete'); };   // 只刪這一段裡的；execCommand 不會送 beforeinput，復原要自己記
  if (from < 0){ if (at) part(0, at); else handleBackspace(); return true; }
  if (to > raw.length && activeIndex === blocks.length - 1 && at === raw.length) return false;   // 文件最後面：沒有東西可刪，瀏覽器只會把畫面捲到游標
  if (to > raw.length){ if (at < raw.length) part(at, raw.length); else joinNext(); return true; }
  const fence = fenceLines(raw);
  return !!fence && [fence.first, fence.last].some((line) => from <= line && to > line);
}
/** 程式碼、公式、文件設定的圍欄要自成一行：開頭圍欄後面的換行、結尾圍欄前面的換行在第幾個字。還沒寫結尾圍欄時 last 是全文長度；不是這種段落就是 null。 */
function fenceLines(raw: string): { first: number; last: number } | null {
  if (!raw.includes('\n')) return null;
  const first = raw.indexOf('\n'), last = raw.lastIndexOf('\n'), type = blockType(raw);
  if (type === 'meta') return { first, last };
  if (!FENCED.test(raw) || !['code', 'math'].includes(type)) return null;
  const open = markdownFenceOpen(raw.slice(0, first)), end = raw.slice(last + 1);
  return { first, last: (open ? markdownFenceClose(end, open) : isMathBlockCloseLine(end)) ? last : raw.length };
}
/** 編輯整段程式碼、公式時，選取碰到圍欄旁邊的換行、又不是整塊都選：只留裡面的內容，圍欄才不會壞掉。有改動選取就回傳 true。 */
export function keepFences(): boolean {
  const el = activeIndex >= 0 ? editor.children[activeIndex] : null, sel = getSelection();
  if (!el || !sel?.rangeCount || sel.isCollapsed || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return false;
  const { startContainer, startOffset, endContainer, endOffset } = sel.getRangeAt(0), raw = getRawText(el), fence = fenceLines(raw);
  const from = offsetInBlock(el, startContainer, startOffset), to = offsetInBlock(el, endContainer, endOffset);
  if (!fence || (from === 0 && to === raw.length)) return false;
  const start = from <= fence.first && to > fence.first ? fence.first + 1 : from, end = to > fence.last && start <= fence.last ? fence.last : to;
  if (start === from && end === to) return false;
  setCaretRange(el, start, Math.max(start, end));
  return true;
}
export function handleTab(shift){
  if (applyListIndent(shift)) return;
  if (activeIndex < 0) return;
  if (!shift){ pushUndoSoft(); insertTextAtCaret('  '); }
}

export function handleEnter(shift){if(cp162C2HandleEnter(null,shift))return true;return handleEnterBase(shift);}

export function handleBackspace(){const e={key:'Backspace',preventDefault(){}};if(cp162C2HandleBoundary(e,null))return true;return handleBackspaceBase();}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

editor.addEventListener('keydown', e => {
  /* 換檔後直接打字，而文件開頭是表格：先進到第一格。等瀏覽器要放字時才換成可編輯的表格，游標會掉，第二個字就不見了 */
  const caret = getSelection();
  if (caret?.anchorNode === editor && !composing && !e.metaKey && !e.ctrlKey && (e.key.length === 1 || e.keyCode === 229) && blockType(blocks[Math.min(caret.anchorOffset, blocks.length - 1)] ?? '') === 'table' && !hiddenInitialCaret()) openAtCaret(caret);
  if (composing || e.keyCode === 229) return;
  const meta = e.metaKey || e.ctrlKey;
  if (meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && selectDocument()){ e.preventDefault(); return; }
  // 剛換文件、還沒點任何地方時，游標在整份的開頭，不在任何一段裡；先進到第一段，下面才知道要改哪裡
  const deletes = ['Backspace','Delete'].includes(e.key) || (e.ctrlKey && !e.metaKey && ['h','d','k'].includes(e.key));   // ⌃H、⌃D、⌃K 是 Mac 的刪除鍵
  if ((deletes || (!meta && ['Enter','Tab'].includes(e.key))) && getSelection()?.anchorNode === editor){
    if (hiddenInitialCaret()){ e.preventDefault(); return; }
    openAtCaret(getSelection());
  }

  /* CP53:補全面板開啟時優先接管導航鍵(Markdown:handleKeyEvents 先於一切) */
  if (acVisible() && acHandleKeydown(e)) return;

  /* 選取的字還是排好的樣子（沒有在編輯）：先從原稿改掉 */
  if ((e.key === 'Backspace' || e.key === 'Delete' || (e.key.length === 1 && !meta)) && selectionInTable()){ e.preventDefault(); return; }
  if ((e.key === 'Backspace' || e.key === 'Delete') && replaceSelection('', { raw:true })){ e.preventDefault(); return; }
  if (e.key === 'Enter' && !meta && !e.altKey && replaceSelection('', { raw:true })){ e.preventDefault(); sameUndoStep(() => handleEnter(e.shiftKey)); return; }   // 刪掉選取的字和分段是同一步

  /* --- 行內公式/樣式/純文字編輯中:Enter/Tab 提交、Esc 取消,其餘交給原生輸入 --- */
  if (mathEditEl){
    if (e.key === 'Enter' || e.key === 'Tab'){
      e.preventDefault();
      const info = mathEditInfo;
      /* CP153：Tab／Shift+Tab 與 ⌘]／⌘[ 共用同一筆 model-first 清單縮排交易。
         內容含 inline token 時也只移動清單層級，不把 marker 或 token 展開成 raw。 */
      if (info && info.isPlain && info.structType && e.key === 'Tab' && applyListIndent(e.shiftKey)) return;
      if (info && info.isPlain && info.structType && e.key === 'Enter'){
        if (handleStructuredEditEnter(info, e.shiftKey)) return;
      }
      if (info && (info.isPlain || info.isIl) && e.key === 'Enter'){   // 一般段中 Enter → 既有原始碼分割
        const pos = info.start + caretOffsetIn(mathEditEl);
        commitMathEdit();
        activate(info.i, pos);
        handleEnter(e.shiftKey);
        return;
      }
      /* 清單與引言裡，Enter 就是下一個項目；游標在粗體、連結裡面也一樣，兩半的標記各自成對。公式還是完成編輯 */
      if (e.key === 'Enter' && info && !info.isMath && structuredBlockParts(blocks[info.i])){
        const pos = info.start + caretOffsetIn(mathEditEl);
        commitMathEdit(); activate(info.i, pos); handleEnter(e.shiftKey);
        return;
      }
      commitMathEdit();
      if (info) caretAfterMath(info.blockEl, info.mi, info.attr);
      return;
    }
    if (e.key === 'Escape'){ e.preventDefault(); commitMathEdit(true); return; }
    /* T8 v1.1(CP102):il 就地編輯的邊界刪除守衛 — il 前緣 Backspace / 後緣 Delete
       的原生行為會吃到 il 外的渲染 DOM(外側 DOM≠raw → CP36 資料毀損同族)。
       改為:提交本 il(含未提交輸入;未變更則零重排)→ 游標移至 il 外側緊鄰處 →
       自然 selectionchange 交由既有路由開啟相鄰編輯面;下一按鍵即為預期的刪除
       (與「mathEdit 開啟中點他處需點第二下」同一類既有取捨,記入工作清單)。 */
    if (mathEditInfo && mathEditInfo.isIl && (e.key === 'Backspace' || e.key === 'Delete')){
      const s = getSelection();
      if (s.rangeCount && s.isCollapsed){
        const off = caretOffsetIn(mathEditEl);
        const len = mathEditEl.textContent.length;
        if ((e.key === 'Backspace' && off <= 0) || (e.key === 'Delete' && off >= len)){
          e.preventDefault();
          const info = mathEditInfo;
          commitMathEdit();
          const bEl = editor.children[info.i];
          const sp = bEl ? bEl.querySelector(`[data-si="${info.mi}"]`) : null;
          const w = sp ? (sp.closest('[data-il]') || sp) : null;
          if (w){
            /* 落點必須放在相鄰「文字節點」內:元素索引位置會被 startPlainEdit 的
               comparePoint 判為 0(邊界)而整塊 activate(探針實測);文字節點位置
               則走正常 plain-edit 路由。相鄰若非文字(token 緊貼)→ 退元素邊界。 */
            const r = document.createRange();
            if (e.key === 'Backspace'){
              let tp = w.previousSibling;
              while (tp && tp.nodeType !== 3) tp = tp.previousSibling;
              if (tp) r.setStart(tp, ((tp as HTMLElement) as any).data.length); else r.setStartBefore(w);
            } else {
              let tn2 = w.nextSibling;
              while (tn2 && tn2.nodeType !== 3) tn2 = tn2.nextSibling;
              if (tn2) r.setStart(tn2, 0); else r.setStartAfter(w);
            }
            r.collapse(true);
            const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(r);
          }
          return;
        }
      }
    }
    if (mathEditInfo && mathEditInfo.isPlain && (e.key === 'Backspace' || e.key === 'Delete')){
      const info=mathEditInfo;
      if(deleteBeside(e.key==='Delete')){e.preventDefault();return;}
      if(info.structType&&structuredBoundaryDelete(e,info))return;
      const s=getSelection();                                // 非結構 plain host 沿用既有 token 邊界守衛
      if(s.rangeCount){
        if(!s.isCollapsed)return;
        const off=caretOffsetIn(mathEditEl),len=mathEditEl.textContent.length;
        /* 框裡只剩一個字：瀏覽器會當成要離開這個框而不刪，自己刪掉 */
        if([...mathEditEl.textContent].length===1&&(e.key==='Backspace'?off===len:off===0)){
          e.preventDefault();emptyEditBox();return;
        }
        if((e.key==='Backspace'&&off<=0)||(e.key==='Delete'&&off>=len)){
          e.preventDefault();commitMathEdit();activate(info.i,info.start+off);return;
        }
      }
    }
    return;
  }
  /* --- 表格編輯中:儲存格導航與跳出 --- */
  if (tableEdit){
    if (e.key === 'Escape'){
      e.preventDefault();
      if (tblLayoutOpen()) hideTblLayout();
      else if (tblMenuOpen()) hideTblMenu();
      else exitTableEdit();                                    // CP49/CP119:面板→選單→表格
      return;
    }
    if (meta && e.key === 'Enter'){ e.preventDefault(); tableOp('rowBelow'); return; }                  // CP49:Ekdeta keydownHandler
    if (meta && e.shiftKey && e.key === 'Backspace'){ e.preventDefault(); tableOp('rowDel'); return; }  // CP49:指南 §30 刪除表格列
    if (e.altKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key)){                                          // CP49:⌥方向鍵搬移列/欄
      e.preventDefault();
      tableOp({ ArrowUp: 'rowUp', ArrowDown: 'rowDown', ArrowLeft: 'colPrev', ArrowRight: 'colNext' }[e.key]);
      return;
    }
    if (e.key === 'Tab'){ e.preventDefault(); tabMoveCell(e.shiftKey); return; }
    if (e.key === 'Enter'){ e.preventDefault(); moveCellRow(1, true); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey){
      e.preventDefault(); moveCellRow(e.key === 'ArrowDown' ? 1 : -1, false); return;
    }
    if (meta || e.altKey) return;                 // 快捷鍵交給 document 層
    return;                                       // 其餘按鍵於儲存格內原生編輯
  }

  /* 全域快捷鍵(⌘組合、F8/F9…)改由 document 層的 handleShortcut 統一處理 */
  if (meta || (e.altKey && e.key !== 'Enter')) return;

  /* --- 跨區塊選取的刪除/取代 --- */
  const multi = multiBlockSelection();
  if (multi){
    if (e.key === 'Backspace' || e.key === 'Delete'){
      e.preventDefault(); pushUndo(); deleteMulti(multi); return;
    }
    if (e.key.length === 1){
      e.preventDefault(); if (replaceSelection(e.key)) return; pushUndo(); deleteMulti(multi);
      insertTextAtCaret(e.key); return;
    }
    if (e.key === 'Enter'){ e.preventDefault(); pushUndo(); deleteMulti(multi); }
  }

  if (activeIndex < 0 && ['Enter','Backspace','Tab'].includes(e.key)){
    const el = blockElOf(getSelection().anchorNode);
    if (el) activate(blockIndexOf(el), null);
  }

  if (e.key === 'Enter'){ e.preventDefault(); handleEnter(e.shiftKey); return; }
  if (e.key === 'Backspace'){ if (handleBackspace()) e.preventDefault(); return; }
  if (e.key === 'Delete' && activeIndex >= 0 && getSelection().isCollapsed){
    if (cp162C2HandleBoundary(e,null)) return;
    const el = editor.children[activeIndex];
    if (activeIndex + 1 >= blocks.length || !el.contains(getSelection().anchorNode) || caretOffsetIn(el) !== getRawText(el).length) return;
    e.preventDefault(); joinNext(); return;
  }
  if (e.key === 'Tab'){ e.preventDefault(); handleTab(e.shiftKey); return; }
  if (e.key === 'Escape'){
    if (document.body.classList.contains('findopen')) return;   // 交給尋找列關閉
    if (activeIndex >= 0){
      const t = blockType(blocks[activeIndex] = getRawText(editor.children[activeIndex]));
      if (t === 'code' || t === 'table' || t === 'math'){       // Esc 跳出多行區塊
        e.preventDefault();
        const i = activeIndex;
        deactivate(true);
        if (i === blocks.length - 1) insertBlockAfter(i, '');
        activate(i + 1, 0);
      }
    }
    return;
  }
  if (tryAutoPair(e)){ e.preventDefault(); return; }
});
}
