import { caretOffsetIn, setCaret, setCaretRange } from '../core/caret.ts';
import { toast } from '../core/i18n.ts';
import { eventSig } from '../core/keymap.ts';
import { $, $$, activeIndex, blocks, editor, imeKey, settings } from '../core/state.ts';
import { getRawText, serialize } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import { activate, commitMathEdit, deactivate, onEdited } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { mountDoc } from '../editor/mount.ts';
import { noIndentBodyToRaw, noIndentParts } from '../markdown/indent.ts';
import { persist } from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { reveal } from '../editor/offscreen.ts';

/* ---------- §8b 尋找 / 取代(⌘F,規格 §14.1–14.2) ---------- */
export const findState = { q:'', cs:false, ww:false, rx:false, hits:[], last:{ i:-1, start:-1 }, timer:null };
export const findOpen = () => document.body.classList.contains('findopen');
export const escReg = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- CP73:尋找選項記憶 ----------
   cs/ww/rx 三鈕狀態收進 settings.findOpts 持久化(開關本身不入 undo)。
   fbOptsNorm:任意存檔值 → {cs,ww,rx} 三布林。嚴格 ===true(字串 'false'、數字 1 等髒值一律 false),
   只回三鍵 — 外部備份/資料夾 JSON 的髒 findOpts 在此淨化。純函式,供測試抽取。 */
export function fbOptsNorm(raw){
  const o = (raw && typeof raw === 'object') ? raw : {};
  return { cs: o.cs === true, ww: o.ww === true, rx: o.rx === true };
}
/* 依 settings.findOpts 回填 findState 與三鈕 on 態(init / loadFromFolder / importBackup 三掛點共用)。
   兩個載入路徑都在 switchFile 之前呼叫 → switchFile 尾端既有 findOpen()→doSearch()(CP67)自然以新選項重算。 */
export function fbOptsApply(){
  const fo = fbOptsNorm(settings.findOpts);
  settings.findOpts = fo;
  findState.cs = fo.cs; findState.ww = fo.ww; findState.rx = fo.rx;
  $('#fb-case').classList.toggle('on', fo.cs);
  $('#fb-word').classList.toggle('on', fo.ww);
  $('#fb-rx').classList.toggle('on', fo.rx);
}

export function openFind(withReplace){
  if (settings.srcmode){ toast('原始碼模式請使用瀏覽器內建搜尋'); return; }
  const sel = getSelection();
  if (sel && !sel.isCollapsed){
    const t = sel.toString();
    if (t && !t.includes('\n') && t.length < 120) $('#fb-input').value = t;
  }
  document.body.classList.add('findopen');
  document.body.classList.toggle('findrep', !!withReplace);
  if (activeIndex >= 0)
    findState.last = { i: activeIndex, start: caretOffsetIn(editor.children[activeIndex]) - 1 };
  $('#fb-input').focus();
  $('#fb-input').select();
  doSearch();
}
export function closeFind(){
  document.body.classList.remove('findopen', 'findrep');
  clearFound();
  fhApply();
  editor.focus();
}
/* 找到的那一段閃一下。記得加過標示的段落，就不必在全文裡找。 */
let foundBlocks: Element[] = [];
export function clearFound(){
  for (const el of foundBlocks) el.classList.remove('find-focus');
  foundBlocks = [];
}
export function flashFound(el){
  el.classList.add('find-focus');
  foundBlocks.push(el);
  setTimeout(() => el.classList.remove('find-focus'), 900);
}
export function doSearch(){ findHits(); updateFindCount(-1); fhApply(); }
/** 只重新找一次，不畫高亮。 */
function findHits(){
  const q = $('#fb-input').value;
  findState.q = q;
  findState.hits = [];
  const re = q ? fhBuildRe(q, findState.cs, findState.ww, findState.rx) : null;
  $('#fb-input').classList.toggle('rx-err', !!(q && findState.rx && !re));
  if (re){
    const list = blocks.slice();
    if (activeIndex >= 0 && editor.children[activeIndex])
      list[activeIndex] = getRawText(editor.children[activeIndex]);
    list.forEach((b, i) => {
      // 取消縮排的標記只會在開頭，或緊接在引言符號之後；其他段落不必拆
      const mark = b.charCodeAt(0), np = mark === 60 || mark === 62 ? noIndentParts(b) : null, body = np ? np.body : b;
      let m;
      while ((m = re.exec(body))){
        const end = m.index + m[0].length;
        findState.hits.push({ i, start: np ? noIndentBodyToRaw(np, m.index) : m.index, end: np ? noIndentBodyToRaw(np, end) : end });
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    });
  }
}
export function updateFindCount(cur){
  $('#fb-count').textContent = (cur >= 0 ? (cur + 1) : '–') + '/' + findState.hits.length;
}
export function gotoHit(dir){
  findHits();                                   // 內容可能已變:先重算；高亮等游標移動完再畫一次就好
  const hits = findState.hits;
  if (!hits.length){ updateFindCount(-1); fhApply(); if (findState.q) toast('找不到「' + findState.q + '」'); return; }
  const { i:li, start:ls } = findState.last;
  let idx;
  if (dir >= 0){
    idx = hits.findIndex(h => h.i > li || (h.i === li && h.start > ls));
    if (idx < 0) idx = 0;
  } else {
    idx = -1;
    for (let k = hits.length - 1; k >= 0; k--){
      const h = hits[k];
      if (h.i < li || (h.i === li && h.start < ls)){ idx = k; break; }
    }
    if (idx < 0) idx = hits.length - 1;
  }
  const h = hits[idx];
  findState.last = { i: h.i, start: h.start };
  clearFound();
  deactivate(true);
  activate(h.i, h.start);
  const el = editor.children[h.i];
  if (el){
    setCaretRange(el, h.start, h.end);
    reveal(el, { block:'center', behavior:'smooth' });
    flashFound(el);
  }
  updateFindCount(idx);
  fhApply();
  if (window.CSS && CSS.highlights && typeof Highlight === 'function'){
    const selNow = getSelection();
    if (selNow.rangeCount) CSS.highlights.set('ty-find-cur', new Highlight(selNow.getRangeAt(0).cloneRange()));
  }
}
export function replaceOne(){
  const rep = $('#fb-rep').value;
  const h = findState.hits.find(x => x.i === findState.last.i && x.start === findState.last.start);
  if (!h || activeIndex !== h.i){ gotoHit(1); return; }
  const el = editor.children[h.i];
  const src = getRawText(el);
  const target = src.slice(h.start, h.end);
  let same;
  if (findState.rx){
    const r = fhBuildRe(findState.q, findState.cs, findState.ww, true);
    same = !!(r && new RegExp('^(?:' + r.source + ')$', r.flags.replace('g','')).test(target));
  } else same = findState.cs ? target === findState.q : target.toLowerCase() === findState.q.toLowerCase();
  if (!same){ gotoHit(1); return; }
  pushUndo();
  const next = src.slice(0, h.start) + rep + src.slice(h.end);
  blocks[h.i] = next;
  el.textContent = next;
  el.className = activeClassFor(next);
  setCaret(el, h.start + rep.length);
  findState.last = { i: h.i, start: h.start + rep.length - 1 };
  onEdited();
  gotoHit(1);
}
export function replaceAll(){
  const q = $('#fb-input').value;
  if (!q) return;
  commitMathEdit();
  exitTableEdit();
  const rep = $('#fb-rep').value;
  deactivate(true);
  const md = serialize();
  const re = fhBuildRe(q, findState.cs, findState.ww, findState.rx);
  if (!re){ toast('無效的正規表達式'); return; }
  const count = (md.match(re) || []).length;
  if (!count){ toast('找不到「' + q + '」'); return; }
  pushUndo();
  mountDoc(md.replace(re, () => rep));
  onEdited();
  doSearch();
  toast('已取代 ' + count + ' 處');
}

/* ---------- §8c 尋找全文高亮（CP67）----------
   CSS Custom Highlight API：純檢視層裝飾，零 DOM 變更 — 不碰 blocks/serialize/
   游標契約，亦無把 <mark> 注入渲染樹毒害 getRawText 的風險；不支援的瀏覽器
   優雅退化（逐筆導航照舊）。純函式 fhMatches/fhSliceMap 供測試抽取（t28）。 */
/* CP70:統一 re 建構 — 跳脫字面複製自 escReg(抽取自足);ww=整字比對智慧邊界:
   query 首/尾字元屬 [A-Za-z0-9_] 才於該側加 \b(CJK 無詞界概念,CJK 邊字該側
   不加界=文件化行為 — 純 \b 對 CJK query 恆零命中,不可採)。 */
export function fhBuildRe(q, cs, ww, rx){
  const s = String(q == null ? '' : q);
  if (!s) return null;
  let pat = rx ? s : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (ww){
    if (rx) pat = '\\b(?:' + pat + ')\\b';
    else {
      if (/^[A-Za-z0-9_]/.test(s)) pat = '\\b' + pat;
      if (/[A-Za-z0-9_]$/.test(s)) pat = pat + '\\b';
    }
  }
  try { return new RegExp(pat, cs ? 'g' : 'gi'); } catch(_){ return null; }
}
export function fhMatches(text, q, cs, ww, rx){
  const re = fhBuildRe(q, cs, ww, rx);
  return re ? fhScan(String(text == null ? '' : text), re) : [];
}
function fhScan(s, re){
  const out = [];
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(s))){
    out.push({ start: m.index, end: m.index + m[0].length });
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}
export function fhSliceMap(lens, start, end){
  const out = [];
  if (!Array.isArray(lens) || !(end > start)) return out;
  let base = 0;
  for (let i = 0; i < lens.length; i++){
    const L = lens[i] || 0;
    const a = Math.max(start, base), b = Math.min(end, base + L);
    if (b > a) out.push([i, a - base, b - base]);
    base += L;
    if (base >= end) break;
  }
  return out;
}
/** 段落裡看得到的文字節點，略過整棵公式。 */
function fhTexts(el, out){
  for (let n = el.firstChild; n; n = n.nextSibling){
    if (n.nodeType === 3){ if (n.data) out.push(n); }
    else if (n.nodeType === 1 && !n.classList.contains('katex')) fhTexts(n, out);
  }
  return out;
}
const FH_CAP = 1500;   // 全文最多標示這麼多處
/* 每一段的高亮範圍。範圍是活的，那一段的畫面沒動就一直有效；尋找列開著時由瀏覽器通知哪些段落動過，
   只有那些重算。關鍵字或選項不同（key）就全部作廢，關閉尋找列就不再監看。 */
let fhRanges = new WeakMap<Element, Range[]>(), fhKey = '', fhWatch: MutationObserver | null = null;
function fhChanged(records){
  for (const { target, addedNodes } of records){
    if (target === editor){ for (const el of addedNodes) fhRanges.delete(el); continue; }
    let el = target;
    while (el && el.parentNode !== editor) el = el.parentNode;
    if (el) fhRanges.delete(el);
  }
}
function fhBlockRanges(block, re): Range[] {
  /* 公式裡的文字不算，所以有公式的段落要逐段收集；其餘先看整段文字有沒有命中，沒有就跳過。 */
  re.lastIndex = 0;
  if (!re.test(block.textContent) && !block.querySelector('.katex')) return [];
  const segs = fhTexts(block, []);
  if (!segs.length) return [];
  const lens = segs.map(n => n.data.length), out = [];
  for (const sp of fhScan(segs.map(n => n.data).join(''), re)){
    const parts = fhSliceMap(lens, sp.start, sp.end);
    if (!parts.length) continue;
    const r = document.createRange();
    const last = parts[parts.length - 1];
    r.setStart(segs[parts[0][0]], parts[0][1]);
    r.setEnd(segs[last[0]], last[2]);
    out.push(r);
    if (out.length >= FH_CAP) break;
  }
  return out;
}
export function fhApply(){
  if (!(window.CSS && CSS.highlights && typeof Highlight === 'function')) return;
  CSS.highlights.delete('ty-find-all');
  CSS.highlights.delete('ty-find-cur');
  const re = findOpen() && findState.q ? fhBuildRe(findState.q, findState.cs, findState.ww, findState.rx) : null;
  if (!re){
    fhWatch?.disconnect(); fhWatch = null; fhRanges = new WeakMap();
    return;
  }
  const key = JSON.stringify([findState.q, findState.cs, findState.ww, findState.rx]);
  if (fhWatch) fhChanged(fhWatch.takeRecords());
  else {
    fhWatch = new MutationObserver(fhChanged);
    fhWatch.observe(editor, { childList:true, subtree:true, characterData:true });
    fhKey = '';
  }
  if (fhKey !== key){ fhKey = key; fhRanges = new WeakMap(); }
  const ranges: Range[] = [];
  for (let block = editor.firstElementChild; block && ranges.length < FH_CAP; block = block.nextElementSibling){
    let found = fhRanges.get(block);
    if (!found) fhRanges.set(block, found = fhBlockRanges(block, re));
    for (const r of found) if (ranges.length < FH_CAP) ranges.push(r);
  }
  if (ranges.length) CSS.highlights.set('ty-find-all', new Highlight(...ranges));
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
/* 尋找列事件 */
$('#fb-input').addEventListener('input', () => {
  clearTimeout(findState.timer);
  findState.timer = setTimeout(() => { doSearch(); }, 140);
});
$('#fb-next').addEventListener('click', () => gotoHit(1));
$('#fb-prev').addEventListener('click', () => gotoHit(-1));
$('#fb-close').addEventListener('click', closeFind);
$('#fb-case').addEventListener('click', function(){
  findState.cs = !findState.cs;
  this.classList.toggle('on', findState.cs);
  settings.findOpts.cs = findState.cs; persist();   /* CP73:選項記憶(不入 undo) */
  doSearch();
});
$('#fb-word').addEventListener('click', function(){
  findState.ww = !findState.ww;
  this.classList.toggle('on', findState.ww);
  settings.findOpts.ww = findState.ww; persist();   /* CP73:選項記憶(不入 undo) */
  doSearch();
});
$('#fb-rx').addEventListener('click', function(){
  findState.rx = !findState.rx;
  this.classList.toggle('on', findState.rx);
  settings.findOpts.rx = findState.rx; persist();   /* CP73:選項記憶(不入 undo) */
  doSearch();
});
$('#fb-rep-toggle').addEventListener('click', () =>
  document.body.classList.toggle('findrep'));
$('#fb-rep-one').addEventListener('click', replaceOne);
$('#fb-rep-all').addEventListener('click', replaceAll);
$('#findbar').addEventListener('keydown', e => {
  if (imeKey(e)) return;   // CP42:組字中 Enter=確認候選字、Esc=取消候選字,不得跳搜尋結果或關閉尋找列
  if (e.key === 'Escape'){ e.preventDefault(); closeFind(); return; }
  if (e.key === 'Enter'){
    e.preventDefault();
    if (e.target.id === 'fb-rep') replaceOne();
    else gotoHit(e.shiftKey ? -1 : 1);
    return;
  }
  const sig = eventSig(e);
  if (sig === 'M-KeyG'){ e.preventDefault(); gotoHit(1); }
  if (sig === 'MS-KeyG'){ e.preventDefault(); gotoHit(-1); }
  if (sig === 'MA-KeyF'){ e.preventDefault(); document.body.classList.toggle('findrep'); }
});
}
