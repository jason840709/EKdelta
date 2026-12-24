import { applyListIndent } from '../commands/list-indent.ts';
import { caretOffsetIn, setCaret } from '../core/caret.ts';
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
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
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
import { RE } from '../markdown/code-highlight.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { moveCellRow, tabMoveCell } from '../tables/table-menu.ts';
import { tableOp } from '../tables/table-operations.ts';
import { reveal } from '../editor/offscreen.ts';
import { openAtCaret } from './input.ts';
import { deleteBeside, replaceSelection, selectionInTable } from './selection-edit.ts';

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
    el.textContent = next;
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
  pushUndo();
  const cur = getRawText(el);
  deactivate(false);
  const prevLen = blocks[i-1].length;
  blocks[i-1] += cur;
  removeBlockAt(i);
  rerender(i-1);
  activate(i-1, prevLen);
  onEdited(); return true;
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
  if (composing || e.keyCode === 229) return;
  const meta = e.metaKey || e.ctrlKey;
  if (meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && selectDocument()){ e.preventDefault(); return; }
  // 剛換文件、還沒點任何地方時，游標在整份的開頭，不在任何一段裡；先進到第一段，下面才知道要改哪裡
  if (!meta && ['Enter','Backspace','Delete','Tab'].includes(e.key) && getSelection()?.anchorNode === editor) openAtCaret(getSelection());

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
          e.preventDefault();mathEditEl.textContent='';s.collapse(mathEditEl,0);
          mathEditEl.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));return;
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
  /* 程式碼與公式的第一行、最後一行是圍欄。把它和內容接成一行，整塊就壞了，所以那兩個換行不能刪 */
  if ((e.key === 'Backspace' || e.key === 'Delete') && activeIndex >= 0 && getSelection().isCollapsed){
    const el = editor.children[activeIndex], raw = getRawText(el), type = blockType(raw), at = caretOffsetIn(el) - (e.key === 'Backspace' ? 1 : 0);
    if ((type === 'code' || type === 'math') && /^\s*(?:`{3}|~{3}|\$\$)/.test(raw) && raw[at] === '\n' && (at === raw.indexOf('\n') || at === raw.lastIndexOf('\n'))){ e.preventDefault(); return; }
  }
  if (e.key === 'Backspace'){ if (handleBackspace()) e.preventDefault(); return; }
  if (e.key === 'Delete' && activeIndex >= 0 && getSelection().isCollapsed){
    if (cp162C2HandleBoundary(e,null)) return;
    const i = activeIndex, el = editor.children[i];
    if (i+1 >= blocks.length || !el.contains(getSelection().anchorNode)) return;
    const raw = getRawText(el);
    if (caretOffsetIn(el) !== raw.length) return;
    // 原生向前刪除只合併畫面，下一段原文會殘留。與段首 Backspace 一樣從原文合併。
    e.preventDefault();
    // 程式碼、表格、公式、分隔線不能接在文字後面，否則圍欄和框線會壞掉；這時不動
    if (raw && blocks[i+1] && [raw, blocks[i+1]].some(text => text.includes('\n') || ['table','math','code','hr'].includes(blockType(text)))) return;
    pushUndo();
    blocks[i] = raw + blocks[i+1];
    removeBlockAt(i+1);
    activate(i,raw.length);
    onEdited();
    return;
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
