import { TT, toast } from '../core/i18n.ts';
import { $$, activeId, editor, files, imeKey } from '../core/state.ts';
import { switchFile } from '../documents/files.ts';
import { acFuzzyScore } from '../editor/autocomplete.ts';
import { switchTab } from './sidebar.ts';

/* ===== CP63:快速開檔(⌘P)— 檔名模糊切換 ===== */
/* 設計:沿 CP56 acFuzzyScore 評分(前綴 0 → 內含 100+位 → 子序列 200+間隙;blk2 頂層函式,runtime 跨塊呼叫安全),
   qoRank 為快開專用薄變體 — 不套 acRank「唯一候選=完整輸入→回空」的補全禮讓(快開打完整檔名正是要 Enter 切換)。
   面板走 CP59 單例四件套:body 層 fixed、點外(document 捕獲 mousedown)/Esc/resetEditModes 全關;
   input keydown 沿 pe-text 式 stopPropagation+imeKey(CP42)。選檔走 switchFile(同 id 內建 no-op)。 */
export const qoState = { hits: [], sel: 0 };
export function qoRank(names, q){
  const tok = String(q == null ? '' : q);
  const arr = names || [];
  if (!tok.length){
    const all = [];
    for (let i = 0; i < arr.length; i++) all.push({ i: i, name: arr[i] });
    return all;
  }
  const scored = [];
  for (let i = 0; i < arr.length; i++){
    const sc = acFuzzyScore(arr[i], tok);
    if (sc === null) continue;
    scored.push({ i: i, name: arr[i], sc: sc });
  }
  scored.sort(function(a, b){
    if (a.sc !== b.sc) return a.sc - b.sc;
    const an = String(a.name).toLowerCase(), bn = String(b.name).toLowerCase();
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
  return scored.map(function(x){ return { i: x.i, name: x.name }; });
}
export function qoEl(){ return document.getElementById('qo-panel'); }
export function qoClose(){
  const p = qoEl();
  if (p) p.style.display = 'none';
}
export function qoOpen(){
  let p = qoEl();
  if (!p){
    p = document.createElement('div');
    p.id = 'qo-panel';
    p.innerHTML = '<input id="qo-input" type="text" spellcheck="false" placeholder="' +
      TT('輸入檔名，Enter 切換','Type a file name, Enter to switch') + '" /><div id="qo-list"></div>';
    document.body.appendChild(p);
    const inp = document.getElementById('qo-input');
    inp.addEventListener('input', () => { qoState.sel = 0; qoRefresh(); });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();                              // 沿 pe-text 式:不觸發全域快捷鍵
      if (imeKey(e)) return;                            // CP42:組字中按鍵屬輸入法
      if (e.key === 'Escape'){ e.preventDefault(); qoClose(); editor.focus(); return; }
      if (e.key === 'Enter'){ e.preventDefault(); qoPick(); return; }
      if (e.key === 'ArrowDown'){ e.preventDefault(); qoNav(1); return; }
      if (e.key === 'ArrowUp'){ e.preventDefault(); qoNav(-1); return; }
    });
    document.addEventListener('mousedown', e => {       // 點外即關(捕獲,同 CP59)
      const el = qoEl();
      if (el && el.style.display !== 'none' && !el.contains((e.target as any))) qoClose();
    }, true);
  }
  p.style.display = 'block';
  const inp = document.getElementById('qo-input');
  (inp as HTMLInputElement).value = '';
  qoState.sel = 0;
  qoRefresh();
  inp.focus();
}
export function qoRefresh(){
  const inp = document.getElementById('qo-input');
  const ranked = qoRank(files.map(f => f.name), inp ? (inp as HTMLInputElement).value : '');
  qoState.hits = ranked.map(r => ({ fid: files[r.i].id, name: r.name }));
  if (qoState.sel >= qoState.hits.length) qoState.sel = Math.max(0, qoState.hits.length - 1);
  const list = document.getElementById('qo-list');
  if (!list) return;
  if (!qoState.hits.length){
    list.innerHTML = '<div class="qo-empty">' + TT('沒有符合的檔案','No matching files') + '</div>';
    return;
  }
  if (list.firstElementChild && !list.firstElementChild.classList.contains('qo-row')) list.innerHTML = '';
  /* 第 k 列永遠代表第 k 筆結果，所以列可以重複使用，只改文字和標示。 */
  let row = list.firstElementChild as HTMLElement;
  qoState.hits.forEach((h, k) => {
    if (!row){
      row = document.createElement('div');
      row.addEventListener('mousedown', e => e.preventDefault());   // 保 input 焦點
      row.addEventListener('click', () => { qoState.sel = k; qoPick(); });
      list.appendChild(row);
    }
    const look = 'qo-row' + (k === qoState.sel ? ' on' : '') + (h.fid === activeId ? ' cur' : '');
    if (row.className !== look) row.className = look;
    if (row.textContent !== h.name) row.textContent = h.name;
    row = row.nextElementSibling as HTMLElement;
  });
  while (row){ const next = row.nextElementSibling as HTMLElement; row.remove(); row = next; }
}
export function qoNav(d){
  if (!qoState.hits.length) return;
  qoState.sel = (qoState.sel + d + qoState.hits.length) % qoState.hits.length;
  qoRefresh();
  const on = document.querySelector('#qo-list .qo-row.on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
}
export function qoPick(){
  const h = qoState.hits[qoState.sel];
  if (!h) return;
  qoClose();
  if (!files.some(f => f.id === h.fid)){ toast(TT('檔案已不存在','File no longer exists')); return; }
  switchFile(h.fid);
  editor.focus();
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
$$('.sb-tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
}
