import { mathEditEl, peIndex, tableEdit } from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { escapeHtml, twthesisDocumentEnglish } from '../core/settings-rules.ts';
import { $, editor, isTwThesis2Theme, settings } from '../core/state.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { Editing } from '../core/services/editing.ts';
import { twthesisActualPageOf } from '../layout/geometry.ts';
import { hidden, outline } from '../layout/outline.ts';
import { exitTableEdit } from '../tables/exact-table.ts';

/* CP16/17:依文件順序收集章 / 節 / 小節標題(含前置與後置無號章 .twthesis-fm),供目錄與頁碼用 */
export function twthesisHeadings(){
  return outline().filter(e => e.heading && !hidden(e)).map(e => e.heading);
}
/* CP17:附錄章序 → 字母(1→A、2→B…27→AA) */
export function toAlpha(n){ let s = ''; while (n > 0){ n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s || 'A'; }
/* CP121:動態目錄跳轉。target id 只掛在目前渲染 DOM，serialize() 仍只讀 blocks 原始 Markdown。
   kind=head/fig/tab；index 為各自集合中的文件順序。固定 id 讓標準 href 有完整語意，
   data-kind/index 則供畫面端在目標剛被即時編輯重繪、id 暫時消失時重新定位。 */
export function twthesisNavId(kind, index){ return 'ty-twthesis-' + kind + '-' + (Number(index) + 1); }
export function twthesisNavBindTarget(el, kind, index){
  if (!el) return '';
  const id = twthesisNavId(kind, index), order = String(index);
  if (el.id !== id) el.id = id;                      // 寫回同一個值也會被當成段落改過
  if (el.dataset.twthesisNavTarget !== kind) el.dataset.twthesisNavTarget = kind;
  if (el.dataset.twthesisNavIndex !== order) el.dataset.twthesisNavIndex = order;
  return id;
}
export function twthesisNavTarget(kind, index){
  const i = Number(index);
  if (!(i >= 0)) return null;
  if (kind === 'head') return twthesisHeadings()[i] || null;
  if (kind === 'fig' || kind === 'tab') return twthesisCaptions(kind)[i] || null;
  return null;
}
export function twthesisNavPreferredScrollTarget(kind, target){
  if (!target) return target;
  if (kind === 'head' && target.classList && target.classList.contains('twthesis2-toc-only')){
    const block = target.closest('.block');
    return block?.querySelector(':scope > .twthesis2-approvalpage, :scope > nav.twthesis-toc') || block || target;
  }
  if (kind !== 'fig' && kind !== 'tab') return target;
  const block = target.closest('.block');
  let prev = block && block.previousElementSibling;
  const selector = kind === 'fig' ? ':scope > figure.md-fig' : ':scope > table.md-table';
  /* splitToBlocks 會保留圖／表與手寫圖說之間的空白行 block；向前略過純空白，
     但遇到第一個真正有內容且不是目標的區塊就停止，避免錯跳到更早的圖表。 */
  while (prev){
    const found = prev.querySelector(selector);
    if (found) return found;
    const visible = !!prev.textContent.trim() || !!prev.querySelector('img,table,figure,pre,.md-math-block');
    if (visible) break;
    prev = prev.previousElementSibling;
  }
  return target;
}
export let twthesisNavHitTimer = 0;
export function twthesisNavigate(kind, index){
  /* 先提交目前編輯，避免跳轉造成未提交內容遺失；若即時重繪了標題／圖說，下面會重取 target。 */
  if (mathEditEl) commitMathEdit();
  if (tableEdit) exitTableEdit();
  if (typeof peIndex !== 'undefined' && peIndex >= 0) Editing.commitPaperEdit();
  deactivate(true);
  const target = twthesisNavTarget(kind, index);
  if (!target){ toast(TT('找不到目錄目標','Contents target not found')); return false; }
  twthesisNavBindTarget(target, kind, index);
  const show = twthesisNavPreferredScrollTarget(kind, target) || target;
  const sc = $('#scroller');
  if (sc){
    const r = show.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    const visibleH = Math.min(Math.max(r.height, 1), sc.clientHeight * .45);
    const top = sc.scrollTop + r.top - sr.top - Math.max(16, (sc.clientHeight - visibleH) / 2);
    try { sc.scrollTo({ top:Math.max(0, top), behavior:'auto' }); }
    catch(_){ sc.scrollTop = Math.max(0, top); }
  } else show.scrollIntoView({ block:'center', behavior:'auto' });
  editor.querySelectorAll('.twthesis-nav-hit').forEach(x => x.classList.remove('twthesis-nav-hit'));
  show.classList.add('twthesis-nav-hit');
  clearTimeout(twthesisNavHitTimer);
  twthesisNavHitTimer = setTimeout(() => show.classList.remove('twthesis-nav-hit'), 1900);
  return true;
}
export function twthesisNavPageLink(kind, index, target, label){
  const id = twthesisNavBindTarget(target, kind, index);
  const aria = TT('跳到：','Go to: ') + String(label || '').trim();
  return '<a class="pg twthesis-nav-link" href="#' + escapeHtml(id) + '" data-twthesis-nav-kind="' + kind +
    '" data-twthesis-nav-index="' + index + '" aria-label="' + escapeHtml(aria) +
    '" title="' + escapeHtml(aria) + '" data-pg-placeholder="1">888</a>';
}

/* 建目錄骨架(項目 + 空白頁碼);僅在標題集合改變時重建,避免分頁抖動。
   CP17:前置/參考文獻(.twthesis-fm)無號;附錄(.twthesis-app)章號用字母 A.1、A.1.1。 */
export function buildTwThesisTocSkeleton(){
  const toc = editor.querySelector('.twthesis-toc-body');
  if (!toc) return;
  const hs = twthesisHeadings();
  let ch = 0, app = 0, sec = 0, sub = 0, base = '', rows = '';
  const flags = h => (h.classList.contains('twthesis-fm') ? 'F' : '') +
                     (h.closest('.block') && h.closest('.block').classList.contains('twthesis-app') ? 'A' : '');
  hs.forEach((h, i) => {
    const fm = h.classList.contains('twthesis-fm');
    const inApp = !!(h.closest('.block') && h.closest('.block').classList.contains('twthesis-app'));
    let cls, num;
    if (h.tagName === 'H1'){
      sec = 0; sub = 0;
      if (fm){ num = ''; base = ''; cls = 'twthesis-toc-ch twthesis-toc-fm'; }
      else if (inApp){ app++; base = toAlpha(app); num = base + '.'; cls = 'twthesis-toc-ch'; }
      else { ch++; base = String(ch); num = base + '.'; cls = 'twthesis-toc-ch'; }
    } else if (h.tagName === 'H2'){ sec++; sub = 0; num = base + '.' + sec + '.'; cls = 'twthesis-toc-sec'; }
    else { sub++; num = base + '.' + sec + '.' + sub + '.'; cls = 'twthesis-toc-sub'; }
    let tocText = h.dataset.twthesisTocTitle || h.textContent;
    if (isTwThesis2Theme() && settings.lang !== 'en' && fm && /^\s*Abstract\s*$/i.test(tocText)) tocText = '英文摘要';
    const label = (num ? num + ' ' : '') + tocText;
    rows += '<div class="twthesis-toc-row ' + cls + '"><span class="lbl">' +
      (num ? '<span class="num">' + escapeHtml(num) + '</span>' : '') + escapeHtml(tocText) +
      '</span><span class="dots"></span>' + twthesisNavPageLink('head', i, h, label) + '</div>';
  });
  const sig = hs.length + '|' + hs.map(h => h.tagName + flags(h) + (h.dataset.twthesisTocTitle || h.textContent)).join('␟');
  if ((toc as HTMLElement).dataset.sig !== sig){ toc.innerHTML = rows; (toc as HTMLElement).dataset.sig = sig; }
}
/* CP17:依序收集某類圖說(fig / tab)供圖目錄 / 表目錄 */
export function twthesisCaptions(kind){
  return outline().map(e => kind === 'fig' ? e.figure : e.table).filter(Boolean);
}
export function twthesisCapText(cap){
  const numEl = cap.querySelector('.twthesis-capnum');
  const full = cap.textContent;
  return numEl ? full.slice(numEl.textContent.length).trim() : full.trim();
}
/* CP17:圖目錄 / 表目錄骨架(2 趟式:先定高度,分頁後回填頁碼) */
export function buildTwThesisListSkeleton(kind){
  const nav = editor.querySelector((kind === 'fig' ? '.twthesis-lof' : '.twthesis-lot') + ' .twthesis-toc-body');
  if (!nav) return;
  const caps = twthesisCaptions(kind);
  const twthesis2 = isTwThesis2Theme();
  const english = twthesisDocumentEnglish();
  /* CP131:論文語言只由 theme 決定。英文 LOF/LOT 依 LaTeX 使用裸編號
     1.1／2.1；中文版固定保留「圖／表」，不再受 UI 語言污染。 */
  const pfx = (twthesis2 || english) ? '' : (kind === 'fig' ? '圖 ' : '表 ');
  const sfx = twthesis2 ? '.' : '';
  let rows = '';
  caps.forEach((cap, i) => {
    const capNum = pfx + (cap.dataset.capnum || '') + sfx;
    const capText = twthesisCapText(cap);
    rows += '<div class="twthesis-toc-row"><span class="twthesis-capnum">' +
      escapeHtml(capNum) + '</span><span class="lbl">' + escapeHtml(capText) +
      '</span><span class="dots"></span>' + twthesisNavPageLink(kind, i, cap, capNum + ' ' + capText) + '</div>';
  });
  const sig = caps.length + '|' + caps.map(c => (c.dataset.capnum || '') + c.textContent).join('␟');
  if ((nav as HTMLElement).dataset.sig !== sig){ nav.innerHTML = rows; (nav as HTMLElement).dataset.sig = sig; }
  /* CP17:無圖說 → 整個圖/表目錄區塊隱藏,不留空白標題頁(有圖說時自動顯示) */
  const blk = nav.closest('.block');
  if (blk) (blk as HTMLElement).style.display = caps.length ? '' : 'none';
}
/* 分頁後把每個標題、圖說所在頁的頁碼填進對應的目錄列。
   先把所有目標的頁碼都讀出來，再一次寫入；逐列「讀一次、寫一次」會讓整份版面重排幾百次。 */
interface NumberColumn { nav: Element; targets: HTMLElement[]; rows: NodeListOf<Element> }
function numberColumn(kind: 'head' | 'fig' | 'tab'): NumberColumn | null {
  const nav = editor.querySelector(kind === 'head' ? '.twthesis-toc-body' : (kind === 'fig' ? '.twthesis-lof' : '.twthesis-lot') + ' .twthesis-toc-body');
  if (!nav) return null;
  const targets = kind === 'head' ? twthesisHeadings() : twthesisCaptions(kind);
  const rows = nav.querySelectorAll('.twthesis-toc-row');
  return rows.length === targets.length ? { nav, targets, rows } : null;
}
function writeNumber(row: Element, text: string): boolean {
  const pgEl = row.querySelector('.pg') as HTMLElement;
  if (!pgEl) return false;
  const changed = pgEl.textContent !== text;
  if (changed) pgEl.textContent = text;
  if (pgEl.dataset.pgPlaceholder !== undefined) delete pgEl.dataset.pgPlaceholder;
  return changed;
}
export interface PageNumbers { columns: NumberColumn[]; pages: number[][]; heights: number[] }
/** 只讀：每個標題、圖說在第幾頁。 */
export function readPageNumbers(STRIDE, edTop, padTop, kinds: ('head' | 'fig' | 'tab')[] = ['head', 'fig', 'tab']): PageNumbers {
  const columns = kinds.map(numberColumn).filter(Boolean);
  return { columns, pages: columns.map(c => c.targets.map(t => twthesisActualPageOf(t, STRIDE, edTop, padTop))),
           heights: columns.map(c => c.nav.getBoundingClientRect().height) };
}
/** 寫入頁碼。正常情況目錄高度不變；萬一頁碼長到讓某列換行，後面全部會往下移，就照原本的順序逐列重讀。 */
export function writePageNumbers({ columns, pages, heights }: PageNumbers, STRIDE, edTop, padTop, labels){
  const label = pg => (labels && labels[pg]) || '';
  const before = columns.map(c => Array.from(c.rows, r => r.querySelector('.pg')?.textContent ?? ''));
  let changed = false;
  columns.forEach((c, k) => c.rows.forEach((row, i) => { if (writeNumber(row, label(pages[k][i]))) changed = true; }));
  if (!changed || columns.every((c, k) => c.nav.getBoundingClientRect().height === heights[k])) return;
  columns.forEach((c, k) => c.rows.forEach((row, i) => { writeNumber(row, before[k][i]); }));
  columns.forEach(c => c.rows.forEach((row, i) => { writeNumber(row, label(twthesisActualPageOf(c.targets[i], STRIDE, edTop, padTop))); }));
}
export function fillTwThesisToc(STRIDE, edTop, padTop, labels){
  writePageNumbers(readPageNumbers(STRIDE, edTop, padTop, ['head']), STRIDE, edTop, padTop, labels);
}
export function fillTwThesisList(kind, STRIDE, edTop, padTop, labels){
  writePageNumbers(readPageNumbers(STRIDE, edTop, padTop, [kind]), STRIDE, edTop, padTop, labels);
}
