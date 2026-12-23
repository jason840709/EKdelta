import { setCaret } from '../core/caret.ts';
import { mathEditEl, tableEdit } from '../core/edit-state.ts';
import {
  $,
  activeIndex,
  blocks,
  editor,
  inPaperMode,
  setSuppressSel,
  settings,
  suppressSel,
} from '../core/state.ts';
import { activeClassFor } from '../editor/activation.ts';
import { activate, deactivate, onEdited, removeBlockAt, rerender } from '../editor/block-lifecycle.ts';
import { assembleRawCopy } from '../editor/copy-source.ts';
import { pushUndo } from '../editor/history.ts';
import { blockElOf, blockIndexOf, offsetInBlock, renderedPointToRaw } from '../editor/rendered-mapping.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
editor.addEventListener('copy', e => {
  try {
    if (settings.srcmode) return;
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    if (mathEditEl || tableEdit) return;                       // 宿主顯示即 raw → 原生
    const pe = $('#pe-text');
    if (pe && document.activeElement === pe) return;
    const r0 = sel.getRangeAt(0);                              // range 已依文件序排好
    const elS = blockElOf(r0.startContainer), elE = blockElOf(r0.endContainer);
    if (!elS || !elE) return;
    const iS = blockIndexOf(elS), iE = blockIndexOf(elE);
    if (iS < 0 || iE < 0 || iS > iE) return;
    const endpoint = (el, i, node, off) => {
      if (el.classList.contains('active'))
        return { off: offsetInBlock(el, node, off) };          // 原始碼態:顯示即 raw
      const raw = blocks[i] ?? '';
      if (raw.includes('\n')) return null;                     // 多行端點 → 原生
      return renderedPointToRaw(el, raw, node, off);
    };
    const pS = endpoint(elS, iS, r0.startContainer, r0.startOffset);
    const pE = endpoint(elE, iE, r0.endContainer, r0.endOffset);
    if (!pS || !pE) return;
    const offS = pS.tok ? pS.tok.start : pS.off;
    const offE = pE.tok ? pE.tok.end   : pE.off;
    if (offS == null || offE == null) return;
    const text = assembleRawCopy(iS, offS, iE, offE);
    if (text == null || text === '') return;
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
  } catch(_){}
});

/* CP52:渲染態剪下(⌘X)= CP47 複製保真同路徑 + 刪除選取。守門同 copy 五退原生
   (原生在渲染態本為 no-op,退原生=不剪,安全預設)。端點已是 raw:
   跨塊沿 deleteMulti 內體直供 raw(不可呼叫 deleteMulti — 其會把端點再當可見位移
   重換算);單塊原地 slice;原始碼態(active)改字+setCaret,維持編輯不退出。 */
editor.addEventListener('cut', e => {
  try {
    if (settings.srcmode) return;
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    if (mathEditEl || tableEdit) return;
    const pe = $('#pe-text');
    if (pe && document.activeElement === pe) return;
    const r0 = sel.getRangeAt(0);
    const elS = blockElOf(r0.startContainer), elE = blockElOf(r0.endContainer);
    if (!elS || !elE) return;
    const iS = blockIndexOf(elS), iE = blockIndexOf(elE);
    if (iS < 0 || iE < 0 || iS > iE) return;
    const endpoint = (el, i, node, off) => {
      if (el.classList.contains('active'))
        return { off: offsetInBlock(el, node, off) };
      const raw = blocks[i] ?? '';
      if (raw.includes('\n')) return null;
      return renderedPointToRaw(el, raw, node, off);
    };
    const pS = endpoint(elS, iS, r0.startContainer, r0.startOffset);
    const pE = endpoint(elE, iE, r0.endContainer, r0.endOffset);
    if (!pS || !pE) return;
    const offS = pS.tok ? pS.tok.start : pS.off;
    const offE = pE.tok ? pE.tok.end   : pE.off;
    if (offS == null || offE == null) return;
    const text = assembleRawCopy(iS, offS, iE, offE);
    if (text == null || text === '') return;
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
    pushUndo();
    const paperCut = typeof inPaperMode === 'function' && inPaperMode() && !settings.srcmode;
    if (iS === iE){
      const i = iS;
      if (activeIndex === i){                          // 原始碼態:原地切,游標落切點
        blocks[i] = blocks[i].slice(0, offS) + blocks[i].slice(offE);
        const el = editor.children[i];
        el.textContent = blocks[i];
        el.className = activeClassFor(blocks[i]);
        setCaret(el, offS);
      } else {
        deactivate(true);                              // 他塊若在編輯,先正常收攤(序:先收再改)
        blocks[i] = blocks[i].slice(0, offS) + blocks[i].slice(offE);
        rerender(i);
        /* CP126:Paper/TW_THESIS 的版面鐵律是保持渲染態。舊路徑在剪下後呼叫 activate()，
           會改道 openPaperEdit()；移動圖表標題時因此又彈出框，並容易被誤認為內容復活。
           論文模式現在清除失效選取後停在渲染態；普通 Markdown 保留原本直接編輯。 */
        if (paperCut){
          setSuppressSel(suppressSel + 1);
          try { getSelection().removeAllRanges(); } catch(_){}
          requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
        } else activate(i, offS);
      }
    } else {
      deactivate(true);
      blocks[iS] = blocks[iS].slice(0, offS) + blocks[iE].slice(offE);
      for (let k = iE; k > iS; k--) removeBlockAt(k);
      rerender(iS);
      if (paperCut){
        setSuppressSel(suppressSel + 1);
        try { getSelection().removeAllRanges(); } catch(_){}
        requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
      } else activate(iS, offS);
    }
    onEdited();
  } catch(_){}
});
}
