/* 復原紀錄裡的一份原稿。
   存的是各段文字的名單，不是接好的整份：沒改過的段落和前一步共用同一份字串，名單切成小塊，沒變的塊也共用。
   以前每一步都存整份，一百萬字的稿子改 120 次要多佔兩百多 MB；現在每一步只多佔改到的那一小塊。 */
const CHUNK = 256;

export class UndoText {
  readonly chunks: string[][];
  /** list：各段的文字。before：前一步，沒變的塊向它借。 */
  constructor(list: string[], before?: UndoText) {
    const old = before?.chunks ?? [], chunks: string[][] = [];
    const same = (chunk: string[], at: number) => { if (at < 0 || at + chunk.length > list.length) return false; for (let k = 0; k < chunk.length; k++) if (chunk[k] !== list[at + k]) return false; return true; };
    let head = 0, from = 0;
    while (head < old.length && same(old[head], from)) from += old[head++].length;
    let tail = old.length, to = list.length;
    for (; tail > head; tail--) {        // 從後面數回來；中間增刪過段落，後面的塊只是移了位置
      const { length } = old[tail - 1];
      if (to - length < from || !same(old[tail - 1], to - length)) break;
      to -= length;
    }
    for (let k = 0; k < head; k++) chunks.push(old[k]);
    for (let k = from; k < to; k += CHUNK) chunks.push(list.slice(k, Math.min(to, k + CHUNK)));
    for (let k = tail; k < old.length; k++) chunks.push(old[k]);
    this.chunks = chunks;
  }
  /** 文字是不是一樣。通常就是前一步，每一塊都是同一個，不必逐字比。 */
  equals(other: UndoText): boolean {
    if (this.chunks.length === other.chunks.length && this.chunks.every((chunk, k) => chunk === other.chunks[k])) return true;
    const a = this.chunks.flat(), b = other.chunks.flat();
    return a.length === b.length && a.every((text, k) => text === b[k]);
  }
  toString(): string { return this.chunks.flat().join('\n'); }
}
