import { mathEditEl, peIndex, tableEdit } from '../core/edit-state.ts';
import { TT } from '../core/i18n.ts';
import {
  $,
  activeId,
  blocks,
  editor,
  imeKey,
  inPaperMode,
  scroller,
  settings,
  srcview,
} from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { newFile } from '../documents/files.ts';
import { acFuzzyScore } from '../editor/autocomplete.ts';
import { activate, commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { olFindHead, olScanHeads, olTwThesisNumbers } from '../markdown/headings.ts';
import { srcFindHeadingOffset, srcJumpToOffset } from '../source/source-view.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { reveal } from '../editor/offscreen.ts';

/* CP65:大綱面板過濾框 — 骨架單建(沿 CP61 renderSearchPane 模式):
   過濾框常駐,不隨編輯節流(uiTimer 250ms)重繪銷毀 → 輸入焦點/值不流失;
   清單容器 #ol-list 獨立重繪。過濾語意=olFilter 純函式:
   文件序保持(大綱是文件結構非排名,刻意不沿 qoRank 分數排序),
   acFuzzyScore 判囊括(前綴/內含/跳字子序列,大小寫不敏感;blk2 頂層,runtime 跨區塊呼叫同 CP63)。
   Enter=跳第一筆命中、Esc=清空(空值再按=離開框);長論文快速跳章節用。 */
export const olState = { q:'', fold:new Map() };   /* CP76:fold=Map(檔案id→摺疊鍵Set),工作階段態(重開歸零=全展開),不入 settings/serialize */
export function olFoldSet(){
  const id = activeId == null ? '__none' : activeId;
  let s = olState.fold.get(id);
  if (!s){ s = new Set(); olState.fold.set(id, s); }
  return s;
}
export function olFilter(titles, q){
  const tok = String(q == null ? '' : q).trim();
  const arr = titles || [];
  const out = [];
  if (!tok.length){
    for (let i = 0; i < arr.length; i++) out.push(i);
    return out;
  }
  for (let i = 0; i < arr.length; i++){
    if (acFuzzyScore(arr[i], tok) !== null) out.push(i);
  }
  return out;
}
export function olOutlineLabels(heads, rawPlain){
  const arr = heads || [];
  const fallback = rawPlain || arr.map(h => String(h && h.t || ''));
  if (!document.body.classList.contains('twthesis-thesis')) return fallback.slice();
  const titles = [], meta = [];
  for (let i = 0; i < arr.length; i++){
    const h = arr[i];
    const bi = olFindHead(blocks, h.t, h.ord);
    const block = bi >= 0 ? editor.children[bi] : null;
    const heading = block ? block.querySelector(':scope > h' + h.n) : null;
    titles.push(heading ? heading.textContent.trim() : fallback[i]);
    meta.push({ n:h.n, fm:!!(heading && heading.classList.contains('twthesis-fm')),
                app:!!(block && block.classList.contains('twthesis-app')) });
  }
  const nums = olTwThesisNumbers(meta, document.body.classList.contains('papernum'));
  return titles.map((t, i) => nums[i] ? nums[i] + '\u2002' + t : t);
}
/* CP76:大綱摺疊 — 純函式(t37 抽取)。
   olSubtree(heads,k):回傳子樹排他終點 e(索引 k+1..e-1 = 連續更深層級,直到下一個同級/更高級);
   無子樹 → e===k+1;k 非法時迴圈條件不成立,自然回 k+1。
   olVisible(heads,folded):摺疊鍵=標題文+'\n'+ord(單行標題不可能含換行=天然分隔;
   鍵僅存於 Set 不入 DOM,無 CP16 控制字元風險)。被「可見且已摺疊」祖先覆蓋者剔除 —
   隱藏中的摺疊鍵不延伸 skipTo(深層子樹恆含於祖先子樹,跳過即涵蓋);
   鍵失效(改標題文/同名 ord 漂移)=不在集合=視為展開,無害。 */
export function olSubtree(heads, k){
  const arr = heads || [];
  let e = k + 1;
  while (e < arr.length && arr[e] && arr[k] && arr[e].n > arr[k].n) e++;
  return e;
}
export function olVisible(heads, folded){
  const arr = heads || [];
  const can = folded && typeof folded.has === 'function';
  const out = [];
  let skipTo = 0;
  for (let i = 0; i < arr.length; i++){
    if (i < skipTo) continue;
    out.push(i);
    if (can && folded.has(arr[i].t + '\n' + arr[i].ord)){
      const e = olSubtree(arr, i);
      if (e > skipTo) skipTo = e;
    }
  }
  return out;
}
export function renderOutlinePane(body){
  let pane = body.querySelector('#ol-pane');
  if (!pane){
    body.innerHTML = '<div id="ol-pane">' +
      '<div id="ol-head">' +
        '<input id="ol-filter" type="text" spellcheck="false" placeholder="' + TT('過濾標題','Filter headings') + '" />' +
      '</div>' +
      '<div id="ol-list"></div></div>';
    const inp = $('#ol-filter');
    inp.value = olState.q;
    inp.addEventListener('input', () => { olState.q = inp.value; olRenderList(); });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();                              /* 沿 pe-text 式:面板內按鍵不觸發全域快捷鍵 */
      if (imeKey(e)) return;                            /* CP42:組字中 Enter/Esc 屬輸入法 */
      if (e.key === 'Enter'){ e.preventDefault(); const first = $('#ol-list .outline-item'); if (first) first.click(); }
      if (e.key === 'Escape'){ e.preventDefault(); if (inp.value){ inp.value = ''; olState.q = ''; olRenderList(); } else inp.blur(); }
    });
  } else {
    $('#ol-filter').placeholder = TT('過濾標題','Filter headings');   /* setLang → renderSidebar 時刷新(骨架不重建,略優於 CP61 取捨) */
  }
  olRenderList();
}
/* CP124:側邊欄大綱是「導覽」，不是「開始編輯」。
   舊列點擊固定執行 scrollIntoView() 後 activate(i,0)；Paper／TW_THESIS 中 activate()
   會改道 openPaperEdit()。目標在視口下方時，面板依捲動前的離屏座標被放到畫面外，
   看似沒開；由後往前跳時，負座標會被 positionPePanel() 夾回畫面中央，因此浮動框
   突然可見，形成方向不對稱。現在論文模式只提交既有編輯並捲動，不再啟動目標段落；
   普通 Markdown 仍保留原本「跳轉後進入標題原始碼」的行為。 */
export function olNavigateHeading(title, ord){
  /* CP128：大綱在原始碼模式直接定位目前 textarea，不再操作被隱藏的 #editor。 */
  if (settings.srcmode){
    const off = srcFindHeadingOffset(srcview.value, title, ord);
    if (off < 0) return false;
    srcJumpToOffset(off, true, true);
    return true;
  }
  if (mathEditEl) commitMathEdit();
  if (tableEdit) exitTableEdit();
  if (typeof peIndex !== 'undefined' && peIndex >= 0) commitPaperEdit();
  deactivate(true);
  const i = olFindHead(blocks, title, ord);          /* 提交可能重掛 blocks，之後才重算索引 */
  if (i < 0 || i >= blocks.length) return false;
  const el = editor.children[i];
  if (!el) return false;
  reveal(el, { block:'center', behavior:'smooth' });
  if (typeof inPaperMode === 'function' && inPaperMode() && !settings.srcmode){
    try { const sel = getSelection(); if (sel) sel.removeAllRanges(); } catch(_){}
    return true;
  }
  activate(i, 0);
  return true;
}
/** 目前畫在 #ol-list 裡的內容 */
let olShown = { list:null, look:'' };
export function olRenderList(){
  const list = $('#ol-list');
  if (!list) return;
  const heads = olScanHeads(settings.srcmode ? srcview.value : serialize());   /* CP128:原始碼未提交編輯也即時反映 */
  if (!heads.length){ olShown = { list:null, look:'' }; list.innerHTML = '<div class="sb-empty">' + TT('本文件沒有標題<br>輸入 <b># 標題</b> 建立大綱','No headings yet<br>Type <b># Heading</b> to build an outline') + '</div>'; return; }
  const plain = heads.map(h => h.t.replace(/<\/?[a-zA-Z][^<>]*>/g,'').replace(/[*_`~=$]/g,''));
  const labels = olOutlineLabels(heads, plain);   /* CP117:TW_THESIS/TW_THESIS2 顯示正文同款編號；一般主題=plain 原樣 */
  const filtering = String(olState.q == null ? '' : olState.q).trim().length > 0;   /* 空白判準鏡 olFilter tok */
  const folded = olFoldSet();
  const keep = filtering ? olFilter(labels, olState.q)  /* CP117:可直接輸入 3.2 / A.1 搜尋顯示編號 */
                         : olVisible(heads, folded);    /* 無過濾:摺疊視圖(首標題恆可見=keep 恆非空) */
  if (!keep.length){ olShown = { list:null, look:'' }; list.innerHTML = '<div class="sb-empty">' + TT('沒有符合的標題','No matching headings') + '</div>'; return; }
  /* 每一列會長什麼樣子。編輯時每次停筆都會來這裡，標題沒變就不必重畫，只更新目前章節。 */
  const look = JSON.stringify([activeId, settings.lang, filtering, keep.map(k => [k, heads[k].n, heads[k].t, heads[k].ord, labels[k], !filtering && olSubtree(heads, k) > k + 1, folded.has(heads[k].t + '\n' + heads[k].ord)])]);
  if (olShown.list === list && olShown.look === look){ olSyncCur(); return; }
  list.innerHTML = '';
  keep.forEach(k => {
    const h = heads[k];
    const row = document.createElement('div');
    row.className = 'outline-item ol-' + h.n;
    row.dataset.hi = String(k); /* CP68：標題序，供目前章節高亮對位 */
    if (!filtering && olSubtree(heads, k) > k + 1){        /* CP76:有子樹才給箭頭;過濾清單=平面命中,無箭頭 */
      const key = h.t + '\n' + h.ord;
      const tg = document.createElement('span');
      tg.className = 'ol-tg';
      tg.textContent = folded.has(key) ? '\u25B8' : '\u25BE';
      tg.title = TT('摺疊/展開','Fold/unfold');
      tg.addEventListener('mousedown', e => e.preventDefault());   /* 不搶編輯焦點 */
      tg.addEventListener('click', e => {
        e.stopPropagation();                                       /* 不觸發列跳轉 */
        if (folded.has(key)) folded.delete(key); else folded.add(key);
        olRenderList();
      });
      row.classList.add('ol-has-tg');
      row.appendChild(tg);
    }
    row.appendChild(document.createTextNode(labels[k]));
    row.addEventListener('click', () => {
      olNavigateHeading(h.t, h.ord);               /* CP66/CP124:提交後重算同名標題序；論文模式只導覽 */
    });
    list.appendChild(row);
  });
  olShown = { list, look };
  olSyncCur();
}
/* ---------- §10b 大綱目前章節高亮（CP68）----------
   純函式 olActive 供測試抽取（t29）；tops 預設遞增（文件序），首個超過 y 即斷。 */
export function olActive(tops, y){
  if (!Array.isArray(tops)) return -1;
  let cur = -1;
  for (let i = 0; i < tops.length; i++){
    if (tops[i] <= y) cur = i; else break;
  }
  return cur;
}
export function olSyncCur(){
  const list = $('#ol-list');
  if (!list || settings.sidebarTab !== 'outline') return;
  const rows = list.querySelectorAll('.outline-item');
  if (!rows.length) return;
  const base = scroller.getBoundingClientRect().top;
  const tops = [];
  for (let i = 0; i < blocks.length; i++){
    if (!/^(#{1,6})\s+(.*)$/.test(blocks[i])) continue;
    const el = editor.children[i];
    tops.push(el ? el.getBoundingClientRect().top - base : Infinity);
  }
  const cur = olActive(tops, Math.max(56, scroller.clientHeight * 0.3));
  let mark = -1;   /* CP76:目前標題被摺疊隱藏時,高亮最近可見祖先(可見列中 ≤ cur 的最後一列);過濾視圖維持僅精確命中 */
  rows.forEach(r => { if (+r.dataset.hi === cur) mark = cur; });
  if (mark < 0 && cur >= 0 && !String(olState.q == null ? '' : olState.q).trim().length){
    rows.forEach(r => { const hi = +r.dataset.hi; if (hi <= cur && hi > mark) mark = hi; });
  }
  rows.forEach(r => r.classList.toggle('ol-cur', mark >= 0 && +r.dataset.hi === mark));
}
export let olScrollTick = false;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
scroller.addEventListener('scroll', () => {
  if (olScrollTick) return;
  olScrollTick = true;
  requestAnimationFrame(() => { olScrollTick = false; olSyncCur(); });
}, { passive: true });
/* CP12 修:newFile 宣告於 Script 4,跨 <script> 無提升 — 直接引用會在載入期拋
   ReferenceError 使本行綁定失效(按鈕無反應);改箭頭函式延遲到點擊時解析。 */
$('#btn-newfile').addEventListener('click', () => newFile());
}
