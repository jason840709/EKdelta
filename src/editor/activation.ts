import { caretOffsetIn, setCaret, showLastLine } from '../core/caret.ts';
import { cp162DEdit, mathEditEl, mathEditInfo, setCp162DEdit, tableEdit } from '../core/edit-state.ts';
import { activeFile } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  activeIndex,
  blocks,
  composing,
  editor,
  inPaperMode,
  setActiveIndex,
  setSuppressSel,
  settings,
  suppressSel,
} from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { acHide } from './autocomplete.ts';
import { Editing } from '../core/services/editing.ts';
import { startMathEdit } from './inline-math-edit.ts';
import { colorWrapperAtPoint, startIlEdit, startPlainEdit } from './inline-text-edit.ts';
import { refreshBlockMathPreview } from './math-preview.ts';
import { mountDoc } from './mount.ts';
import { paragraphBindingCall, paragraphBindingMessage } from './paragraph-binding.ts';
import { tblLayoutEl, tblLayoutOpen } from './popups.ts';
import {
  blockElOf,
  blockIndexOf,
  caretFromPoint,
  offsetInBlock,
  paperPointToRaw,
  renderedPointToRaw,
  visibleToRaw,
} from './rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { RE, markdownSetextLevel } from '../markdown/code-highlight.ts';
import { noIndentParts } from '../markdown/indent.ts';
import { mdMetaEnabledHere } from '../markdown/inline-syntax.ts';
import { styleRangesOf } from '../markdown/math-render.ts';
import { withReferencePass } from '../markdown/reference-pass.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { persist } from '../storage/workspace.ts';
import { reveal, wakeForCaret } from './offscreen.ts';

/* ---------- §5 區塊啟用(顯示原始碼)/ 停用(渲染) ---------- */
export function rawClassFor(src){
  const t = blockType(src);
  if (t === 'h'){
    const m=String(src).match(RE.h),lv=m?m[1].length:markdownSetextLevel(src);
    return lv?' raw-h'+lv:'';
  }
  if (t === 'code' || t === 'table' || t === 'math' || t === 'meta' || t === 'html') return ' raw-mono';
  return '';
}
export function activeClassFor(src){
  return 'block active' + rawClassFor(src) + (noIndentParts(src).on ? ' no-indent' : '');
}
export function activateBase(i, rawOff){
  if (i < 0 || i >= blocks.length) return;
  /* CP102 體質加固:程式化 activate(測試/內部指令)可能在異步 selectionchange 開出的
     宿主尚未落地時被呼叫 → 先提交跨塊殘留宿主,防 stale mathEditInfo 重導後續指令
     (cmdNoIndent 等)。同塊宿主不動:既有 Enter/快捷路徑自行管理其生命週期。 */
  if (mathEditEl && mathEditInfo && mathEditInfo.i !== i) Editing.commitMathEdit();
  if (typeof inPaperMode === 'function' && inPaperMode() && !settings.srcmode){
    if (typeof Editing.openPaperEdit === 'function') Editing.openPaperEdit(i, rawOff);   // CP10:改道浮動編輯框
    return;
  }
  const el = editor.children[i];
  if (!el) return;
  wakeForCaret(i);
  setSuppressSel(suppressSel + 1);
  el.className = activeClassFor(blocks[i]);
  el.textContent = blocks[i]; showLastLine(el);
  setActiveIndex(i);
  setCaret(el, rawOff ?? blocks[i].length);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel-1)));
  if (settings.typewriter) reveal(el, { block:'center' });
  Workbench.updateBlockInfo();
  refreshBlockMathPreview();                   // 數學區塊 → 浮動即時預覽
  schedulePaginate();
}
export function deactivateBase(commit = true){
  if (typeof acHide === 'function') acHide();        // CP53:離開編輯態即收補全面板
  if (activeIndex < 0) return;
  const el = editor.children[activeIndex];
  if (el){
    /* CP36 防呆:僅「原始碼態」(class 含 active)才回讀 DOM;若 activeIndex
       因異常指著渲染態區塊,getRawText 只會取回可見文字 → 定界符被剝除。 */
    // HTML 與參照欄位在 input 時已更新原文。外框還有工具列和預覽，不能當文字讀回。
    if (cp162DEdit?.el === el) setCp162DEdit(null);
    else if (commit && el.classList.contains('active')) blocks[activeIndex] = getRawText(el);
    el.className = 'block';
    el.innerHTML = renderBlockHTML(blocks[activeIndex]);
  }
  setActiveIndex(-1);
  refreshBlockMathPreview();                   // 離開數學區塊 → 收起預覽
  schedulePaginate();
}
export function rerenderBase(i){
  const el = editor.children[i];
  if (el && i !== activeIndex) el.innerHTML = renderBlockHTML(blocks[i]);
}
export function insertBlockAfterBase(i, src){
  blocks.splice(i+1, 0, src);
  const el = document.createElement('div');
  el.className = 'block';
  el.innerHTML = renderBlockHTML(src);
  const before = editor.children[i];
  before ? before.after(el) : editor.appendChild(el);
}
/* 一次插入很多段（貼上長文）。結果必須和逐段插入相同：逐段插入時，前面的段落還看不到後面才貼進來的
   參照定義與標題，所以內容含有定義或目錄時照舊逐段做。 */
export function insertBlocksAfterBase(i, list){
  if (list.some(src => src.includes(']:') || /toc/i.test(src))){ list.forEach((src, k) => insertBlockAfterBase(i + k, src)); return; }
  const rest = blocks.splice(i + 1), added = document.createDocumentFragment();
  for (const src of list) blocks.push(src);
  for (const src of rest) blocks.push(src);
  withReferencePass(() => {
    for (const src of list){
      const el = document.createElement('div');
      el.className = 'block';
      el.innerHTML = renderBlockHTML(src);
      added.appendChild(el);
    }
  });
  const before = editor.children[i];
  before ? before.after(added) : editor.appendChild(added);
}
export function removeBlockAtBase(i){
  blocks.splice(i, 1);
  editor.children[i]?.remove();
  if (activeIndex === i) setActiveIndex(-1);
  else if (activeIndex > i) setActiveIndex(activeIndex - 1);
}

/** 一次刪掉從第 i 段起的 count 段。結果和逐段刪除相同；幾千段逐段刪，每刪一段都要重新數位置。 */
export function removeBlocksBase(i: number, count: number): void {
  const first = editor.children[i], last = editor.children[i + count - 1];
  if (count <= 0 || !first || !last) return;
  blocks.splice(i, count);
  const range = document.createRange();
  range.setStartBefore(first); range.setEndAfter(last); range.deleteContents();
  if (activeIndex >= i) setActiveIndex(activeIndex < i + count ? -1 : activeIndex - count);
}

/* ---------- 游標移動 → 切換啟用區塊 ----------
   CP31:滑鼠手勢(mousedown~mouseup)期間不切換模式。舊制在 mousedown 當下
   就置換 DOM(activate / startMathEdit / startPlainEdit),瀏覽器 mouseup 收尾時
   點擊錨點已被毀 → 游標被甩回段首或落空(點第一下跳開頭、要點第二下的病根)。
   改為:手勢中選取變化只記 dirty,mouseup 後(原生選取已定案)再統一處理;
   拖曳選取(結束時非 collapsed)自然放行,不再被中途置換打斷。 */
export let mouseGesture = false, gestureSelDirty = false, gestureXY = null;

/* The original selectionchange listener keeps this function object even after
   CP162 wraps the live binding. Resolve a projected point before legacy code
   can replace the root block's DOM. Native drags and interactive controls keep
   their existing paths. */
export function beginProjectedSelection(node,off){
  if(composing||settings.srcmode||(typeof inPaperMode==='function'&&inPaperMode()))return false;
  const sel=getSelection();if(!sel||!sel.rangeCount||!sel.isCollapsed||!node)return false;
  const h=node.nodeType===1?node:node.parentElement;
  if(!h||!h.closest||!editor.contains(h))return false;
  if(h.closest('a,input,button,img,video,audio,.md-math,.md-link'))return false;
  const ast=Editing.containerAst,edit=Editing.containerEdit;
  const bound=paragraphBindingCall('pointToSource',node,off);
  if(bound.handled){
    if(bound.stale||!bound.point){paragraphBindingMessage();return true;}
    if(!edit||!edit.begin)return true;
    edit.begin(bound.point.i,bound.point.off);return true;
  }
  if(!h.closest('.cp162-container-root'))return false;
  if(!ast||!ast.pointToRaw||!edit||!edit.begin)return false;
  const p=ast.pointToRaw(node,off);if(!p)return false;
  return !!edit.begin(p.i,p.off);
}
export function onSelectionChangeBase(){
  if (composing || suppressSel > 0 || settings.srcmode) return;
  if (typeof inPaperMode === 'function' && inPaperMode()) return;   // 論文模式:版面不因游標而動(CP10)
  if (mouseGesture){ gestureSelDirty = true; return; }              // CP31:待 mouseup 後處理
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return;
  routeCollapsedCaret(sel);
}
/* 使用者用滑鼠或方向鍵移動游標之後，瀏覽器要排到下一個工作才通知 selectionchange。頁面忙的時候，下一個按鍵會搶在前面，
   那時程式還以為在編輯原來的地方：打的字落進畫面後消失、Backspace 刪到段落最後一個字。
   所以每次按鍵、組字、輸入之前先補上還沒到的通知，結果就和慢慢來一樣。
   只算使用者自己移動的；重畫造成的游標變動瀏覽器本來就不通知，照原本的行為。
   caretFrom＝移動前的位置；通知處理過就清掉，過了一格畫面還沒處理就當場補上。 */
interface CaretMove { node: Node | null; offset: number; byKey: boolean }
let caretFrom: CaretMove | null = null, pressedAt: CaretMove | null = null;
const caretNow = (byKey: boolean): CaretMove => { const sel = getSelection(); return { node: sel.anchorNode, offset: sel.anchorOffset, byKey }; };
const movesCaret = (e: Event) => /^(Arrow|Home|End|Page)/.test((e as KeyboardEvent).key ?? '');
function expectCaretMove(from: CaretMove){
  caretFrom = from;
  requestAnimationFrame(() => setTimeout(() => {
    if (caretFrom !== from) return;
    caretFrom = null;
    /* 剛打開一個編輯框，緊接著又點了別的地方：第二次的通知被略過（suppressSel），游標就停在排好的字裡，接著打的字會消失。現在補上 */
    if (!mouseGesture) routeMovedCaret(from);
  }, 0));
}
function routeMovedCaret(from: CaretMove){
  const sel = getSelection(), node = sel.anchorNode;
  if (!node || !sel.isCollapsed || (node === from.node && sel.anchorOffset === from.offset)) return;
  const at = node.nodeType === 1 ? node as Element : node.parentElement;
  if (mathEditEl ? mathEditEl.contains(node) : at?.closest('.block.active,.block.table-editing')) return; // 還在編輯中的地方，不必換
  const held = suppressSel; setSuppressSel(0); Editing.onSelectionChange(); setSuppressSel(suppressSel + held);   // 是使用者自己移走的，不必等
}
function routePendingCaret(e: Event){
  const from = caretFrom;
  if (!from || mouseGesture || (from.byKey && movesCaret(e))) return; // 按住方向鍵：停下來做別的事才換，不必每經過一段就開啟一次
  caretFrom = null;
  routeMovedCaret(from);
}
export function routeCollapsedCaret(sel){
  let n = sel.anchorNode, nOff = sel.anchorOffset;
  if(beginProjectedSelection(n,nOff))return;
  if (mathEditEl){                                  // 公式/格式/純文字編輯中:游標仍在框內就不動
    if (mathEditEl === n || mathEditEl.contains(n)) return;
    /* CP32:點擊落在「編輯框同一區塊」時,commit 重渲染會毀掉點擊錨點且重排版面
       (座標找回會偏移、快速點擊時座標甚至來不及記)。改為 commit 前先以
       「可見字元位移」記錄落點 — 點在框前:自區塊頭起算(前段 raw 不變,重排後不動);
       點在框後:自區塊尾倒算(後段 raw 不變)— commit 後以同一位移精確還原,
       與版面寬窄、提交內容增減皆無關。 */
    let sameBlockKey = null;
    const editBlockEl = mathEditInfo && mathEditInfo.blockEl;
    if (n && editBlockEl && blockElOf(n) === editBlockEl){
      try {
        const total = offsetInBlock(editBlockEl, editBlockEl, editBlockEl.childNodes.length);
        const front = offsetInBlock(editBlockEl, n, nOff);
        const rel = mathEditEl.compareDocumentPosition(n);
        if (rel & Node.DOCUMENT_POSITION_PRECEDING)      sameBlockKey = { front };
        else if (rel & Node.DOCUMENT_POSITION_FOLLOWING) sameBlockKey = { back: total - front };
      } catch(_){ sameBlockKey = null; }
    }
    Editing.commitMathEdit();
    if (n && !n.isConnected){
      if (sameBlockKey && editBlockEl && editBlockEl.isConnected){
        const totalPost = offsetInBlock(editBlockEl, editBlockEl, editBlockEl.childNodes.length);
        const vis = sameBlockKey.front !== undefined
          ? Math.min(sameBlockKey.front, totalPost)
          : Math.max(0, totalPost - sameBlockKey.back);
        setCaret(editBlockEl, vis);
        const s2 = getSelection();
        if (!s2.rangeCount) return;
        n = s2.anchorNode; nOff = s2.anchorOffset;
      } else {
        /* 備援:跨情境或量測失敗 → 以 mouseup 座標找回落點(CP31 原機制) */
        if (!gestureXY) return;
        const p = caretFromPoint(gestureXY.x, gestureXY.y);
        if (!p || !editor.contains(p.node)) return;
        n = p.node; nOff = Math.min(p.offset, n.nodeType === 3 ? n.data.length : n.childNodes.length);
        setSuppressSel(suppressSel + 1);
        const r = document.createRange();
        try { r.setStart(n, nOff); } catch(_){ r.selectNodeContents(n); }
        r.collapse(true);
        sel.removeAllRanges(); sel.addRange(r);
        requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
      }
    }
  }
  const el = blockElOf(n);
  if (!el){ return; }
  const i = blockIndexOf(el);
  if (tableEdit){                                    // 表格編輯中:同一表格內移動放行
    if (i === tableEdit.i) return;
    Editing.exitTableEdit();
  }
  if (i === activeIndex) return;
  if (blockType(blocks[i] ?? '') === 'table'){       // 表格 → 逐格編輯模式,不再整塊原始碼
    // Esc and undo replace the table DOM. Chromium can then report a
    // collapsed range on the block itself; it is not a new cell click.
    // Reopening here would push an empty snapshot and discard redo.
    if (n === el) return;
    Editing.deactivate(true);
    Editing.enterTableEdit(i);
    Workbench.scheduleUI();
    return;
  }
  let vOff = caretOffsetIn(el);                // 先記下渲染狀態下的位移
  /* T8 v1.1(CP102):flag on 時 .md-meta 常駐 DOM 但視覺隱藏;Range.toString 會計入
     其字元,而 visibleToRaw 期望「螢幕可見」位移 → 扣除游標前的隱藏定界符長度。
     T8 v2(CP114):連結網址段 .md-content 同屬隱藏字元,一併扣除(兩類皆單一文字節點,
     退化構造由 startIlEdit 不變量守衛回退舊路)。flag off 或論文類主題時 DOM 無此兩類,迴圈零次,行為不變。 */
  if (mdMetaEnabledHere()){
    try {
      const r0 = sel.getRangeAt(0);
      let hid = 0;
      el.querySelectorAll('.md-meta, .md-content').forEach(ms => {   /* T8 v2(CP114) */
        const t = ms.firstChild;
        if (!t || t.nodeType !== 3) return;
        if (r0.comparePoint(t, t.data.length) <= 0) hid += t.data.length;   // 整個 meta 位於游標前
        else if (r0.startContainer === t) hid += r0.startOffset;            // 游標位於 meta 內(展開態)
      });
      vOff = Math.max(0, vOff - hid);
    } catch(_){}
  }
  const curType = blockType(blocks[i] ?? '');
  const atListContentStart = (curType === 'ul' || curType === 'ol' || curType === 'task') && vOff === 0;
  /* T8 v1.1(CP102):il 就地編輯 — flag on 且游標落於 [data-il] 內 → 不切換編輯宿主,
     由 startIlEdit 以「渲染 DOM 即編輯面」接管(md-il textContent === token 原始碼,
     顯形/輸入/提交見該函式);CP37 清單內容前緣仍讓位給零寬 plain-edit。 */
  if (!atListContentStart && mdMetaEnabledHere()){
    const h0 = n.nodeType === 1 ? n : n.parentElement;
    let ilTarget = null;
    for (let p = h0; p && p !== el && p !== editor; p = p.parentElement)
      if (p.dataset && p.dataset.il !== undefined) ilTarget = p;            // 持續覆寫 → 最外層
    if (ilTarget && el.contains(ilTarget) && startIlEdit(ilTarget, el, i)) return;
  }
  /* 行內樣式(粗/斜/刪/標記/行內碼):游標落在該渲染元素上 → 只展開該一段,
     其餘維持渲染(連結與圖片另由 mousedown 攔截)。
     CP37:清單內容第一個字若本身是 token,游標在它的前緣時要保留一個零寬
     plain-edit 落點,讓第一次 Backspace 能取消清單,不可先被 token 編輯攔走。
     CP40(T2 邊界歸屬):token 可見文字的 0/尾端是「邊界」,歸屬外側 —— 與
     renderedPointToRaw / startPlainEdit 既有慣例、以及 Markdown 行為(游標貼著
     粗體邊緣不展開語法)一致。點在前後緣 → 放行給 startPlainEdit,由其
     零寬/相鄰間隙機制落點;只有真正點進 token 內部才開 token 編輯。 */
  if (!atListContentStart){
    /* CP174.4: colour spans are complete HTML wrappers. They must not enter
       startMathEdit (which exposes literal markup); route them to the same
       canonical raw editor used by a Markdown bookmark, preserving the local
       caret. Non-colour inline tokens keep the existing token editor. */
    if (colorWrapperAtPoint(el, n, nOff)){
      let colorRawOff = null;
      try {
        const mapped = typeof paperPointToRaw === 'function'
          ? paperPointToRaw(el, blocks[i] ?? '', n, nOff,
              gestureXY && gestureXY.x, gestureXY && gestureXY.y) : null;
        if (Number.isFinite(mapped)) colorRawOff = mapped;
        else if (mapped && Number.isFinite(mapped.off)) colorRawOff = mapped.off;
      } catch(_){ colorRawOff = null; }
      if (!Number.isFinite(colorRawOff)) {
        try {
          const mapped = typeof renderedPointToRaw === 'function'
            ? renderedPointToRaw(el, blocks[i] ?? '', n, nOff) : null;
          if (mapped && Number.isFinite(mapped.off)) colorRawOff = mapped.off;
          else if (mapped && mapped.tok && Number.isFinite(mapped.tok.start)) colorRawOff = mapped.tok.start;
        } catch(_){ colorRawOff = null; }
      }
      /* HTML tags are absent from rendered text, so visibleToRaw() is not a
         safe fallback here: it would count `<span ...>` bytes as glyphs and
         can place the caret at the paragraph tail. Snap to this token's raw
         start instead, matching Markdown's bookmark boundary semantics. */
      if (!Number.isFinite(colorRawOff)) {
        try {
          const h = n.nodeType === 1 ? n : n.parentElement;
          const c = h && h.closest ? h.closest('[data-si]') : null;
          const idx = c && c.dataset && c.dataset.si != null ? Number(c.dataset.si) : -1;
          const rr = idx >= 0 ? styleRangesOf(blocks[i] ?? '')[idx] : null;
          if (rr && Number.isFinite(rr.start)) colorRawOff = rr.start;
        } catch(_){ colorRawOff = null; }
      }
      if (!Number.isFinite(colorRawOff)) colorRawOff = 0;
      if (activeIndex >= 0 && activeIndex !== i) Editing.deactivate(true);
      Editing.activate(i, colorRawOff); return;
    }
    const host = n.nodeType === 1 ? n : n.parentElement;
    const tok = host && host.closest && host.closest('[data-si]');
    if (tok && tok.tagName !== 'A' && tok.tagName !== 'IMG' && el.contains(tok)){
      const rr = document.createRange();
      rr.selectNodeContents(tok);
      let innerOff = null;
      try { rr.setEnd(n, nOff); innerOff = rr.toString().length; } catch(_){}
      const tokTotal = tok.textContent.length;
      const atEdge = innerOff !== null && tokTotal > 0 && (innerOff <= 0 || innerOff >= tokTotal);
      if (!atEdge && startMathEdit(tok, innerOff)) return;
    }
  }
  let rawOff = visibleToRaw(blocks[i] ?? '', vOff);
  /* 用看得到的字數推算，遇到註腳、公式、HTML 標籤、語言標籤會差幾個字；能從畫面元件算出準確位置就用準確的 */
  const exact = curType === 'math' ? null : paperPointToRaw(el, blocks[i], n, nOff);   // 獨立公式沒有一對一的位置，照點的比例估
  if (Number.isFinite(exact)) rawOff = exact;
  else if (curType === 'code') rawOff = Math.max(0, blocks[i].indexOf('\n'));   // 點在語言標籤上：圍欄那一行的最後面
  /* CP174.4: a colour wrapper is a renderable HTML token, but clicking it
     must still enter the canonical raw editor at the local caret. Resolve
     the rendered point with the same raw↔DOM mapper used by source-based
     bookmark restoration; never create a temporary host inside the span. */
  if (colorWrapperAtPoint(el, n, nOff)){
    let colorRawOff = null;
    try {
      const mapped = typeof paperPointToRaw === 'function'
        ? paperPointToRaw(el, blocks[i] ?? '', n, nOff,
            gestureXY && Number.isFinite(gestureXY.x) ? gestureXY.x : undefined,
            gestureXY && Number.isFinite(gestureXY.y) ? gestureXY.y : undefined) : null;
      if (Number.isFinite(mapped)) colorRawOff = mapped;
      else if (mapped && Number.isFinite(mapped.off)) colorRawOff = mapped.off;
    } catch(_){ colorRawOff = null; }
    if (!Number.isFinite(colorRawOff)) {
      try {
        const mapped = typeof renderedPointToRaw === 'function'
          ? renderedPointToRaw(el, blocks[i] ?? '', n, nOff) : null;
        if (mapped && Number.isFinite(mapped.off)) colorRawOff = mapped.off;
        else if (mapped && mapped.tok && Number.isFinite(mapped.tok.start)) colorRawOff = mapped.tok.start;
      } catch(_){ colorRawOff = null; }
    }
    if (!Number.isFinite(colorRawOff)) colorRawOff = rawOff;
    if (activeIndex >= 0 && activeIndex !== i) Editing.deactivate(true);
    Editing.activate(i, colorRawOff); return;
  }
  if (startPlainEdit(el, i, n, nOff, rawOff)) return;   // CP30:純文字逐段編輯
  /* CP174.1：HTML 色彩 wrapper 是真正的父層標籤。它裡面若同時含公式，
     純文字局部宿主不能把 raw 的結尾標籤當成可見文字塞回 wrapper，否則
     點擊中文後會露出 literal </span>。保留渲染態與原生游標，不拆 wrapper；
     重新選取後仍可用工具列套用／清除色彩。 */
  let colorNode = n && (n.nodeType === 1 ? n : n.parentElement), colorHost = null;
  while (colorNode && colorNode !== el && colorNode !== editor){
    if (colorNode.tagName === 'SPAN' && /\bcolor\s*:/i.test(colorNode.getAttribute('style') || '')){ colorHost = colorNode; break; }
    colorNode = colorNode.parentElement;
  }
  if (colorHost && el.contains(colorHost)) { Workbench.scheduleUI(); return; }
  Editing.deactivate(true);
  Editing.activate(i, rawOff);
  Workbench.scheduleUI();
}
/* T8(CP101/114):md-meta 顯形調度 — 摺疊游標所在「最外層」[data-il] 加 .md-expand,其餘全收合;
   後代組合選取器令展開時其內全部定界字與網址(含巢狀內層)一併顯形。獨立 listener,不侵入
   onSelectionChange;flag off 或任一論文分頁主題(Paper/TW_THESIS/TW_THESIS2)清除殘留展開後零行為。 */
/* 只有這個函式會加 .md-expand。沒加過就不必在每次游標移動時走遍整份文件去找。 */
let mdMetaExpanded = false;
export function mdMetaExpandUpdate(){
  if (!mdMetaEnabledHere()){
    if (mdMetaExpanded) editor.querySelectorAll('.md-il.md-expand').forEach(x => x.classList.remove('md-expand'));
    mdMetaExpanded = false;
    return;
  }
  let target = null;
  const sel = getSelection();
  if (sel && sel.rangeCount && sel.isCollapsed){
    let n = sel.anchorNode;
    if (n && n.nodeType === 3) n = n.parentElement;
    if (n && editor.contains(n))
      for (let p = n; p && p !== editor; p = p.parentElement)
        if ((p as HTMLElement).dataset && (p as HTMLElement).dataset.il !== undefined) target = p;     /* 持續覆寫 → 最外層 */
  }
  if (mdMetaExpanded) editor.querySelectorAll('.md-il.md-expand').forEach(x => { if (x !== target) x.classList.remove('md-expand'); });
  if (target) target.classList.add('md-expand');
  mdMetaExpanded = !!target;
}

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let mdMeta;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

editor.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  mouseGesture = true; gestureSelDirty = false;
}, true);
document.addEventListener('mouseup', e => {
  if (!mouseGesture) return;
  mouseGesture = false;
  gestureXY = { x: e.clientX, y: e.clientY };   // CP32:一律記錄落點座標
  /* Atomic/interactive hits own their mousedown route. Native caret lookup can
     report an adjacent paragraph point for IMG, even though the old collapsed
     selection remains elsewhere. Do not turn that image click into raw input. */
  if(e.target&&(e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('a,input,button,img,video,audio,.md-math,.md-link')){
    gestureSelDirty=false;gestureXY=null;return;
  }
  if(!composing){
    const sel=getSelection();
    if(sel&&sel.rangeCount&&sel.isCollapsed){
      const point=caretFromPoint(e.clientX,e.clientY);
      if(point&&beginProjectedSelection(point.node,point.offset)){gestureSelDirty=false;gestureXY=null;return;}
    }
  }
  if (!gestureSelDirty){
    /* 快速點擊:selectionchange 常遲於 mouseup 才到(事件排程使然),
       座標先留著給緊接而來的那次事件當備援,下一輪清掉 */
    setTimeout(() => { gestureXY = null; }, 0);
    return;
  }
  gestureSelDirty = false;
  setTimeout(() => { Editing.onSelectionChange(); gestureXY = null; }, 0);
}, true);
window.addEventListener('blur', () => { mouseGesture = false; gestureSelDirty = false; });
/* 游標移動的通知（見 routePendingCaret） */
editor.addEventListener('mousedown', () => { caretFrom = null; pressedAt = caretNow(false); }, true);
window.addEventListener('mouseup', () => { if (gestureXY && pressedAt) expectCaretMove(pressedAt); pressedAt = null; });   // 點到圖片、連結時 gestureXY 是空的，不算移動游標
window.addEventListener('keydown', e => { if (!caretFrom && !e.defaultPrevented && movesCaret(e) && editor.contains(e.target as Node)) expectCaretMove(caretNow(true)); });
document.addEventListener('selectionchange', () => { if (!mouseGesture && !suppressSel) caretFrom = null; });
for (const type of ['keydown', 'compositionstart', 'beforeinput', 'paste'])
  window.addEventListener(type, e => { if (editor.contains(e.target as Node) && (type !== 'beforeinput' || (e as InputEvent).inputType === 'insertText')) routePendingCaret(e); }, true);
document.addEventListener('selectionchange', onSelectionChangeBase);
document.addEventListener('selectionchange', mdMetaExpandUpdate);
window.__T8_MDMETA__ = mdMeta = Object.freeze({
  enabled: () => settings.mdMetaPilot === true,
  activeHere: () => mdMetaEnabledHere(),
  setEnabled(v){
    settings.mdMetaPilot = v === true;
    persist();
    const f = typeof activeFile === 'function' ? activeFile() : null;
    if (f && typeof mountDoc === 'function') mountDoc(f.content);    /* 重掛以套用/退場 */
    mdMetaExpandUpdate();
    return settings.mdMetaPilot;
  }
});

editor.addEventListener('blur', () => {
  if (composing) return;
  setTimeout(() => {
    if (document.activeElement !== editor && !editor.contains(document.activeElement)){
      if (tblLayoutOpen() && tblLayoutEl && tblLayoutEl.contains(document.activeElement)) return; // CP119:select 可操作
      Editing.commitMathEdit();
      Editing.exitTableEdit();
      Editing.deactivate(true); Workbench.scheduleUI();
    }
  }, 0);
});
}
