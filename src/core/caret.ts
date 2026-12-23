import { setSuppressSel, suppressSel } from './state.ts';

/* ============================================================
   Checkpoint 2(續)— 游標系統與即時渲染切換
   §4 游標工具  §5 區塊啟用/停用  §6 鍵盤與輸入事件
   ============================================================ */

/* ---------- §4 游標工具 ---------- */
export function caretOffsetIn(el){                    // 游標在 el 內的文字位移
  const sel = getSelection();
  if (!sel.rangeCount) return 0;
  const r = sel.getRangeAt(0).cloneRange();
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString().length;
}
export function setCaret(el, off){                    // 把游標放到 el 內第 off 個字元
  setSuppressSel(suppressSel + 1);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node, remain = Math.max(0, off);
  while ((node = walker.nextNode())){
    if (remain <= node.data.length){
      const r = document.createRange();
      r.setStart(node, remain); r.collapse(true);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel-1)));
      return;
    }
    remain -= node.data.length;
  }
  const r = document.createRange();            // 空區塊或超出:放到最後
  r.selectNodeContents(el); r.collapse(false);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel-1)));
}
/* 在 el 內選取第 s 到第 e 個字元(尋找/取代用) */
export function setCaretRange(el, s, e){
  setSuppressSel(suppressSel + 1);
  const find = off => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node, remain = Math.max(0, off);
    while ((node = walker.nextNode())){
      if (remain <= node.data.length) return [node, remain];
      remain -= node.data.length;
    }
    return null;
  };
  const a = find(s), b = find(e);
  const r = document.createRange();
  if (a && b){ r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); }
  else { r.selectNodeContents(el); r.collapse(false); }
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel-1)));
}
