/* 原稿改過之後，原本的某個位置現在在哪裡。各段的文字當成名單比，只看前後相同的部分，不需要知道中間做了什麼。 */
export interface Point { i: number; off: number }

export function followPoint(before: readonly string[], after: readonly string[], i: number, off: number): Point {
  const least = Math.min(before.length, after.length);
  let head = 0, tail = 0;
  while (head < least && before[head] === after[head]) head++;
  if (i < head) return { i, off };
  while (tail < least - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  if (i >= before.length - tail) return { i: i + after.length - before.length, off };
  if (head === after.length - tail && head) return { i: head - 1, off: after[head - 1].length };   // 那幾段整個刪掉了：前一段的最後面
  /* 就在改過的那幾段裡：接起來逐字比。改動前面的字不動，後面的跟著移，正好在改掉的字裡就放到改完的地方後面 */
  const old = before.slice(head, before.length - tail), a = old.join('\n'), b = after.slice(head, after.length - tail).join('\n');
  let at = off, same = 0, end = 0;
  for (let k = 0; k < i - head; k++) at += old[k].length + 1;
  while (same < a.length && a[same] === b[same]) same++;
  while (end < Math.min(a.length, b.length) - same && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  if (at > same) at = at >= a.length - end ? at + b.length - a.length : b.length - end;
  let k = Math.min(head, after.length - 1);
  while (k < after.length - tail - 1 && at > after[k].length) at -= after[k++].length + 1;
  return { i: k, off: Math.min(at, after[k].length) };
}
/** 兩個位置之間的原稿。 */
export const textBetween = (list: readonly string[], a: Point, b: Point): string =>
  (a.i === b.i ? list[a.i].slice(a.off, b.off) : [list[a.i].slice(a.off), ...list.slice(a.i + 1, b.i), list[b.i].slice(0, b.off)].join('\n'));
