/* 參照定義（[名稱]: 網址）散在全文，任何一段都可能用到。這裡記住「哪幾段含有定義」，
   文件改了只重看改到的那幾段，不必每畫一段就把全文搜尋一次。 */
import { blocks } from '../core/state.ts';

/** 目前文件裡可能含有定義的段落，以及由它們整理出來的兩張對照表（要用到才整理）。 */
interface References { sources: { at: number; raw: string }[]; canonical: Map<string, any> | null; quoted: Map<string, any> | null }

/* 快取的鍵是「每一段的內容」：blocks[i] 會被原地改寫，陣列也會整個換掉，所以每次都逐段核對，
   不看陣列身分。同一個字串只比指標，八千段約十微秒。表格只由 sources 的文字決定，
   與設定、語言、主題無關；sources 一變就丟掉重做。 */
let known: string[] = [];
let references: References = { sources: [], canonical: null, quoted: null };

export function currentReferences(): References {
  const now = blocks || [], n = now.length, m = known.length, least = Math.min(n, m);
  let head = 0; while (head < least && now[head] === known[head]) head++;
  if (head === n && n === m) return references;
  let tail = 0; while (tail < least - head && now[n - 1 - tail] === known[m - 1 - tail]) tail++;
  const before = references.sources.filter((s) => s.at < head), inside = [];
  const after = references.sources.filter((s) => s.at >= m - tail).map((s) => ({ at: s.at + n - m, raw: s.raw }));
  const removed = references.sources.length - before.length - after.length;
  for (let i = head; i < n - tail; i++) { const raw = now[i]; if (raw != null && String(raw).includes(']:')) inside.push({ at: i, raw: String(raw) }); }
  if (n === m) for (let i = head; i < n - tail; i++) known[i] = now[i]; else known = now.slice();
  const same = !removed && !inside.length;
  references = { sources: [...before, ...inside, ...after], canonical: same ? references.canonical : null, quoted: same ? references.quoted : null };
  return references;
}

/* ---------- 文件掛載 / 序列化 ---------- */
/* 連續畫很多段時，這段同步工作中 blocks 不會變，核對一次就好。工作結束立即丟棄。 */
export let referencePass: References | null = null;
export function withReferencePass(work){
  if(referencePass)return work();
  referencePass=currentReferences();
  try{return work();}finally{referencePass=null;}
}
