import { setCaretRange } from '../core/caret.ts';
import { TT, toast } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, activeId, blocks, editor, files, imeKey, settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { switchFile } from '../documents/files.ts';
import { activate, deactivate } from '../editor/block-lifecycle.ts';
import { clearFound, flashFound } from './find.ts';
import { reveal } from '../editor/offscreen.ts';

/* ===== CP61:全文件搜尋(跨檔案)— 側邊欄第三分頁 ===== */
/* 設計:搜尋核心純函式化(fsSearch/fsExcerpt,跳脫自含不外依 escReg → 測試抽取自足)供 t22;
   面板骨架單建(renderSidebar 對 search 分頁早退,不清 innerHTML → 輸入焦點/值不流失),
   結果容器 #fs-results 獨立重繪;編輯節流(uiTimer)與輸入消抖(250ms)收斂到 fsRun。
   跳轉沿 gotoHit 四步式:deactivate → activate → setCaretRange → find-focus 閃示;跨檔先 switchFile。 */
export const fsState = { q:'', cs:false, hits:[], timer:null };
export function fsSearch(fileArr, q, cs, cap){
  const out = [];
  if (!q) return out;
  const lim = cap == null ? 500 : cap;
  const re = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'g' : 'gi');
  for (let fi = 0; fi < (fileArr || []).length; fi++){
    const f = fileArr[fi];
    const text = String(f && f.content != null ? f.content : '');
    /* 多數文件沒有取消縮排的標記，也沒有 CR：直接在全文裡找，命中了才算是第幾行。
       關鍵字不含換行，所以每一行找到的結果和逐行找完全一樣。 */
    if (!/[\r\n]/.test(q) && !text.includes('\r') && !/noindent/i.test(text)){
      let i = 0, from = 0, next = text.indexOf('\n'), m;
      re.lastIndex = 0;
      while ((m = re.exec(text))){
        while (next >= 0 && next < m.index){ i++; from = next + 1; next = text.indexOf('\n', from); }
        const line = text.slice(from, next < 0 ? text.length : next), start = m.index - from, end = start + m[0].length;
        out.push({ fid: f.id, name: f.name, i, start, end, line, displayLine: line, displayStart: start, displayEnd: end });
        if (out.length >= lim) return out;
      }
      continue;
    }
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++){
      const L = lines[i];
      const qm = L.match(/^(>\s?)<!--\s*noindent\s*-->[ \t]*/i);
      const lm = qm ? null : L.match(/^<!--\s*noindent\s*-->[ \t]*/i);
      const markerStart = qm ? qm[1].length : (lm ? 0 : -1);
      const markerLength = qm ? qm[0].length - qm[1].length : (lm ? lm[0].length : 0);
      const shown = markerLength
        ? L.slice(0, markerStart) + L.slice(markerStart + markerLength)
        : L;
      const toRaw = n => markerLength && n >= markerStart ? n + markerLength : n;
      let m; re.lastIndex = 0;
      while ((m = re.exec(shown))){
        out.push({ fid: f.id, name: f.name, i: i,
          start: toRaw(m.index), end: toRaw(m.index + m[0].length), line: L,
          displayLine: shown, displayStart: m.index, displayEnd: m.index + m[0].length });
        if (out.length >= lim) return out;
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    }
  }
  return out;
}
export function fsExcerpt(line, start, end, preN, postN){
  const pn = preN == null ? 28 : preN, po = postN == null ? 44 : postN;
  const s = String(line == null ? '' : line);
  const a = Math.max(0, start - pn), b = Math.min(s.length, end + po);
  return { pre: (a > 0 ? '…' : '') + s.slice(a, start),
           hit: s.slice(start, end),
           post: s.slice(end, b) + (b < s.length ? '…' : '') };
}
export function fsSnapshot(){
  return files.map(f => f.id === activeId ? { id: f.id, name: f.name, content: serialize() } : f);
}
/* 每份文件上一次的結果。關鍵字、大小寫設定不同就整個作廢；文件內容或名稱不同，那一份重找。 */
let fsFound = { q:'', cs:false, files:new Map() };
/** 和 fsSearch(list, q, cs, 500) 相同，但沒改過的文件沿用上一次的結果。 */
function fsSearchAll(list, q, cs){
  if (fsFound.q !== q || fsFound.cs !== cs) fsFound = { q, cs, files:new Map() };
  const out = [], seen = new Map();
  for (const f of list){
    if (out.length >= 500) break;
    let known = fsFound.files.get(f.id);
    if (!known || known.content !== f.content || known.name !== f.name)
      known = { content:f.content, name:f.name, hits:fsSearch([f], q, cs, 500) };
    seen.set(f.id, known);
    for (const h of known.hits){ out.push(h); if (out.length >= 500) break; }
  }
  fsFound.files = seen;
  return out;
}
export function fsRun(){
  fsState.hits = fsState.q ? fsSearchAll(fsSnapshot(), fsState.q, fsState.cs) : [];
  fsRenderResults();
}
/** 目前畫在面板上的結果；打字時每次停筆都會重找，結果沒變就不必重畫。 */
let fsShown = { box:null, lang:'', q:'', hits:[] };
const fsSameHit = (a, b) => a === b || (a.fid === b.fid && a.name === b.name && a.i === b.i && a.start === b.start && a.end === b.end && a.line === b.line);
export function fsRenderResults(){
  const box = $('#fs-results');
  if (!box) return;
  const hits = fsState.hits, was = fsShown;
  if (hits.length && was.box === box && was.lang === settings.lang && was.q === fsState.q && was.hits.length === hits.length && was.hits.every((h, k) => fsSameHit(h, hits[k]))) return;
  fsShown = { box, lang:settings.lang, q:fsState.q, hits };
  if (!fsState.q){
    box.innerHTML = '<div class="sb-empty">' + TT('輸入關鍵字，搜尋所有檔案','Type to search across all files') + '</div>';
    return;
  }
  if (!hits.length){
    box.innerHTML = '<div class="sb-empty">' + TT('找不到「','No results for “') + escapeHtml(fsState.q) + TT('」','”') + '</div>';
    return;
  }
  const count = new Map(), html = [];
  for (const h of hits) count.set(h.fid, (count.get(h.fid) || 0) + 1);
  let lastFid = null;
  for (const h of hits){
    if (h.fid !== lastFid){
      lastFid = h.fid;
      html.push('<div class="fs-file"><span class="fs-fname">' + escapeHtml(h.name) + '</span><span class="fs-fcount">' + count.get(h.fid) + '</span></div>');
    }
    const ex = fsExcerpt(h.displayLine == null ? h.line : h.displayLine,
      h.displayStart == null ? h.start : h.displayStart,
      h.displayEnd == null ? h.end : h.displayEnd, 28, 44);
    html.push('<div class="fs-hit" title="' + TT('第 ','Line ') + (h.i + 1) + TT(' 行','') + '">' + escapeHtml(ex.pre) + '<mark>' + escapeHtml(ex.hit) + '</mark>' + escapeHtml(ex.post) + '</div>');
  }
  if (hits.length >= 500) html.push('<div class="sb-empty">' + TT('僅顯示前 500 筆','Showing first 500 hits') + '</div>');
  box.innerHTML = html.join('');
  let k = 0;
  for (const row of box.children) if (row.className === 'fs-hit'){ const h = hits[k++]; row.addEventListener('click', () => fsJump(h)); }
}
export function fsJump(h){
  if (settings.srcmode){ toast(TT('原始碼模式請先切回渲染模式','Switch back from source mode first')); return; }
  if (h.fid !== activeId){
    if (!files.some(f => f.id === h.fid)){ toast(TT('檔案已不存在','File no longer exists')); fsRun(); return; }
    switchFile(h.fid);
  }
  if (h.i >= blocks.length){ toast(TT('內容已變更，結果已重新整理','Content changed — results refreshed')); fsRun(); return; }
  const want = h.line.slice(h.start, h.end);
  const got = (blocks[h.i] || '').slice(h.start, h.end);
  const same = fsState.cs ? got === want : got.toLowerCase() === want.toLowerCase();
  if (!same){ toast(TT('內容已變更，結果已重新整理','Content changed — results refreshed')); fsRun(); return; }
  clearFound();
  deactivate(true);
  activate(h.i, h.start);
  const el = editor.children[h.i];
  if (el){
    setCaretRange(el, h.start, h.end);
    reveal(el, { block:'center', behavior:'smooth' });
    flashFound(el);
  }
}
export function renderSearchPane(body){
  let pane = body.querySelector('#fs-pane');
  if (!pane){
    body.innerHTML = '<div id="fs-pane">' +
      '<div id="fs-head">' +
        '<input id="fs-input" type="text" spellcheck="false" placeholder="' + TT('搜尋所有檔案','Search all files') + '" />' +
        '<button id="fs-cs" title="' + TT('大小寫須相符','Match case') + '">Aa</button>' +
      '</div>' +
      '<div id="fs-results"></div></div>';
    const inp = $('#fs-input');
    inp.value = fsState.q;
    $('#fs-cs').classList.toggle('on', fsState.cs);
    inp.addEventListener('input', () => {
      fsState.q = inp.value;
      clearTimeout(fsState.timer);
      fsState.timer = setTimeout(fsRun, 250);
    });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();                              // 沿 pe-text 式:面板內按鍵不觸發全域快捷鍵
      if (imeKey(e)) return;                            // CP42:組字中 Enter/Esc 屬輸入法
      if (e.key === 'Enter'){ e.preventDefault(); clearTimeout(fsState.timer); fsState.q = inp.value; fsRun(); }
      if (e.key === 'Escape'){ e.preventDefault(); inp.blur(); }
    });
    $('#fs-cs').addEventListener('click', () => {
      fsState.cs = !fsState.cs;
      $('#fs-cs').classList.toggle('on', fsState.cs);
      fsRun();
    });
  }
  if (fsState.q) fsRun(); else fsRenderResults();
}
