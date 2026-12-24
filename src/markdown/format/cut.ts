/* 從一段原稿裡取出或拿掉選取的範圍，粗體、連結等標記仍然成對。 */
import { inlineFormatRanges } from './ranges.ts';

export interface Cut {
  /** 拿掉之後，前半與後半；接起來就是新的原稿，新打的字放在兩者中間。 */
  before: string;
  after: string;
  /** 選到的內容，帶著它自己的格式。 */
  text: string;
}

/** 從 at 往前或往後，看得到的第一個字在原稿的範圍；跳過粗體等標記，公式、圖片算一個字。已經到頭是 null。 */
export function shownNeighbour(raw: string, at: number, forward: boolean, body = 0): { from: number; to: number } | null {
  const { syntax, protectedMask: whole } = inlineFormatRanges(raw);
  const escaped = (k: number) => raw[k] === '\\' && /[!-/:-@[-`{-~]/.test(raw[k + 1] ?? '');
  let k = at;
  if (forward) {
    while (k < raw.length && syntax[k] && !whole[k]) k++;
    if (k >= raw.length) return null;
    let to = k + 1;
    if (whole[k]) while (to < raw.length && whole[to]) to++;
    else to = k + (escaped(k) ? 2 : String.fromCodePoint(raw.codePointAt(k)!).length);
    return { from: k, to };
  }
  while (k > body && syntax[k - 1] && !whole[k - 1]) k--;
  if (k <= body) return null;
  let from = k - 1;
  if (whole[from]) while (from > body && whole[from - 1]) from--;
  else if (from > body && (escaped(from - 1) || /[\ud800-\udbff][\udc00-\udfff]/.test(raw.slice(from - 1, k)))) from--;
  return { from, to: k };
}

/** 從中間分成兩段：[from, to) 拿掉，前後兩半的粗體、連結等標記各自成對。 */
export function splitMarks(raw: string, from: number, to: number): [string, string] {
  let a = from, b = to, close = '', open = '';
  if (!raw.includes('\n')) for (const r of [...inlineFormatRanges(raw).ranges].sort((x, y) => x.start - y.start || y.end - x.end)) {   // 由外而內
    if (r.protected || !r.openText || !r.closeText) continue;
    if (from > r.start && from <= r.innerStart) a = Math.min(a, r.start); else if (from >= r.innerEnd && from < r.end) a = Math.max(a, r.end); else if (from > r.innerStart && from < r.innerEnd) close = r.closeText + close;
    if (to > r.start && to <= r.innerStart) b = Math.min(b, r.start); else if (to >= r.innerEnd && to < r.end) b = Math.max(b, r.end); else if (to > r.innerStart && to < r.innerEnd) open += r.openText;
  }
  return [raw.slice(0, a) + close, open + raw.slice(b)];
}

/** 拿掉 raw 的 [from, to)。body 是內文開始的位置：標題、清單、引言的記號在它前面，不會被拿掉。
    keep：選到的剛好是整段粗體時，保留標記，接著打的字仍是粗體。 */
export function cutRange(raw: string, from: number, to: number, body = 0, keep = false): Cut {
  let s = Math.max(body, Math.min(from, to)), e = Math.max(s, from, to);
  if (raw.includes('\n')) return { before: raw.slice(0, s), after: raw.slice(e), text: raw.slice(s, e) };
  const { ranges, protectedMask } = inlineFormatRanges(raw);
  /* 公式、圖片等不能只拿一半：碰到就整個算進來。引用編號 [[1]] 照字面顯示，看到什麼就拿什麼 */
  const cites = ranges.filter((r) => r.kind === 'citation'), whole = (k: number) => protectedMask[k] && !cites.some((r) => k >= r.start && k < r.end);
  if (e > s) {
    while (s > body && whole(s) && whole(s - 1)) s--;
    while (e < raw.length && whole(e - 1) && whole(e)) e++;
  }
  let start = s, end = e, closing = '', opening = '', textFrom = s, textTo = e, head = '', tail = '';
  for (const r of [...ranges].sort((a, b) => a.start - b.start || b.end - a.end)) {   // 由外而內
    if (r.protected || !(s < r.end && r.start < e)) continue;
    if (s <= r.innerStart && e >= r.innerEnd) {
      textFrom = Math.min(textFrom, r.start); textTo = Math.max(textTo, r.end);
      if (keep && s >= r.start && e <= r.end) { start = Math.max(start, r.innerStart); end = Math.min(end, r.innerEnd); }
      else { start = Math.min(start, r.start); end = Math.max(end, r.end); }
      continue;
    }
    const cutsStart = s > r.innerStart, cutsEnd = e < r.innerEnd;  // 前面、後面還留著字
    if (cutsStart && cutsEnd) continue;                            // 從中間拿幾個字：只拿字，貼回原處格式才接得上
    if (cutsStart) { head += r.openText; closing = r.closeText + closing; end = Math.max(end, r.end); if (e <= r.end) textTo = Math.max(textTo, r.end); }
    else { tail = r.closeText + tail; opening += r.openText; start = Math.min(start, r.start); if (s >= r.start) textFrom = Math.min(textFrom, r.start); }
  }
  /* 標記不能緊貼空白，否則剩下的字會失去格式：空白移到標記外面 */
  const before = raw.slice(0, start).replace(/\s*$/, (space) => (closing ? closing + space : space));
  const after = raw.slice(end).replace(/^\s*/, (space) => (opening ? space + opening : space));
  return { before, after, text: head + raw.slice(textFrom, textTo) + tail };
}
