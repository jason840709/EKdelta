/* 全文 → 段落清單。結果和 splitToBlocks(text) 完全相同，但記得上一次的全文與結果，只重切有改到的附近。

   能這樣做，是因為一塊的範圍只由它開頭那一行和後面的文字決定，而且往後看的距離有限：
   最多兩行，縮排程式碼則看到下一個有字的行。所以改動前三行（其中要有一行有字）以前的塊不受影響，
   改動之後只要切點又對上舊的切點，後面也就相同。
   縮排的「- 項目」另外要看前面是不是清單（listStateAt），開頭和接回去的地方都要核對。
   往後看沒有距離限制的只有三種：找不到收尾的 $$、檔頭的 ---、沒收尾的圍欄。前兩種遇到可疑情形就整份重切；
   圍欄會一路切到視窗底，切點自然對不上。 */
import { listStateAt, splitToBlocks } from '../markdown/block-split.ts';
import { llSameEnd, llSameStart } from './lossless-core.ts';

/** 上一次的全文與結果。鍵是全文本身，內容不同就重新比對，所以沒有過期的問題。 */
let splitKnown = { text: '', blocks: [''] };

const splitLineCount = (block: string) => { let n = 1; for (let at = block.indexOf('\n'); at >= 0; at = block.indexOf('\n', at + 1)) n++; return n; };
/** 第一行是 ---：只有在檔頭才可能是檔頭設定，要看後文有沒有收尾 */
const opensMeta = (block: string) => /^[^\S\n]*---[^\S\n]*(?:\n|$)/.test(block);
const closedMeta = (block: string) => splitLineCount(block) > 2 && /\n\s*(?:---|\.\.\.)\s*$/.test(block);
/** 開頭是 $$ 卻沒有收尾，被當成一般文字的那種 */
const waitingMath = (block: string) => /^\s*\$\$/.test(block) && !block.includes('\n');

/** 從很長的文字切出來的一小段，瀏覽器可能只記「在整份的哪裡」，整份就一直佔著記憶體。重新拼過就和整份無關。 */
export const detached = (text: string): string => (text.length > 12 ? (' ' + text).slice(1) : text);

export function blocksOf(text: string): string[] {
  if (text !== splitKnown.text) splitKnown = { text, blocks: splitNear(splitKnown.text, splitKnown.blocks, text) ?? splitToBlocks(text) };
  return splitKnown.blocks.slice();
}

function splitNear(before: string, old: string[], after: string): string[] | null {
  if (opensMeta(old[0]) && !closedMeta(old[0])) return null; // 改動可能帶進它的收尾
  const same = llSameStart(before, after, 0, before.length, 0, after.length);
  const tail = llSameEnd(before, after, same, before.length, same, after.length), shift = after.length - before.length;
  const starts = new Array<number>(old.length);
  let at = 0, first = 0;
  for (let i = 0; i < old.length; i++) { starts[i] = at; if (at <= same) first = i; at += old[i].length + 1; }
  let lines = 0, words = false;
  while (first > 0 && (lines < 3 || !words || opensMeta(old[first]))) { const block = old[--first]; lines += splitLineCount(block); words ||= !!block.trim(); }
  const from = starts[first];
  const lineEnd = after.indexOf('\n', after.length - tail);
  if (after.slice(from, lineEnd < 0 ? after.length : lineEnd).includes('$$') && old.slice(0, first).some(waitingMath)) return null; // 前面的 $$ 可能因此收尾

  let resume = first; // 第一個完全落在相同結尾裡的舊切點
  while (resume < old.length && starts[resume] <= before.length - tail) resume++;
  for (const reach of [6, 60]) {
    let stop = resume;
    for (let seen = 0, filled = false; stop < old.length && (seen < reach || !filled); stop++) { seen += splitLineCount(old[stop]); filled ||= !!old[stop].trim(); }
    const atEnd = stop === old.length, end = atEnd ? after.length : starts[stop] + shift - 1;
    const part = splitToBlocks(detached(after.slice(from, end)), listStateAt(old, first));
    if (!atEnd && after.includes('$$', end) && part.some(waitingMath)) return null;
    if (!first && !atEnd && opensMeta(part[0]) && !closedMeta(part[0])) return null; // 收尾可能在視窗之外
    if (atEnd) return old.slice(0, first).concat(part);
    // 對上舊切點，而且到視窗底至少還有三行、其中一行有字，前面各塊往後看的部分才都在視窗裡
    const cuts = new Map<number, number>();
    for (let i = 0, pos = from; i < part.length; i++) { cuts.set(pos - shift, i); pos += part[i].length + 1; }
    let left = 0, filled = false;
    for (let i = stop - 1; i >= resume; i--) {
      left += splitLineCount(old[i]); filled ||= !!old[i].trim();
      if (left >= 3 && filled && cuts.has(starts[i])) {
        const next = old.slice(0, first).concat(part.slice(0, cuts.get(starts[i])));
        /* 是不是在清單裡也要和以前一樣，否則後面縮排的項目要重切 */
        const was = listStateAt(old, i), now = listStateAt(next, next.length);
        return was.list === now.list && was.blank === now.blank ? next.concat(old.slice(i)) : null;
      }
    }
  }
  return null;
}
