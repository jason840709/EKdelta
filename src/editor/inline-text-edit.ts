import { setCaret } from '../core/caret.ts';
import {
  editContextStamp,
  mathEditEl,
  mathEditInfo,
  setMathEditEl,
  setMathEditInfo,
} from '../core/edit-state.ts';
import { blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { markUndoPlace, needsUndoStep, pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { plainSegVisMap } from './rendered-mapping.ts';
import { mdMetaEnabledHere } from '../markdown/inline-syntax.ts';
import { structuredListHeadingInfo } from '../markdown/list-structure.ts';
import { mathRangesOf, styleRangesOf } from '../markdown/math-render.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { structuredBlockParts, structuredEditRoot } from '../markdown/structured-lines.ts';
import { inlineBodyBounds } from '../markdown/format/delimiters.ts';

/* ---------- T8 v1.1(CP102):md-il 就地編輯宿主 ----------
   flag on 時游標進入 [data-il]:不再以 startMathEdit 換入 raw 編輯 span,而是讓
   「渲染 DOM 本身」成為編輯面 — md-il.textContent === token 原始碼全文(t62 不變量),
   contenteditable 原生輸入直接發生在 raw 等價文字上;顯形(.md-expand)由既有
   selectionchange 調度負責。共用 mathEditEl/mathEditInfo/commitMathEdit 生命週期
   (isIl 旗標),點他處/⌘Z/Enter/Esc 等既有提交點零改接。
   Undo 快照延遲到第一次實際變更前才拍(ilArmUndo):游標純瀏覽進出 token 不汙染
   undo 堆疊(il 進出頻率比 startMathEdit 進場高一個量級,進場即拍不可行)。 */
export function startIlEdit(il, blockEl, i){
  if (!mdMetaEnabledHere()) return false;
  if (mathEditEl === il) return true;                       // 已在同一 il 內
  const raw = blocks[i] ?? '';
  if (blockType(raw) === 'table') return false;
  const own = il.querySelector(':scope > [data-si]');
  if (!own) return false;
  const idx = +own.dataset.si;
  const r = styleRangesOf(raw)[idx];
  if (!r) return false;
  if (il.textContent !== raw.slice(r.start, r.end)) return false;  // 不變量守衛:失守 → 回舊路(換宿主)
  Editing.exitTableEdit();
  Editing.deactivate(true);
  setMathEditInfo({ i, mi: idx, attr: 'si', isMath: false, isIl: true, ilPushed: false,
                   start: r.start, end: r.end, raw, blockEl, ctx:editContextStamp(i) });
  setMathEditEl(il);                                          // 宿主=il 容器本身,DOM/游標零搬動
  return true;
}
export function ilArmUndo(){
  if (mathEditEl && needsUndoStep()){ pushUndo(); if (mathEditInfo) mathEditInfo.ilPushed = true; return; }
  if (mathEditEl && mathEditInfo && mathEditInfo.isIl && !mathEditInfo.ilPushed){
    mathEditInfo.ilPushed = true;
    pushUndo();                                             // CP100b 語意:於變更落地前拍照
  }
}
/* ---------- CP30:純文字逐段編輯 ----------
   點擊含行內 token(粗/斜/刪/標記/行內碼/連結/圖片/公式)區塊裡「無格式的
   純文字」時,只把游標所在、相鄰 token 之間的那段純文字換成可編輯 span,
   兩側 token 維持渲染,整句排版不跳動(補完 CP5/CP7 只處理 token 的缺口)。
   共用 mathEditEl / mathEditInfo / commitMathEdit 既有機制(isPlain 旗標)。
   回傳 false = 條件不符,呼叫端沿用舊的整塊展開行為。 */
/* CP174.2: resolve a caret that Chromium places on the parent boundary of
   a rendered colour span. A click on the first/last glyph frequently yields
   (P, childIndex) instead of a text node inside the span; checking ancestors
   alone therefore misses the wrapper and startPlainEdit leaks </span>. */
export function colorWrapperAtPoint(root, node, off){
  if (!root || !node) return null;
  const isColor = p => p && p.nodeType === 1 && p.tagName === 'SPAN' &&
    (/\bcolor\s*:/i.test(p.getAttribute('style') || '') || p.dataset && p.dataset.colorWrapper === '1');
  let p = node.nodeType === 1 ? node : node.parentElement;
  while (p && p !== root && p !== editor){ if (isColor(p)) return p; p = p.parentElement; }
  if (node.nodeType !== 1) return null;
  const kids = node.childNodes || [], k = Number.isFinite(off) ? Math.max(0, Math.min(kids.length, off)) : 0;
  const edge = (candidate, fromStart) => {
    let q = candidate;
    while (q && q.nodeType === 1){
      if (isColor(q)) return q;
      const cs = q.childNodes || [];
      if (!cs.length) return null;
      q = cs[fromStart ? 0 : cs.length - 1];
    }
    return null;
  };
  return edge(kids[k], true) || edge(kids[k - 1], false) || null;
}
export function startPlainEdit(el, i, caretNode, caretOffset, rawOff, skipUndo = false, rawCaretAuthoritative = false){
  const raw = blocks[i] ?? '';
  /* CP174.2: colour spans are canonical HTML wrappers, not plain-text segment
     boundaries. A temporary raw-text host inside one leaks its closing tag.
     Fail closed; the caller keeps the rendered DOM and canonical source. */
  if (colorWrapperAtPoint(el, caretNode, caretOffset)) return false;
  /* CP174.1：彩色 HTML span 可能包住公式；局部純文字宿主若跨到
     wrapper 結尾，會把 </span> 寫成可見字串。由 onSelectionChange
     保持此 wrapper 的渲染態，避免破壞 HTML 邊界。 */
  let colorNode = caretNode && (caretNode.nodeType === 1 ? caretNode : caretNode.parentElement);
  let colorWrapper = null;
  while (colorNode && colorNode !== el && colorNode !== editor){
    if (colorNode.tagName === 'SPAN' && /\bcolor\s*:/i.test(colorNode.getAttribute('style') || '')){ colorWrapper = colorNode; break; }
    colorNode = colorNode.parentElement;
  }
  if (colorWrapper) return false;
  if (raw.includes('\n')) return false;                     // 多行(code/math/table)不適用
  const bt = blockType(raw);
  if (bt === 'math' || bt === 'empty' || bt === 'hr') return false;
  /* 1) 頂層 token 區間:style + math 聯集,吞併巢狀/重疊,保留最外層身分 */
  const rs = [];
  styleRangesOf(raw).forEach((r, idx) => rs.push({ start: r.start, end: r.end, attr: 'si', idx }));
  mathRangesOf(raw).forEach((r, idx) => rs.push({ start: r.start, end: r.end, attr: 'mi', idx }));
  /* CP152：把 quote 納入與清單相同的結構化編輯；即使內容沒有 token，
     也只置換 marker／引用框內的文字根節點，不再把整塊切回原始碼。 */
  const struct = structuredBlockParts(raw);
  const listHeading = struct ? structuredListHeadingInfo(raw, struct) : null;
  const plainStruct = !rs.length && !!struct;
  if (!rs.length && !plainStruct) return false;               // 一般純段落仍沿用整塊編輯
  const structRoot = struct ? structuredEditRoot(el, struct.type) : null;
  if (struct && !structRoot) return false;
  const plainList = plainStruct && (struct.type === 'ul' || struct.type === 'ol' || struct.type === 'task');
  /* 點擊 marker、引用框邊線或區塊留白時，把落點夾到內容根節點；不能以 null
     交給 comparePoint，否則含 token 的結構化區塊仍可能退回整塊原始碼。 */
  if (structRoot && caretNode && !structRoot.contains(caretNode)){
    const towardEnd = rawOff != null && rawOff > struct.contentStart + Math.floor(struct.content.length / 2);
    caretNode = structRoot;
    caretOffset = towardEnd ? structRoot.childNodes.length : 0;
  }
  rs.sort((a, b) => a.start - b.start || b.end - a.end);
  const top = [];
  for (const r of rs){
    const last = top[top.length - 1];
    if (last && r.start < last.end){ if (r.end > last.end) last.end = r.end; continue; }
    top.push({ start: r.start, end: r.end, attr: r.attr, idx: r.idx });
  }
  /* 2) 解析各頂層 token 的 DOM(向上取最外層 data-si/data-mi 元素) */
  for (const t of top){
    let tn = el.querySelector('[data-' + t.attr + '="' + t.idx + '"]');
    if (!tn) return false;
    let p = tn.parentElement;
    while (p && p !== el){
      /* T8 v1.1(CP102):flag on 時 token 外包 [data-il] 殼(含定界字元),邊界錨定
         必須以整個 il 為單位;flag off 時 DOM 無 data-il,條件恆假,行為不變。 */
      if (p.dataset && (p.dataset.si !== undefined || p.dataset.mi !== undefined || p.dataset.il !== undefined)) tn = p;
      p = p.parentElement;
    }
    if (!el.contains(tn)) return false;
    t.el = tn;
  }
  /* 3) 游標與各 token 的相對位置(DOM 精確判定,不靠 rawOff 對映) */
  let prev = null, next = null;
  try {
    for (const t of top){
      /* 游標剛好貼在標記的前面或後面（例如按 Enter 離開標記之後），不算在標記裡 */
      if (caretNode === t.el.parentNode){
        const at = Array.prototype.indexOf.call(caretNode.childNodes, t.el);
        if (caretOffset === at){ next = t; break; }
        if (caretOffset === at + 1){ prev = t; continue; }
      }
      /* CP37:token 可見文字的 0/尾端是「邊界」而非 token 內部。
         尤其清單以粗體開頭時,0 邊界必須留下零寬 plain-edit,才能 Backspace 取消清單。 */
      if (t.el.contains(caretNode)){
        const inside = document.createRange();
        inside.selectNodeContents(t.el);
        inside.setEnd(caretNode, caretOffset);
        const v = inside.toString().length, total = t.el.textContent.length;
        if (v <= 0){ next = t; break; }
        if (v >= total){ prev = t; continue; }
        return false;                                       // 真正在 token 內 → 交給 token 編輯
      }
      const tr = document.createRange();
      tr.selectNode(t.el);
      const cmp = tr.comparePoint(caretNode, caretOffset);
      if (cmp > 0) prev = t;
      else if (cmp < 0){ next = t; break; }
      else return false;
    }
  } catch(_){ return false; }
  /* 4) raw 邊界:無前導 token 時剝除區塊前綴(#/>/清單記號),不納入編輯段 */
  let runStart;
  if (prev) runStart = prev.end;
  else if (listHeading) runStart = listHeading.rawContentStart; // CP161：heading marker 留在 canonical raw，不進文字宿主
  else if(struct)runStart=struct.contentStart;
  else {
    const pm=raw.match(/^[ \t]*#{1,6}(?:[ \t]+|(?=[^#\s]))/);
    runStart=pm?pm[0].length:0;
  }
  /* 「取消首行縮排」的隱藏標記也屬於前綴。放進編輯框的話，寫回時會多出一份，選取的位置也差了一個標記的長度 */
  if (!prev){ const body = inlineBodyBounds(raw); if (body && Number.isFinite(body.s)) runStart = Math.max(runStart, body.s); }
  const runEnd = next ? next.start : raw.length;
  if (runStart > runEnd) return false;
  /* 5) 進入編輯(流程仿 startMathEdit) */
  Editing.exitTableEdit();
  Editing.deactivate(true);
  if (!skipUndo) pushUndo();
  /* 6) DOM Range:prev 之後 ~ next 之前;缺端錨定另一端的父容器邊界 */
  const rg = document.createRange();
  try {
    if (prev) rg.setStartAfter(prev.el);
    else if (next) rg.setStart(next.el.parentNode, 0);
    else rg.setStart(structRoot, 0);                          // CP152:無 token 結構內容根節點
    if (next) rg.setEndBefore(next.el);
    else if (prev) rg.setEnd(prev.el.parentNode, prev.el.parentNode.childNodes.length);
    else rg.setEnd(structRoot, structRoot.childNodes.length);
  } catch(_){ return false; }
  const seg = raw.slice(runStart, runEnd);
  /* CP31:游標位移改用 DOM 相對量測(段起點 → 點擊處的可見字元數),
     段前含未建模 token(如 twthesis-citelink 引註)時不再漂移;失敗才退回 rawOff 映射 */
  let segCaret = null;
  if (caretNode){
    try {
      const cr = document.createRange();
      if (prev) cr.setStartAfter(prev.el);
      else if (next) cr.setStart(next.el.parentNode, 0);
      else cr.setStart(structRoot, 0);                        // CP152:結構內容內的可見位移
      cr.setEnd(caretNode, caretOffset);
      const visOff = cr.toString().length;
      /* CP34:段內含隱形構造(HTML 標籤/實體/跳脫/TW_THESIS 引用)時可見 ≠ raw,
         以與渲染器同規則的映射換算;映射總可見長與 DOM 實測(rg 全段)不符
         代表遇到未建模構造 → 保守沿用可見位移(CP31 行為) */
      const map = plainSegVisMap(seg, el);
      segCaret = (map.total === rg.toString().length) ? map.toRaw(visOff) : visOff;
    } catch(_){ segCaret = null; }
  }
  setMathEditInfo({
    i,
    mi:   prev ? prev.idx  : (next ? next.idx  : 0),
    attr: prev ? prev.attr : (next ? next.attr : 'si'),
    isMath: false, isPlain: true, wholeList: plainList,
    wholeStruct: plainStruct, structType: struct ? struct.type : null,
    start: runStart, end: runEnd, raw, blockEl: el, ctx:editContextStamp(i)
  });
  const edit = document.createElement('span');
  edit.className = 'math-edit tok-edit plain-edit';
  edit.contentEditable = 'true';
  edit.spellcheck = false;
  if (!seg && struct){
    edit.dataset.structEdit = '1';
    edit.textContent = '​';
  } else edit.textContent = seg;
  setSuppressSel(suppressSel + 1);
  try { rg.deleteContents(); rg.insertNode(edit); }
  catch(_){
    el.innerHTML = renderBlockHTML(raw);                    // 置換失敗:還原渲染,放棄本次
    setMathEditInfo(null);
    requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
    return false;
  }
  setMathEditEl(edit);
  if (!seg && struct) setCaret(edit, 1);                      // 零寬字元之後：task checkbox 也能穩定接收輸入
  else {
    /* A resolved source point must survive re-rendering a cross-record code
       fragment as ordinary HTML. Several raw points can share one DOM edge. */
    const target=rawCaretAuthoritative&&Number.isFinite(rawOff)?rawOff-runStart:segCaret??((rawOff??seg.length)-runStart);
    const at=Math.min(seg.length,Math.max(0,target));
    setCaret(edit,at);
    if(!skipUndo)markUndoPlace({ i, off: runStart + at });
  }
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  return true;
}
