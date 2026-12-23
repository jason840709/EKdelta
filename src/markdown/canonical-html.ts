/* 行內文字畫好之後，原本一律交給瀏覽器解析、再寫回成字串，用來找網址和補齊標籤。
   絕大多數片段這樣做一字不差，等於白做。這裡用一次掃描認出「確定不會變」的片段；
   只要有一點不確定就回答否，照舊交給瀏覽器。 */

import { recentFormulas } from './math-render.ts';

/* 文字：> 會寫成 &gt;、不換行空白會寫成 &nbsp;、歸位字元與 NUL 會被改掉，其他實體會被解開。 */
const TEXT_CHANGES = /[>\0\r\u00A0]|&(?!(?:amp|lt|gt);)/;
/* 和 inline-tolerance.ts 尋找網址的條件相同，寧可多抓。 */
const LINK = /(?:https?|ftp):\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const MAY_LINK = /:\/\/|www\.|@/i;

/* 只收巢狀正確時解析器一定原樣保留的行內元素。區塊、ruby、表格、svg 都有自動補標籤的規則，不收。 */
const INLINE = new Set('a b big code del em font i ins kbd mark s samp small span strong sub sup u var abbr'.split(' '));
const VOID = new Set(['br', 'img', 'wbr']);
const OPEN = /^<([a-z]+[0-9]?)((?: [a-z][a-z0-9-]*="(?:[^"<>&\0\r\u00A0]|&(?:amp|quot);)*")*)>$/;
const ATTRIBUTE = / ([a-z][a-z0-9-]*)="[^"]*"/g;
type Tag = { name: string; kind: 'open' | 'close' | 'void' };

function readTag(tag: string): Tag | null {
  if (tag.charCodeAt(1) === 47) { const name = tag.slice(2, -1); return INLINE.has(name) ? { name, kind: 'close' } : null; }
  const m = OPEN.exec(tag); if (!m) return null;
  const kind = VOID.has(m[1]) ? 'void' : INLINE.has(m[1]) ? 'open' : null; if (!kind) return null;
  if (m[2]) { // 同名屬性只會留下第一個
    const names: string[] = []; ATTRIBUTE.lastIndex = 0;
    for (let a; (a = ATTRIBUTE.exec(m[2])); ) { if (names.includes(a[1])) return null; names.push(a[1]); }
  }
  return { name: m[1], kind };
}
/* 標籤本身就是鍵，判斷只看標籤文字。常見的標籤反覆出現（公式裡尤其多）。 */
const tags = new Map<string, Tag | null>();
function tagOf(tag: string): Tag | null {
  let known = tags.get(tag);
  if (known === undefined) {
    known = readTag(tag);
    if (tag.length < 80) { if (tags.size >= 4096) tags.clear(); tags.set(tag, known); }
  }
  return known;
}

/* 公式的內文很長而且常重複，每一種只看一次。鍵是完整內文，判斷也只看內文。 */
const formulas = new Map<string, boolean>();
function skipFormula(html: string, at: number): number {
  for (const inner of recentFormulas) {
    if (!html.startsWith(inner, at)) continue;
    let safe = formulas.get(inner);
    if (safe === undefined) { safe = scan(inner, false); if (formulas.size >= 1024) formulas.clear(); formulas.set(inner, safe); }
    return safe ? at + inner.length : at;
  }
  return at;
}

function scan(html: string, links: boolean): boolean {
  const open: string[] = [];
  for (let at = 0; ; ) {
    const lt = html.indexOf('<', at), text = lt < 0 ? html.slice(at) : html.slice(at, lt);
    if (text && (TEXT_CHANGES.test(text) || (links && LINK.test(text)))) return false;
    if (lt < 0) return !open.length;
    const end = html.indexOf('>', lt) + 1; if (!end) return false;
    const tag = tagOf(html.slice(lt, end)); if (!tag) return false;
    at = end;
    if (tag.kind === 'open') {
      if (open.length > 100 || (tag.name === 'a' && open.includes('a'))) return false;
      open.push(tag.name);
      if (html.startsWith('<span class="mjx', lt)) at = skipFormula(html, at);
    } else if (tag.kind === 'close' && open.pop() !== tag.name) return false;
  }
}

/** 這段原文畫出來的文字會不會有網址。跳脫、實體、標籤與註解都可能把分開的字拼成網址，有這些符號就回答可能。 */
export function mayHoldLink(raw: string): boolean { return /[\\&<@]|:\/\/|www\./i.test(raw); }
/** 解析再寫回會一字不差，而且裡面沒有要變成連結的網址。
    links 為 false 表示呼叫的人已經從原文確定不可能有網址。 */
export function survivesParsing(html: string, links = true): boolean {
  const same = scan(html, links && MAY_LINK.test(html));
  recentFormulas.length = 0;
  return same;
}
