/* 字數統計。

   規則是十幾個依序套用的取代，其中 ```、$$、註解、連結可以跨很多段，所以不能逐段各算各的。
   做法：把全文切成一組一組（每組約兩千字），組內做完每一步都確認「沒有開了頭、卻要到組外才收尾的記號」。
   每組都這樣自成一體時，整份的結果就等於各組相加；不成立就併入後面的段落再試，最多併到文件結尾，
   那就是整份一起算。改一段只重算那一組。
   tests/unit/word-count.test.mjs 用隨機編輯逐一和整份計算比對。 */

interface CountStep {
  find: RegExp;
  put: any;
  /** 套用前：有沒有哪個開頭會一路吃到組外 */
  before?: (text: string) => boolean;
  /** 套用後：有沒有剩下只開不收的記號 */
  after?: string;
}
/* 最後一個 [ 之後沒有 ]，或最後一個 ]( 之後沒有 )，就可能和組外的文字配成連結。 */
const countBracketOpen = (s: string) => s.indexOf(']', s.lastIndexOf('[')) < 0 && s.includes('[') || s.includes('](') && s.indexOf(')', s.lastIndexOf('](')) < 0;
const COUNT_STEPS: CountStep[] = [
  { find: /```[\s\S]*?```/g, put: (m: string) => m.replace(/```.*$/gm, ''), after: '```' },
  { find: /\$\$[\s\S]*?\$\$/g, put: ' ', after: '$$' },
  { find: /\$[^$\n]{1,300}?\$/g, put: ' ' },
  { find: /<!--[\s\S]*?-->/g, put: '', after: '<!--' },
  { find: /<\/?[a-zA-Z][^<>\n]*>/g, put: '' },
  { find: /!\[[^\]]*\]\([^)]*\)/g, put: '', before: countBracketOpen },
  { find: /\[([^\]]*)\]\([^)]*\)/g, put: '$1', before: countBracketOpen },
  /* 這幾條的 \s+ 會吃掉後面的空行；一路吃到組尾就表示還可能往下吃 */
  { find: /^#{1,6}\s+/gm, put: '', before: (s) => /^#{1,6}\s+(?![\s\S])/m.test(s) },
  { find: /^>\s?/gm, put: '' },
  { find: /^\s*[-*+]\s+(\[[ xX]\]\s+)?/gm, put: '', before: (s) => /^\s*[-*+]\s+(\[[ xX]\]\s+)?(?![\s\S])/m.test(s) },
  { find: /^\s*\d+\.\s+/gm, put: '', before: (s) => /^\s*\d+\.\s+(?![\s\S])/m.test(s) },
  { find: /[*_~=`|]/g, put: '' },
];
export function stripMD(md){
  for (const { find, put } of COUNT_STEPS) md = md.replace(find, put);
  return md;
}
/** 同 stripMD，但只要有記號可能延伸到這一組之外就回傳 null。 */
export function stripClosed(md: string): string | null {
  for (const { find, put, before, after } of COUNT_STEPS){
    if (before && before(md)) return null;
    md = md.replace(find, put);
    if (after && md.includes(after)) return null;
  }
  return md;
}
export function cntText(text){
  const s = String(text == null ? '' : text);
  const cjk = (s.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const words = (s.replace(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g,' ')
                     .match(/[A-Za-z0-9_'-]+/g) || []).length;
  return { n: cjk + words, chars: s.replace(/\s/g,'').length };
}

const COUNT_GROUP = 2000;
interface CountedGroup { size: number; n: number; chars: number }
/** 上一次統計的段落與分組。鍵就是段落內容本身：有任何一段不同，那一段所在的組就重算。 */
let countedBlocks: string[] = [], countedGroups: CountedGroup[] = [];

/** 和 cntText(stripMD(list.join('\n'))) 完全相同。會留著 list，呼叫後不可再改它。 */
export function countBlocks(list: string[]){
  const before = countedBlocks.length, now = list.length, least = Math.min(before, now);
  let head = 0, tail = 0;
  while (head < least && countedBlocks[head] === list[head]) head++;
  if (head !== before || head !== now){
    while (tail < least - head && countedBlocks[before - 1 - tail] === list[now - 1 - tail]) tail++;
    recountGroups(list, head, tail);
    countedBlocks = list;
  }
  const sum = { n: 0, chars: 0 };
  for (const g of countedGroups){ sum.n += g.n; sum.chars += g.chars; }
  return sum;
}
/** 只重算第 head 段到倒數第 tail 段之間碰到的組。最後一組後面沒有文字，不必自成一體，所以尾端有變時一起重算。 */
function recountGroups(list: string[], head: number, tail: number): void {
  let from = 0, start = 0;
  while (from < countedGroups.length - 1 && start + countedGroups[from].size <= head) start += countedGroups[from++].size;
  if (from && start === list.length) start -= countedGroups[--from].size;
  const keepFrom = countedBlocks.length - tail; // 舊的第 keepFrom 段起都沒變
  let to = from, end = start;
  while (to < countedGroups.length && (to === from || end < keepFrom)) end += countedGroups[to++].size;
  end += list.length - countedBlocks.length;
  const fresh: CountedGroup[] = [];
  let rest = 0;
  for (let i = start; i < end; i++) rest += list[i].length + 1;
  for (let at = start, want = 0; at < end;){ // want：上一次併得不夠，這次至少要這麼長
    let stop = at, length = 0;
    const enough = want || (rest < COUNT_GROUP * 2 ? Infinity : COUNT_GROUP); // 剩不到兩組就一次拿完，組才不會越切越碎
    while (stop < end && length < enough) length += list[stop++].length + 1;
    while (length < want && to < countedGroups.length){ // 併到後面的組，那一組也要重算
      for (let k = countedGroups[to++].size; k; k--) length += list[stop++].length + 1;
      rest = Math.max(rest, length); end = stop;
    }
    const whole = stop === list.length, text = list.slice(at, stop).join('\n') + (whole ? '' : '\n');
    const plain = whole ? stripMD(text) : stripClosed(text);
    if (plain === null){ want = length * 4; continue; }
    fresh.push({ size: stop - at, ...cntText(plain) });
    at = stop; want = 0; rest -= length;
  }
  countedGroups.splice(from, to - from, ...fresh);
}
