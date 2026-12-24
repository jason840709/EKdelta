/* 遠處的段落只留外框。

   有公式的一段文字，畫出來是幾十到幾百個元件；一百萬字的文件有三十幾萬個，記憶體大半花在這裡。
   遠處的段落尺寸已經寫在外框上（見 offscreen.ts），裡面的內容就先不放，只留產生它的 HTML 文字，
   快捲到、游標要進去、要列印之前再原樣放回。外框一直都在，所以 editor.children[i] 永遠是第 i 段。

   規則：沒有內容的段落，一定是暫停排版的段落，或併進清單投影、本來就看不到的段落。
   程式要讀某一段裡面的內容，而那一段可能在遠處時，先呼叫 offscreen.ts 的 wake()，或這裡的 content()。 */
import { editor } from '../core/state.ts';
import { isRevtexTheme } from '../markdown/revtex/options.ts';

/** 超過這麼多段才拿掉內容（約二十萬字）。少於這個數，內容全部留著也不到 300 MB，而且每一段都能量準。 */
const HUGE_BLOCKS = 4000;
/** 這些段落的樣子不只由 HTML 文字決定（圖片的載入狀態、勾選、開合、跨段編號），或別的程式會記住、尋找裡面的元件。
    引言：樣式表會看前後一段裡面有沒有引言（01-app.css 的 :has(+.block>blockquote)）。以後新增會看鄰段內容的樣式，也要加進來。 */
const WHOLE = /^\s*<blockquote|<(?:img|picture|video|audio|iframe|canvas|object|embed|input|textarea|select|details)\b|\sid="|eqn-num|data-cp1|md-toc/;

/** 現在沒有內容的段落，和它的 HTML。 */
const away = new WeakMap<Element, string>();
/** 段落的內容是從哪一段 HTML 放進去的。之後可能被改過，用之前要核對。 */
const origin = new WeakMap<Element, string>();
let probe: HTMLTemplateElement;

/** 現在這份是不是要拿掉遠處內容的超大文件。 */
export const huge = (): boolean => willHollow(editor.children.length);
/** 論文與期刊的版面會逐段查看內容。 */
const themeAllows = (): boolean => !document.body.classList.contains('papermode') && !document.body.classList.contains('twthesis-thesis') && !isRevtexTheme();
export const willHollow = (count: number): boolean => count > HUGE_BLOCKS && themeAllows();

export const isHollow = (el: Element): boolean => away.has(el) && !el.firstChild && !el.classList.contains('active');
/** 這一段的 HTML，不論內容在不在。 */
export const htmlOf = (el: Element): string => (isHollow(el) ? away.get(el)! : el.innerHTML);

/* 放回、拿掉內容不是文件改變了，監看編輯區的程式在這裡登記，就不會收到通知。 */
type Seen = (records: MutationRecord[]) => void;
const watchers: { observer: MutationObserver; seen: Seen }[] = [];
export function ignoreHollowing(observer: MutationObserver, seen: Seen): void { watchers.push({ observer, seen }); }
function quietly(work: () => void): void {
  const before = watchers.map(({ observer }) => observer.takeRecords());
  work();
  watchers.forEach(({ observer, seen }, k) => { observer.takeRecords(); if (before[k].length) seen(before[k]); });
}

/** 掛載時還沒把內容放進去的段落：可以不放就回傳 true。 */
export function leaveOut(el: Element, html: string): boolean {
  if (WHOLE.test(html)) return false;
  away.set(el, html); origin.set(el, html);
  return true;
}
/** 需要內容的話放回去。暫停排版的狀態不變。 */
export function content(el: Element): void {
  if (!isHollow(el)) return;
  const html = away.get(el)!;
  away.delete(el);
  quietly(() => { el.innerHTML = html; });
}
/** 換成會逐段查看內容的版面時，全部放回去。 */
export function contentForAll(): void {
  if (!themeAllows()) quietly(() => { for (const el of editor.children) if (isHollow(el)) { el.innerHTML = away.get(el)!; away.delete(el); } });
}
/** 拿掉內容。fresh：剛從存著的 HTML 放回來量尺寸，中間沒有別的程式動過。
    不是這樣就先核對：從 HTML 重新產生的內容必須和現在的完全相同，否則留著。 */
export function hollow(el: Element, fresh = false): void {
  if (!el.firstChild || el.classList.contains('cp162-container-root')) return;
  let html = origin.get(el);
  if (!fresh || html === undefined) {
    quietly(() => el.normalize());
    if (html === undefined || !same(el, html)) {
      html = el.innerHTML;
      if (WHOLE.test(html) || !same(el, html)) { origin.delete(el); return; }
      origin.set(el, html);
    }
  }
  away.set(el, html);
  quietly(() => el.replaceChildren());
}
function same(el: Element, html: string): boolean {
  probe ??= document.createElement('template');
  probe.innerHTML = html;
  const a = probe.content.childNodes, b = el.childNodes;
  let equal = a.length === b.length;
  for (let k = 0; equal && k < a.length; k++) equal = a[k].isEqualNode(b[k]);
  probe.innerHTML = '';
  return equal;
}
