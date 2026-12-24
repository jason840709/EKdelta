/* 長文件：畫面附近的段落正常排版，遠處的暫停（content-visibility），瀏覽器就不必每次都走遍整份文件。
   暫停的段落用量好的尺寸佔位：自己的高度，加上和前、後一段的間距。間距寫成上下邊距，邊距會和鄰居合併，
   所以不論鄰居有沒有暫停，每一段都停在原來的位置，一點都不會動。
   從來沒排過的段落（剛開檔）先用估計的高度，再趁空檔一批一批量出真正的尺寸。

   超大文件（段數見 hollow.ts）遠處段落的內容也先拿掉，只留外框，而且不全部量：量一段就要把它的內容建立一次，
   幾萬段都做，記憶體的最高點和全部留著一樣。這時只量畫面前後 WINDOW 段，更遠的一直用估計的高度，捲到附近才換成真的；跳到遠處見 jumpTo()。 */
import { mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { activeIndex, editor, scroller, settings } from '../core/state.ts';
import { layoutKey } from '../layout/changes.ts';
import { type Ruler, createRuler } from '../layout/ruler.ts';
import { heightGuess } from './block-height.ts';
import { content, contentForAll, hollow, htmlOf, huge, ignoreHollowing, isHollow, leaveOut, willHollow } from './hollow.ts';

/** 段落少於這個數就不必介入，行為和 1.3.2 完全一樣。 */
const MIN_BLOCKS = 400;
/** 以捲動區的高度為單位。瀏覽器自己會恢復 1.5 個視窗高（約 1.75 個捲動區）以內的暫停段落，在那之前先由我們恢復，
    才不必排版兩次；捲不到一個捲動區時不整理，所以要留 2.75 以上。超過 SUSPEND 的才暫停。 */
const KEEP = 3;
const SUSPEND = 5;
const SLICE = 1000;
/** 超大文件只量畫面前後這麼多段。 */
const WINDOW = 1000;
/** 開檔時先正常排版的段數；足夠蓋滿第一個畫面，實際範圍由 resumeNear 決定。 */
const FIRST_SCREEN = 60;
/** 重新掛載時，沒有現成尺寸的段落少於這個數就直接正常排版，不必用估計的。 */
const FEW = 400;
/** 游標與選取兩端前後這麼多段也正常排版。瀏覽器移動游標、刪掉選取的文字時，要在這附近找「看得見的位置」；
    找到的段落如果正在暫停，它會跳去下一個看得見的，接著打的字就進了別的段落。 */
const CARET = 20;
const CLASS = 'offscreen', HEIGHT = '--offscreen-height', BEFORE = '--offscreen-before', AFTER = '--offscreen-after';

interface Size { height: string; before: string; after: string; /** 沿用來的，之後要重量 */ again?: boolean }

let frame = 0;
let idle = 0;
let width = 0;
/** 畫面上看得到多高的內容（扣掉頁面縮放）。 */
let tall = 0;
/** 上次整理時編輯區多高。內容一下子變短（收起很長的 <details>），遠處的段落會直接進到畫面裡。 */
let long = 0;
/** 這份文件可能有暫停的段落。 */
let paused = false;
/** 尺寸還是估計值的段落。其餘暫停中的段落都是在 sizesKey 這個版面條件下量的。 */
let guessed = new Set<Element>();
let sizesKey = '';
/** 目前捲到哪裡。每次捲動時記下來，需要時才不必問瀏覽器：畫面剛改過時，問一次就要整份排版。 */
let scrolled = 0;
/** 這次整理要晚一格。內容剛改過時，停在哪裡由瀏覽器在下一次畫面更新時決定；在那之前問它位置，它會提早決定，
    停的地方就和 1.3.2 不同。附近本來就正常排版，晚一格看不出來。捲動與掛載文件則要當格就整理好。 */
let late = false;
/** 上次整理畫面附近時捲到哪裡。離開不到一個畫面高，附近一定還有正常排版的段落，不必再整理。 */
let tidied = NaN;
export const atTop = (): boolean => !scrolled;

/** KaTeX 自動編號的公式用計數器跨段累計。它所在的段落不能暫停，編輯區也不能自成一個計數器範圍，
    否則每一條都會從 (1) 開始。 */
let numberedMath: HTMLCollectionOf<Element>;
const hasNumber = (node: Node) => node instanceof Element && (node.classList.contains('eqn-num') || !!node.querySelector('.eqn-num'));

const shown = () => !settings.srcmode && !document.body.classList.contains('papermode');
/** 超大文件，而且遠處的高度是估計的。 */
const partial = () => huge() && editor.children.length > WINDOW;
const active = () => editor.children.length >= MIN_BLOCKS && shown();
/** 版面條件。寬度看捲動區的外框：編輯區本身的寬度在清空的那一刻會因為捲軸消失而不同。
    字型不算在內，載入時由 fontsArrived 只處理用得到的段落。 */
const keyNow = () => layoutKey(scroller.offsetWidth, false);
/** 佔位置的段落。清單投影把好幾段畫在第一段裡，其餘的藏起來。 */
const inFlow = () => ([...editor.children] as HTMLElement[]).filter((el) => !el.classList.contains('cp162-source-shadow') && el.style.display !== 'none');

/** 第一個底部低於 y（視窗座標）的段落。 */
function firstBelow(flow: HTMLElement[], y: number): number {
  let low = 0, high = flow.length;
  while (low < high) { const middle = (low + high) >> 1; if (flow[middle].getBoundingClientRect().bottom < y) low = middle + 1; else high = middle; }
  return low;
}
function around(flow: HTMLElement[], screens: number): { from: number; to: number; first: HTMLElement | undefined } {
  const view = scroller.getBoundingClientRect(), reach = view.height * screens;
  return { from: firstBelow(flow, view.top - reach), to: firstBelow(flow, view.bottom + reach), first: flow[firstBelow(flow, view.top)] };
}

function resume(el: Element): void { content(el); release(el); }
/** 不再暫停排版；裡面有沒有內容不管。 */
function release(el: Element): void {
  const { style } = el as HTMLElement;
  el.classList.remove(CLASS);
  guessed.delete(el);
  for (const name of [HEIGHT, BEFORE, AFTER]) style.removeProperty(name);
  if (!el.getAttribute('style')) el.removeAttribute('style'); // 恢復成和從來沒暫停過一樣，不留空的 style=""
}
function suspend(el: HTMLElement, { height, before, after }: Size): void {
  el.style.setProperty(HEIGHT, height);
  el.style.setProperty(BEFORE, before);
  el.style.setProperty(AFTER, after);
  el.classList.add(CLASS);
  paused = true;
}
/** 估計的高度已經含間距。間距寫 0 而不是 0px，在畫面上看得出這一段還沒量過。 */
const guessedSize = (height: number): Size => ({ height: height + 'px', before: '0', after: '0' });

/** 使用者最近一次打字、點選或捲動的時間；這段期間不在背景量尺寸。 */
let touched = 0;
const QUIET = 350;
/** 我們自己剛對齊到的捲動位置；它引起的捲動事件不算使用者在捲。 */
let aligned = NaN;

/** 做會改變上方高度的事，同時讓目前看到的內容留在原位。捲動位置只能是整數，
    所以記住第一次的位置，一批一批做下來誤差才不會累積。改捲動位置會中斷進行中的平滑捲動，瀏覽器做得到的就不要用這個。 */
let held: { el: Element; want: number; got: number } | null = null;
function holdView(first: Element | undefined, work: () => void): void {
  if (!first) { work(); return; }
  const now = first.getBoundingClientRect().top;
  const want = held?.el === first && Math.abs(held.got - now) < 0.01 ? held.want : now;
  work();
  const drift = first.getBoundingClientRect().top - want;
  if (Math.abs(drift) > 0.5) { scroller.scrollTop += drift; aligned = scroller.scrollTop; }
  held = { el: first, want, got: first.getBoundingClientRect().top };
}

/** 超大文件：上次整理時看著哪一段、它在哪裡。視窗寬度變了以後才知道要對準誰；其餘文件由瀏覽器決定，和 1.3.2 相同。 */
let seen: { el: HTMLElement; top: number; at: number } | null = null;
function remember(flow: HTMLElement[]): void {
  const first = partial() ? around(flow, 0).first : undefined;
  seen = first ? { el: first, top: first.getBoundingClientRect().top, at: scroller.scrollTop } : null;
}

/** 內容放回畫面之後要接著做的事（尋找的高亮）。 */
const afterFill: (() => void)[] = [];
export const onFill = (work: () => void): void => { afterFill.push(work); };

/** 畫面附近恢復正常排版。尺寸量過的恢復後不會動；估計的可能差很多，恢復之後範圍裡又會補進新的段落，所以多看幾次。 */
function resumeNear(): void {
  frame = 0;
  if (late) { late = false; frame = requestAnimationFrame(resumeNear); return; }
  if (!active()) { if (paused && shown()) resumeAll(); return; }  // 刪到剩不多段：不再介入，已經暫停的也要全部恢復
  checkKey();
  let filled = false;
  const flow = inFlow(); // 一次恢復到位：分兩次做的話，瀏覽器每次都要走過全部段落，總共反而多花一半的時間
  for (let round = 0; round < 5; round++) {
    const { from, to, first } = around(flow, KEEP), wide = guessed.size ? around(flow, SUSPEND) : { from, to };   // 估計的不留在 suspendFar 碰不到的範圍
    const near = flow.slice(wide.from, wide.to + 1).filter((el, k) => el.classList.contains(CLASS) && (guessed.has(el) || (wide.from + k >= from && wide.from + k <= to)));
    if (!near.length) break;
    filled ||= near.some(isHollow);
    /* 只動到看得到的內容上方時，瀏覽器自己會留住畫面，而且不會打斷進行中的捲動；連看到的第一段都要換才由我們對齊 */
    if (first && guessed.has(first)) holdView(first, () => near.forEach(resume)); else near.forEach(resume);
  }
  if (filled) for (const work of afterFill) work();
  tidied = scroller.scrollTop; long = editor.offsetHeight;
  remember(flow);
  later();
}

/** 改變版面條件（字級、主題、寬版、字型）的動作 change 都包在這裡做。改了之後瀏覽器會決定停在哪裡：有時留住捲動的數字，
    有時留住看到的內容，兩種都要靠上方每一段的真實高度，所以先讓上方恢復正常排版。在開頭時停在哪裡都一樣，不必。
    換成論文模式就全部恢復：那裡用不到，分頁、列印也不該看到暫停的標記。 */
export function reflow<T>(change: () => T): T {
  const far = paused && shown() && scroller.scrollTop > 0, first = far && partial() ? around(inFlow(), 0).first : undefined, top = first?.getBoundingClientRect().top ?? 0;
  if (far && !first) settleAbove();
  const result = change();
  if (first && shown()) {   // 超大文件不把上方全部重排，直接讓看著的那一段留在原位
    checkKey(); late = false; resumeNear();
    scroller.scrollTop += first.getBoundingClientRect().top - top;
  }
  if (paused && !shown() && !settings.srcmode) resumeAll();
  else contentForAll();
  return result;
}
function settleAbove(): void {
  const flow = inFlow(), { to, first } = around(flow, KEEP), above = () => { for (const el of flow.slice(0, to + 1)) if (el.classList.contains(CLASS)) resume(el); };
  if (guessed.size) holdView(first, above); else above();
}
/** 版面條件剛變：捲動位置已經由瀏覽器定案，把上方到畫面附近還沒重排的段落全部恢復，看到的才是那個位置真正的內容。 */
function exactAbove(): void {
  const { scrollTop } = scroller, keep = partial() && scrollTop ? seen : null, want = keep ? keep.top - (scrollTop - keep.at) : 0;
  while (scrollTop && active() && !partial()) {
    const flow = inFlow(), stale = flow.slice(0, around(flow, KEEP).to + 1).filter((el) => guessed.has(el));
    if (!stale.length) break;
    stale.forEach(resume);
    scroller.scrollTop = scrollTop;
  }
  late = false;
  resumeNear();
  if (keep?.el.isConnected) scroller.scrollTop += keep.el.getBoundingClientRect().top - want;
}

/** 趁空檔處理一批遠處的段落：正常排版著的量好尺寸就暫停，估計的換成量出來的。 */
function suspendFar(): void {
  idle = 0;
  if (!active()) return;
  if (performance.now() - touched < QUIET) { setTimeout(later, QUIET); return; }
  if (checkKey()) soon();
  const flow = inFlow(), { from, to, first } = around(flow, SUSPEND);
  const holds = document.activeElement !== editor ? document.activeElement : null, numbered = numberedMath.length > 0;
  editor.toggleAttribute('data-isolated', !numbered);
  const caret = new Set(nearCaret()); caret.forEach(wake);
  if (guessed.size && flow.slice(from, to + 1).some((el) => guessed.has(el))) soon(); // 畫面附近的不在這裡量，直接恢復
  /* 每一批瀏覽器都要走過全部段落、重畫一次，段落愈多這個固定成本愈高（兩萬段約 0.1 秒），所以批量跟著變大。
     兩種一起收：分開做的話，每量一段就會叫醒旁邊還沒量的，下一批又只剩那兩段可做，永遠量不完。 */
  const most = Math.max(300, Math.min(1500, Math.round(flow.length / 15))), batch: number[] = [];
  const range = partial() ? WINDOW : Infinity;
  let costly = 0;
  for (let i = flow.length - 2; i > 0 && batch.length < SLICE && costly < most; i--) {
    if (i >= from && i <= to) { i = from; continue; }
    const el = flow[i];
    if (caret.has(el) || el.classList.contains('active')) continue; // 顯示原始碼時的高度不是它平常的高度
    if (guessed.has(el)) { if (i > from - range && i < to + range) { batch.push(i); costly++; } }
    else if (!el.classList.contains(CLASS) && !(holds && el.contains(holds)) && !(numbered && hasNumber(el))) {
      /* 量一段要連前後段一起。範圍以外、隔壁還是估計的就先正常排版著，否則會一段一段往外量，永遠量不完 */
      if ((i > from - range && i < to + range) || !(guessed.has(flow[i - 1]) || guessed.has(flow[i + 1]))) batch.push(i);
    }
  }
  if (batch.length && settle(flow, batch, first)) { remember(flow); later(); }
}

/** node 在編輯區裡的哪一段。 */
function blockOf(node: Node | null | undefined): Element | null {
  while (node && node.parentNode !== editor) node = node.parentNode;
  return node instanceof Element ? node : null;
}
function nearCaret(): Element[] {
  const near: Element[] = [], sel = getSelection();
  const gather = (el: Element | null) => {
    if (!el) return;
    near.push(el);
    for (let k = 0, a: Element | null = el, b: Element | null = el; k < CARET; k++) { a = a && a.previousElementSibling; b = b && b.nextElementSibling; if (a) near.push(a); if (b) near.push(b); }
  };
  const end = (node: Node | null, offset: number) => gather(node === editor ? editor.children[Math.min(offset, editor.children.length - 1)] : blockOf(node)); // 全選時兩端就在編輯區上
  if (activeIndex >= 0) gather(editor.children[activeIndex]);
  // 拖選別段時，舊的局部編輯框還沒提交。拿掉它的內容會讓存檔讀不到新字。
  if (mathEditInfo?.blockEl) near.push(mathEditInfo.blockEl);
  if (tableEdit?.el) near.push(tableEdit.el);
  if (sel?.rangeCount) { end(sel.anchorNode, sel.anchorOffset); if (!sel.isCollapsed) end(sel.focusNode, sel.focusOffset); }
  return near;
}
/** 游標要放進第 i 段。打字時瀏覽器會把游標捲進畫面，所以它上方的高度都要是真的，前後的段落也要正常排版。 */
export function wakeForCaret(i: number): void {
  const target = editor.children[i];
  if (!target || !paused || !active()) return;
  flush();
  if (!target.classList.contains(CLASS)) {
    if (!guessed.size) return;
    const r = target.getBoundingClientRect(), view = scroller.getBoundingClientRect();
    if (r.bottom > view.top - view.height && r.top < view.bottom + view.height) return; // 就在眼前，不必等全部量完
  }
  if (!partial()) settleNow();
  wakeAround(i);
}
/** 第 i 段和前後的段落恢復正常排版。要拿段落裡面某個字的位置來對齊畫面之前呼叫。 */
export function wakeAround(i: number): void {
  if (!paused) return;
  let el: Element | null = editor.children[Math.max(0, i - CARET)];
  for (let k = 0; el && k <= 2 * CARET; k++, el = el.nextElementSibling) wake(el);
}

/** 把還在用估計值的段落一次量完。程式要跳到某一段之前呼叫：平滑捲動會先算好終點，
    途中才修正高度的話會停在別的地方。只有剛開檔、還沒趁空檔量完時才有事做。 */
export function settleNow(): void {
  if (!paused || !active() || partial()) return;
  flush(); checkKey();
  if (!guessed.size) return;
  const flow = inFlow(), unsure: number[] = [];
  for (let i = flow.length - 2; i > 0; i--) if (guessed.has(flow[i])) unsure.push(i);
  if (unsure.length) settle(flow, unsure, around(flow, 0).first);
}
/** 捲到某個元素。編輯區裡的跳轉都走這裡。 */
export function reveal(el: Element, options: ScrollIntoViewOptions): void {
  if (paused && active() && partial()) jumpTo(el, options); else { settleNow(); el.scrollIntoView(options); }
}
/** 超大文件：途中的高度是估計的，平滑捲動到不了正確的位置。離得近、途中都量過就照常；否則直接跳過去，
    把那裡真正的內容放好，再對準一次。 */
function jumpTo(el: Element, options: ScrollIntoViewOptions): void {
  const block = blockOf(el);
  if (!block) { el.scrollIntoView(options); return; }
  flush(); checkKey();
  const flow = inFlow(), { from, to } = around(flow, KEEP), i = flow.indexOf(block as HTMLElement);
  if (i >= 0 && !flow.slice(Math.min(i, from), Math.max(i, to) + 1).some((b) => guessed.has(b))) { el.scrollIntoView(options); return; }
  wakeAround([...editor.children].indexOf(block));
  for (let n = 0; n < 2; n++) { el.scrollIntoView({ ...options, behavior: 'auto' }); late = false; resumeNear(); }
  el.scrollIntoView({ ...options, behavior: 'auto' });
}

/** 量出這幾段的尺寸並暫停，first（畫面上的第一段）留在原位。indices 由大到小；先全部讀完再寫。
    前後段也不能還是估計的：間距由兩段合併而成，會把別段的舊邊距量進來。量不準時讓它們照常排版，回傳 false。 */
function settle(flow: HTMLElement[], indices: number[], first: Element | undefined): boolean {
  let exact = false;
  const opened = new Set<Element>();   // 為了量尺寸才放回內容的段落
  holdView(first, () => {
    for (const i of indices) for (let k = i - 1; k <= i + 1; k++) if (guessed.has(flow[k])) { if (isHollow(flow[k])) opened.add(flow[k]); resume(flow[k]); }
    /* 頁面縮放只是畫面上的放大。量的時候單獨拿掉它，捲動範圍不能跟著變：放大 200% 時範圍會少一半，
       正在看後半份文件的話，捲動位置會被瀏覽器拉回來。 */
    const surface = document.getElementById('view-scale')!, { transform } = surface.style;
    surface.style.transform = 'none';
    try {
      const start = indices[indices.length - 1] - 1, sizes = measure(flow.slice(start, indices[0] + 2));
      if (sizes) for (const i of indices) suspend(flow[i], sizes(i - start));
      if (sizes && huge()) for (const i of indices) hollow(flow[i], opened.has(flow[i]));
      exact = !!sizes;
    } finally { surface.style.transform = transform; }
  });
  return exact;
}
function measure(span: HTMLElement[]): ((k: number) => Size) | null {
  const ruler: Ruler | null = createRuler(document.getElementById('view-scale')!); // 一般模式的編輯區沒有定位，要移外面那一層
  if (!ruler) return null;
  const above = new Int32Array(span.length), height = new Int32Array(span.length), px = (units: number) => units / ruler.scale + 'px';
  ruler.read(span, above, height);
  ruler.release();
  return (k) => ({ height: px(height[k]), before: px(above[k]), after: px(above[k + 1]) });
}

/* ---- 掛載文件 ---- */

/** 清空編輯區之前呼叫：留下目前量好的尺寸，給內容相同的段落用。只讀寫在屬性上的值，不會觸發排版。
    樣子不只由自己的文字決定的：清單投影把整份清單畫在第一段裡，重新掛載時是拆開的，那一段的尺寸不能用，前後段的間距要重量；
    目錄、註腳、參照連結、圖片（都有「[」）看的是別處的內容，先用舊尺寸再重量。 */
export function carrySizes(old: readonly string[], next: readonly string[]): (Size | null)[] | null {
  const els = editor.children as HTMLCollectionOf<HTMLElement>;
  if (old.length !== els.length || old.length < MIN_BLOCKS || next.length < MIN_BLOCKS) return null;
  const ROOT = 'cp162-container-root', projected = (el: Element | null) => !!el && (el.classList.contains(ROOT) || el.classList.contains('cp162-source-shadow'));
  const known = Array.from(els, (el, i): Size | null => !el.classList.contains(CLASS) || guessed.has(el) || el.classList.contains(ROOT) ? null
    : { height: el.style.getPropertyValue(HEIGHT), before: el.style.getPropertyValue(BEFORE), after: el.style.getPropertyValue(AFTER),
      again: old[i].includes('[') || projected(el.previousElementSibling) || projected(el.nextElementSibling) });
  let head = 0, tail = 0; const least = Math.min(old.length, next.length);
  while (head < least && old[head] === next[head]) head++;
  while (tail < least - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const aligned = old.length === next.length, shift = old.length - next.length;
  const from = (i: number) => i < head || aligned ? i : i >= next.length - tail ? i + shift : -1;
  // 間距和前後兩段有關，所以三段都相同才能沿用
  return next.map((raw, i) => { const j = from(i); return j >= 0 && old[j] === raw && old[j - 1] === next[i - 1] && old[j + 1] === next[i + 1] ? known[j] : null; });
}

/** 清空編輯區之前呼叫：超大文件換上新內容後，讓原本看到的那一段留在原位。其餘的文件由瀏覽器留住捲動位置，和 1.3.2 相同；
    超大文件的高度有一大半是估計的，同一個捲動位置看到的不會是同樣的內容。回傳的函式在內容放好之後呼叫。 */
export function keepPlace(old: readonly string[], next: readonly string[]): (() => void) | null {
  if (!partial() || !willHollow(next.length) || !scroller.scrollTop) return null;
  const { first } = around(inFlow(), 0), i = first ? [...editor.children].indexOf(first) : -1;
  if (i < 0) return null;
  const { top } = first!.getBoundingClientRect(), shift = next.length - old.length;
  let head = 0; while (head < next.length && old[head] === next[head]) head++;
  const at = Math.max(0, Math.min(next.length - 1, i < head || i + shift < head ? i : i + shift));   // 改動在它前面就跟著移
  return () => { scroller.scrollTop += editor.children[at].getBoundingClientRect().top - top; late = false; resumeNear(); };
}

/** 清空編輯區之後呼叫。回傳的函式處理每一個剛建立、還沒放進畫面的段落，回傳 true 表示內容先不必放；整個是 null 表示全部照常排版。
    placed：呼叫的人接著會自己決定捲動位置。只有這時才能用估計的尺寸，否則畫面會停在別的地方。 */
export function suspendWhileMounting(count: number, placed: boolean, carried: (Size | null)[] | null): ((el: HTMLElement, raw: string, i: number, html: string) => boolean) | null {
  guessed = new Set(); held = null; paused = false;
  if (count < MIN_BLOCKS || settings.srcmode || document.body.classList.contains('papermode')) return null;
  const key = keyNow(), sizes = key === sizesKey ? carried : null;
  const missing = sizes ? sizes.reduce((n, s) => n + (s ? 0 : 1), 0) : count;
  const lean = willHollow(count), guess = (placed || (lean && count > WINDOW)) && missing > FEW ? heightGuess(key) : null;
  if (!guess && missing === count) return null;
  sizesKey = key;
  editor.setAttribute('data-isolated', '');
  return (el, raw, i, html) => {
    if (raw.includes('\\') && html.includes('eqn-num')) { editor.removeAttribute('data-isolated'); return false; } // 見 numberedMath
    if (i === 0 || i === count - 1) return false;
    const size = sizes?.[i];
    if (size) { suspend(el, size); if (size.again) guessed.add(el); }
    else if (guess && i >= FIRST_SCREEN) { suspend(el, guessedSize(guess(raw))); guessed.add(el); }
    else return false;
    return lean && leaveOut(el, html);
  };
}

/** 清單投影把好幾段畫在第一段裡：估計的高度也要併過去。 */
export function mergeGuess(rows: HTMLElement[]): void {
  const [root] = rows;
  if (root.classList.contains('cp162-container-root') || !root.classList.contains(CLASS)) return;
  const height = guessed.has(root) ? rows.reduce((sum, el) => sum + (parseFloat(el.style.getPropertyValue(HEIGHT)) || 0), 0) : 0; // 量過的只有第一項的尺寸，不能用
  rows.forEach(release);   // 第一段接著就放進整份清單，其餘的看不到，都不需要自己的內容
  if (height) { suspend(root, guessedSize(height)); guessed.add(root); }
}

/* ---- 其他時機 ---- */

function later(): void {
  if (!idle) idle = requestIdleCallback(suspendFar, { timeout: 1500 });
}
function soon(now = false): void {
  if (now) late = false;
  if (frame || !(paused ? shown() : active())) return;
  late = !now;
  frame = requestAnimationFrame(resumeNear);
}
function scrolling(): void {
  scrolled = scroller.scrollTop;
  if (scrolled !== aligned) touched = performance.now();
  if (!(Math.abs(scrolled - tidied) < scroller.clientHeight)) soon(true);
}
/** 版面條件變了，量好的尺寸不再準確：先當成估計值留著，趁空檔重量。users 是受影響的內容，不給就是全部。 */
interface Users { css: string; html: RegExp }
const FORMULA: Users = { css: '.katex', html: /katex/ }, CODE: Users = { css: 'code,pre,.md-code,kbd,samp,.merr,.math-error,.md-alert,[class*="mono"]', html: /<(?:code|pre|kbd|samp)\b|md-code|merr|math-error|md-alert|mono/ };
function loosen(users?: Users[]): void {
  for (const el of editor.getElementsByClassName(CLASS)) if (el.parentElement === editor && (!users || users.some(({ css, html }) => (isHollow(el) ? html.test(htmlOf(el)) : el.querySelector(css))))) guessed.add(el);
}
/** 量尺寸之後版面條件變了沒有（字級、主題、設定…），變了就全部重量。用到量好的尺寸之前都要先問。 */
function checkKey(): boolean {
  const key = keyNow();
  if (key === sizesKey) return false;
  loosen();
  sizesKey = key;
  return true;
}
/** 這一段的內容剛被換掉，記下的尺寸不能再用：恢復正常排版，停在哪裡由瀏覽器決定，和從來沒暫停過一樣。 */
export function wake(el: Element): void {
  if (!el.classList.contains(CLASS)) return;
  resume(el);
  soon();
}
/** 圖片載入、目錄更新、別處的修改連帶重畫這一段：它和前後段記下的尺寸與間距都不能再用。還在用估計值的本來就會量，不必。 */
function changed(node: Node | null): void {
  const block = blockOf(node);
  if (!block) return;
  const beside = (step: 'previousElementSibling' | 'nextElementSibling') => { let el = block[step]; while (el?.classList.contains('cp162-source-shadow')) el = el[step]; return el; };
  for (const el of [beside('previousElementSibling'), block, beside('nextElementSibling')]) if (el && !guessed.has(el)) wake(el);
}
let watcher: MutationObserver;
function mutated(records: MutationRecord[]): void {
  if (guessed.size) for (const { target, removedNodes } of records) if (target === editor) for (const el of removedNodes) guessed.delete(el as Element);   // 刪掉的段落不必再量
  if (paused) for (const { target, previousSibling, nextSibling } of records) if (target !== editor) changed(target); else { changed(previousSibling); changed(nextSibling); }
  // 出現自動編號的公式：在畫出來之前就取消隔離，它所在的段落也恢復正常
  const mounted = records.some((r) => r.target === editor && r.addedNodes.length > 50);
  if (mounted ? !numberedMath.length : !records.some((r) => [...r.addedNodes].some(hasNumber))) return;
  editor.removeAttribute('data-isolated');
  for (const number of numberedMath) { const block = number.closest(`.${CLASS}`); if (block) resume(block); }
}
/** 同一個動作裡剛改的內容，瀏覽器還沒通知；要看位置之前先處理。 */
const flush = (): void => mutated(watcher.takeRecords());

/** 字型是第一次用到時才載入的。公式與程式碼的字型只影響有公式、有程式碼的段落；其他字型影響全部。 */
function fontsArrived(event: FontFaceSetLoadEvent): void {
  if (!editor.querySelector(`:scope > .${CLASS}`)) return;
  const users = new Set([...event.fontfaces].map(({ family }) => (/KaTeX/.test(family) ? FORMULA : /JetBrains Mono/.test(family) ? CODE : null)));
  loosen(users.has(null) ? undefined : [...users] as Users[]);
  soon();
}
/** 全部恢復：瀏覽器列印與產生 PDF 之前，或段落變少、不必再介入時。 */
export function resumeAll(): void {
  const all = () => editor.querySelectorAll(`:scope > .${CLASS}`).forEach(resume);
  if (guessed.size && shown()) holdView(around(inFlow(), 0).first, all); else all();
  paused = false;
}

function nearGuessed(): number {
  const flow = inFlow(), { from, to } = around(flow, SUSPEND);
  return flow.slice(Math.max(0, from - WINDOW + 1), to + WINDOW).filter((el) => guessed.has(el)).length;
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init(): void {
  Object.defineProperty(window, '__EKD_OFFSCREEN__', { value: { get pending() { return partial() ? nearGuessed() : guessed.size; }, htmlOf, resumeAll } }); // 給測試看：還有幾段沒量準、每一段的內容
  numberedMath = editor.getElementsByClassName('eqn-num');
  scroller.addEventListener('scroll', scrolling, { passive: true });
  document.addEventListener('selectionchange', () => { if (paused && shown()) nearCaret().forEach(wake); });
  for (const type of ['keydown', 'pointerdown', 'input']) editor.addEventListener(type, () => { touched = performance.now(); }, { passive: true, capture: true });
  window.addEventListener('beforeprint', resumeAll);
  document.fonts?.addEventListener?.('loadingdone', fontsArrived as EventListener);
  new MutationObserver((records) => soon(records.some((r) => r.addedNodes.length > 50))).observe(editor, { childList: true });
  for (const type of ['load', 'error']) editor.addEventListener(type, (event) => { if (paused) changed(event.target as Node); }, true);
  watcher = new MutationObserver(mutated);
  watcher.observe(editor, { childList: true, subtree: true });
  ignoreHollowing(watcher, mutated);
  const resized = new ResizeObserver(() => {
    const now = editor.clientWidth, high = scroller.clientHeight * 100 / settings.viewZoom, wide = Math.abs(now - width) >= 1;
    if (!now) return;   // 0 是原始碼模式把整區藏起來，回來時寬度沒變就不必重來
    if (wide) { width = now; loosen(); }
    if (paused && shown() && (checkKey() || wide)) exactAbove();
    else if (high !== tall || editor.offsetHeight < long - high) soon(); // 視窗變高、頁面縮小、內容變短：原本在遠處的段落會進到畫面裡
    tall = high;
  });
  for (const el of [editor, scroller, document.getElementById('view-stage')!]) resized.observe(el);
}
