/* 左右對齊的中文段落，不要一行很鬆、下一行又很密。

   後面接著斷不開的東西（網址、路徑、程式名稱、長英文字）而這一行放不下時，瀏覽器會把整串推到下一行，
   剩下的空位全部攤在這一行的字與字之間，看起來就像每個字中間都空了一格。這裡只處理這種行，其餘完全不碰：
     1. 接下來的是網址、路徑或程式名稱：讓它可以在 / \ _ . - 等符號後面斷開，前半段留在這一行。
     2. 否則把空位分給前面幾行：前面各行少放一兩個字，往下挪，每一行只多一點點。行數不變，所以不影響換頁。
     3. 前面沒有行可以分（段落第一行）又太鬆：這一行靠左排，不撐開。

   挪字的做法是把要一起下去的幾個字包成不可斷開的一小段，換行仍由瀏覽器做，所以列印與每種瀏覽器結果都一樣。
   插進去的東西都有 data-even，只在畫面上，不影響原文；段落內容一變就整段重畫，跟著消失。 */
import { editor, inPaperMode } from '../core/state.ts';

/** 中文字之間多撐開幾分之幾個字：低於 FINE 看不出來，不處理；超過 LIMIT 就寧可不對齊（實驗室 LaTeX 模板的上限也約是這個數）。 */
const FINE = 0.045, LIMIT = 0.12;
/** 最多請前面幾行幫忙。 */
const HELPERS = 7;
/** 斷不開的一串至少這麼長，才值得從中間斷開。 */
const LONG = 10;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const WIDE = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const RUNS = new RegExp(WIDE.source + '+|\\s|[^\\s' + WIDE.source.slice(1) + '+', 'g');
const ATOMIC = '.mjx,.mjx-bd,.math-error,img,svg,input';
/** 這些裡面本來就不能斷，或不是靠左右對齊排的。 */
const FIXED = '.twthesis-cite,.twthesis-cap,.twthesis-ref,.twthesis-keywords';

/** 一個字，或一個不可拆的東西（公式）。 */
interface Atom { node: Text | null; at: number; char: string; left: number; right: number; y: number; line: number; free: boolean }
interface Line { from: number; to: number; right: number; forced: boolean }
type Change = { kind: 'keep'; node: Text; from: number; to: number } | { kind: 'may'; node: Text; at: number } | { kind: 'end'; node: Text; at: number };

const hosts = (block: Element): HTMLElement[] => [...block.querySelectorAll<HTMLElement>('p.md-p,li')].filter((el) =>
  !el.matches(FIXED) && !el.querySelector('p,ul,ol,pre,table,img,.mjx-bd,.md-math-block') && WIDE.test(el.textContent ?? '') && !el.closest('td,th,figcaption,.twthesis-titlepage,.twthesis-titlebackpage,.twthesis2-approvalpage'));   // 其餘內文都是左右對齊的；這時已經改成靠左在量，不能看 text-align

/** 拿掉上次插進去的東西：相鄰的文字併回一段，一次換好，不逐個拆。 */
export function clearEven(blocks: Iterable<Element>): void {
  for (const block of blocks) {
    const added = block.querySelectorAll('[data-even]');
    for (const el of added) {
      if (!el.parentElement || el.parentElement.closest('[data-even]') || !block.contains(el)) continue;   // 已經併掉，或包在外層的那一個裡面
      const mine = (node: Node | null): node is ChildNode => node instanceof Text || (node instanceof HTMLElement && 'even' in node.dataset);
      const parent = el.parentElement!;
      if ([...parent.childNodes].every(mine)) { parent.textContent = parent.textContent; continue; }   // 整段都是文字：一次換掉最快
      let first: ChildNode = el; while (mine(first.previousSibling)) first = first.previousSibling;
      const run: ChildNode[] = [first]; for (let next = first.nextSibling; mine(next); next = next.nextSibling) run.push(next);
      const text = run.map((node) => node.textContent).join('');
      if (first instanceof Text) { first.data = text; run.shift(); } else if (text) first.before(text);
      for (const node of run) node.remove();
    }
  }
}

/** 逐字量。量的時候整份是靠左排的，字距就是自然的字距。 */
function read(host: HTMLElement): { atoms: Atom[]; lines: Line[]; size: number; edge: number } {
  const atoms: Atom[] = [], lines: Line[] = [], range = document.createRange(), size = parseFloat(getComputedStyle(host).fontSize), box = host.getBoundingClientRect(), css = getComputedStyle(host);
  const edge = box.right - (parseFloat(css.paddingRight) || 0);
  let y = -Infinity, forced = false;
  const add = (atom: Omit<Atom, 'line' | 'y'>, rect: DOMRect) => {
    const middle = (rect.top + rect.bottom) / 2, last = lines.at(-1);
    if (!last || forced || (middle > y + size * 0.7 && rect.left < last.right - size)) { if (last && forced) last.forced = true; lines.push({ from: atoms.length, to: 0, right: 0, forced: false }); y = middle; forced = false; }
    const line = lines.at(-1)!; line.to = atoms.length + 1; if (atom.char.trim()) line.right = Math.max(line.right, atom.right);
    atoms.push({ ...atom, y: middle, line: lines.length - 1 });
  };
  const walk = (node: Node, free: boolean) => {
    for (const child of node.childNodes) {
      if (child instanceof Text) {
        /* 一次量一串，比逐字量快十倍：全形字每個一樣寬，同一行的短英文字不會從中間斷開。其餘才逐字量。 */
        for (const m of child.data.matchAll(RUNS)) {
          const from = m.index, to = from + m[0].length, wide = WIDE.test(m[0]);
          range.setStart(child, from); range.setEnd(child, to);
          const parts = [...range.getClientRects()].filter((r) => r.width > 0), counts = wide ? parts.map((r) => Math.round(r.width / size)) : [to - from];
          if (parts.length && (wide || (parts.length === 1 && to - from < LONG)) && counts.reduce((a, b) => a + b, 0) === to - from && parts.every((r, k) => !wide || Math.abs(r.width / counts[k] - size) < 0.1)) {
            let i = from;
            parts.forEach((r, k) => { const each = r.width / counts[k]; for (let n = 0; n < counts[k]; n++, i++) add({ node: child, at: i, char: child.data[i], left: r.left + n * each, right: r.left + (n + 1) * each, free }, r); });
            continue;
          }
          for (let i = from; i < to; i++) {
            if (child.data[i] === '\n') continue;
            range.setStart(child, i); range.setEnd(child, i + 1);
            const rect = range.getClientRects()[0];
            if (rect) add({ node: child, at: i, char: child.data[i], left: rect.left, right: rect.right, free }, rect);
          }
        }
      } else if (child instanceof Element) {
        if (child.tagName === 'BR') { forced = true; continue; }
        const rect = child.matches(ATOMIC) ? child.getClientRects()[0] : null;
        if (rect) add({ node: null, at: 0, char: '\ufffc', left: rect.left, right: rect.right, free: false }, rect);
        else if (!child.matches(ATOMIC)) walk(child, free && !child.matches(FIXED));
      }
    }
  };
  walk(host, true);
  return { atoms, lines, size, edge };
}

/** 從 at 開始斷不開的一串英數字，回傳可以斷的位置（在這個字之前斷）。 */
function seams(atoms: Atom[], at: number): number[] {
  const { node } = atoms[at]; if (!node || !atoms[at].free) return [];
  let end = at; while (end < atoms.length && atoms[end].node === node && /[!-~]/.test(atoms[end].char)) end++;
  const word = atoms.slice(at, end).map((a) => a.char).join('');
  if (word.length < LONG || !/[/\\_.\-?=&:%#@]/.test(word)) return [];
  const out: number[] = [];
  for (let i = 3; i <= word.length - 3; i++) if (/[/\\_.\-?=&:%#@,]/.test(word[i - 1]) && !/[/\\_.\-?=&:%#@,]/.test(word[i]) && !/^\W*[a-z]+:$/i.test(word.slice(0, i))) out.push(at + i);
  return out;
}

/** 看一段，決定要改什麼。回傳 again 表示後面的行會跟著變，套用之後要再看一次。 */
function plan(host: HTMLElement): { changes: Change[]; again: boolean } {
  const { atoms, lines, size, edge } = read(host), changes: Change[] = [];
  if (lines.length < 2) return { changes, again: false };
  /* 每個字往後佔多寬、後面能不能撐開，先加總好。 */
  const x = [0], gaps = [0];
  atoms.forEach((a, i) => {
    const next = atoms[i + 1], same = next && next.line === a.line, space = !a.char.trim();
    const wide = same ? next.left - a.left : space ? size / 4 : a.right - a.left;
    x.push(x[i] + (a.node ? wide : Math.round(wide)));   // 公式的寬度各瀏覽器差得比較多，取整到像素；文字幾乎沒有差別
    gaps.push(gaps[i] + (next && (space || WIDE.test(a.char) || WIDE.test(next.char)) && next.char.trim() ? 1 : 0));
  });
  const first = atoms[0].left - host.getBoundingClientRect().left - (parseFloat(getComputedStyle(host).paddingLeft) || 0);
  const width = Math.round((edge - host.getBoundingClientRect().left - (parseFloat(getComputedStyle(host).paddingLeft) || 0)) * 8) / 8;
  const room = (line: number, from: number, to: number) => { // 這一行放 from 到 to（不含）之後剩多寬
    while (to > from && !atoms[to - 1].char.trim()) to--;
    return width - (line === 0 || lines[line - 1].forced ? Math.round(first * 8) / 8 * +(line === 0) : 0) - (x[to] - x[from]);
  };
  const loose = (line: number, from: number, to: number) => { const n = gaps[Math.max(from, to - 1)] - gaps[from]; return n > 0 ? Math.round(room(line, from, to) / n / size * 1000) / 1000 : 0; };
  let floor = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].forced) { floor = i + 1; continue; }
    const start = lines[i + 1].from, stretch = loose(i, lines[i].from, start);
    if (stretch <= FINE || atoms.slice(lines[i].from, start).filter((a) => HAN.test(a.char)).length < 5) continue;
    const cuts = seams(atoms, start), left = room(i, lines[i].from, start);
    if (cuts.length && x[cuts[0]] - x[start] <= left) {   // 網址、路徑：從中間斷開
      for (const cut of cuts) changes.push({ kind: 'may', node: atoms[cut].node!, at: atoms[cut].at });
      return { changes, again: true };
    }
    /* 從最近的行開始，請愈來愈多行幫忙，直到每一行都看不出來 */
    let best: { worst: number; cuts: number[] } = { worst: stretch, cuts: [] };
    for (let from = i - 1; from >= floor && i - from <= HELPERS && best.worst > FINE; from--) {
      const got = share(from, i); if (got && got.worst < best.worst - 0.004) best = got;
    }
    best.cuts.forEach((cut, k) => { const old = lines[i - best.cuts.length + 1 + k].from; if (cut < old) changes.push({ kind: 'keep', node: atoms[cut].node!, from: atoms[cut].at, to: atoms[old].at + 1 }); });
    if (best.worst > LIMIT) { // 還是太鬆：最後這一行靠左
      const tail = atoms[start - 1]; if (tail.node && tail.free) changes.push({ kind: 'end', node: tail.node, at: tail.at + 1 });
    }
    floor = i + 1;
  }
  return { changes, again: false };

  /** 第 from 到 last 行重新分配：行數不變、最後一行的結尾不變，找出各行鬆緊最平均的斷點。
      差不多好的時候一律選離原來最近的，各瀏覽器才會選到同一個。 */
  function share(from: number, last: number): { worst: number; cuts: number[] } | null {
    let states = new Map<number, { cost: number; worst: number; cuts: number[] }>([[lines[from].from, { cost: 0, worst: 0, cuts: [] }]]);
    for (let line = from; line <= last; line++) {
      const next = new Map<number, { cost: number; worst: number; cuts: number[] }>(), end = lines[line + 1].from;
      const ends = line === last ? [end] : options(end);
      for (const [start, state] of states) for (const to of ends) {
        if (to <= start + 5 || room(line, start, to) < 0) continue;
        const s = loose(line, start, to), cost = state.cost + Math.round(s * s * 1e5), had = next.get(to);
        if (!had || cost < had.cost * 0.97 - 2) next.set(to, { cost, worst: Math.max(state.worst, s), cuts: line === last ? state.cuts : [...state.cuts, to] });
      }
      states = next; if (!states.size) return null;
    }
    return [...states.values()][0] ?? null;
  }
  /** 原本在 end 換行，可以提早到哪些地方：兩個中文字之間，或空格之後，而且和原本的換行處在同一段文字裡。 */
  function options(end: number): number[] {
    const out = [end], { node, free } = atoms[end];
    if (!node || !free) return out;
    for (let k = end - 1; k > 0 && x[end] - x[k] < 14 * size && atoms[k].node === node; k--) {
      const before = atoms[k - 1].char, here = atoms[k].char;
      if ((HAN.test(before) && HAN.test(here)) || (!before.trim() && here.trim())) out.push(k);
    }
    return out;
  }
}

function apply(changes: Change[]): void {
  const marked = (tag: string, text = '') => { const el = document.createElement(tag); el.dataset.even = '1'; if (text) { el.style.whiteSpace = 'nowrap'; el.textContent = text; } return el; };
  const where = (c: Change) => (c.kind === 'keep' ? c.from : c.at), byNode = new Map<Text, Change[]>();
  for (const change of changes) byNode.set(change.node, [...byNode.get(change.node) ?? [], change]);
  for (const [node, list] of byNode) {   // 同一段文字的改動一次換好
    const parts: (Node | string)[] = []; let at = 0;
    for (const change of list.sort((a, b) => where(a) - where(b))) {
      if (where(change) < at) continue;
      if (where(change) > at) parts.push(node.data.slice(at, where(change)));
      if (change.kind === 'keep') { parts.push(marked('span', node.data.slice(change.from, change.to))); at = change.to; }
      else { parts.push(marked(change.kind === 'may' ? 'wbr' : 'br')); at = change.at; }
    }
    node.replaceWith(...parts, ...(at < node.data.length ? [node.data.slice(at)] : []));
  }
}

/* ---------- 記住結果 ----------
   同一段文字、同一個條件，結果必然相同。電子版和紙本版的版心寬度不同，來回切換時各用各的結果，不必重量。 */
interface Mark { kind: Change['kind']; from: number; to: number }
interface Known { text: string; at: Map<string, Mark[]> }
const known = new WeakMap<HTMLElement, Known>();
const recall = (host: HTMLElement, now: string): Mark[] | undefined => { const k = known.get(host); return k && k.text === host.textContent ? k.at.get(now) : undefined; };
function remember(host: HTMLElement, now: string): void {
  const marks: Mark[] = []; let at = 0;
  const walk = (node: Node) => { for (const child of node.childNodes) {
    if (child instanceof Text) { at += child.length; continue; }
    const from = at, even = child instanceof HTMLElement && 'even' in child.dataset; walk(child);
    if (even && !(child as HTMLElement).style.letterSpacing) marks.push({ kind: child.nodeName === 'WBR' ? 'may' : child.nodeName === 'BR' ? 'end' : 'keep', from, to: at });
  } };
  walk(host);
  const text = host.textContent!, old = known.get(host);
  if (old?.text === text) old.at.set(now, marks); else known.set(host, { text, at: new Map([[now, marks]]) });
}
function replay(host: HTMLElement, marks: Mark[]): void {
  if (!marks.length) return;
  const changes: Change[] = [], walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT); let node = walker.nextNode() as Text | null, start = 0;
  for (const { kind, from, to } of marks) {
    while (node && (kind === 'end' ? start + node.length < from : start + node.length <= from)) { start += node.length; node = walker.nextNode() as Text | null; }
    if (!node) return;
    changes.push(kind === 'keep' ? { kind, node, from: from - start, to: to - start } : { kind, node, at: from - start });
  }
  apply(changes);
}

/** 剛重畫過的幾段：還原、再整理。 */
export function evenAgain(blocks: Iterable<Element>): void { settleText(blocks); alignLeft(true); evenLines(); alignLeft(false); }

/** 靠左排的時候，有沒有哪一行右邊空出太多。先用整行的外框粗看，絕大多數段落到這裡就結束。 */
function suspicious(host: HTMLElement): boolean {
  const css = getComputedStyle(host), edge = host.getBoundingClientRect().right - (parseFloat(css.paddingRight) || 0), size = parseFloat(css.fontSize), range = document.createRange();
  if (host.getBoundingClientRect().height < parseFloat(css.lineHeight) * 1.5) return false;
  range.selectNodeContents(host);
  const rows: { y: number; right: number }[] = [];
  for (const r of range.getClientRects()) {
    const y = (r.top + r.bottom) / 2, row = rows.at(-1);
    if (row && Math.abs(row.y - y) < size * 0.8) row.right = Math.max(row.right, r.right); else rows.push({ y, right: r.right });
  }
  return rows.slice(0, -1).some((row) => edge - row.right > size * 1.5);   // 只差一個字放不下是正常的；要空出一個半字以上才會看得出來
}

/** 電腦的楷體沒有粗體時，瀏覽器會自己加粗。Chrome 不改字寬，Safari 27 每個字多出約 1/36，換行就不同。
    用現在的字型量一次，回傳每個字多出幾分之幾；瀏覽器哪天改掉了，量到的就是 0，什麼都不做。 */
let extra = 0, measuredFont = '';
function widened(): number {
  const font = getComputedStyle(editor).fontFamily;
  if (measuredFont === font) return extra;                 // 換了字型才重量
  measuredFont = font;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:36px;font-weight:700;letter-spacing:0';
  probe.textContent = '論文'.repeat(10);
  editor.append(probe);
  extra = Math.max(0, probe.getBoundingClientRect().width / 20 / 36 - 1);
  probe.remove();
  return (extra = extra < 0.002 || extra > 0.1 ? 0 : extra);
}
/** 把多出來的寬度扣回去：只包住粗體裡的中文，英文有真正的粗體，不必處理。 */
function narrowBold(blocks: Element[]): void {
  const more = widened(); if (!more) return;
  for (const block of blocks) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), runs: [Text, number, number][] = [];
    for (let node; (node = walker.nextNode() as Text | null);) {
      if (!HAN.test(node.data) || node.parentElement!.closest('.katex,svg') || +getComputedStyle(node.parentElement!).fontWeight < 600) continue;
      for (const m of node.data.matchAll(new RegExp(WIDE.source + '+', 'g'))) runs.push([node, m.index, m.index + m[0].length]);
    }
    for (const [node, from, to] of runs.reverse()) {
      const span = document.createElement('span'), range = document.createRange();
      span.dataset.even = '1'; span.style.letterSpacing = `${-more}em`;
      range.setStart(node, from); range.setEnd(node, to); range.surroundContents(span);
    }
  }
}

const applies = (): boolean => inPaperMode() && !document.body.classList.contains('twthesis-en-thesis') && !document.body.classList.contains('revtex-thesis');
/* 整理過的段落記著當時的條件。條件沒變、段落也沒重畫過（重畫會換掉裡面的元素），就完全不必動。
   版心寬度由頁面種類決定，不去問畫面：一問，瀏覽器就得先把還沒整理好的整份排一次。 */
const done = new WeakMap<Element, string>();
const condition = (): string => [document.body.classList.contains('twthesis-print'), getComputedStyle(editor).getPropertyValue('--twthesis-font'), editor.getAttribute('style')?.replace(/(?:min-height|top)\s*:[^;]*;?/g, ''), document.body.className.replace(/\b(?:dirty|findopen|findrep|twthesis-print|twthesis-digital-\w+|papernum)\b/g, ''), [...document.fonts].filter((f) => f.status === 'loaded').length].join('|');
/** 這一次要整理的段落；三個步驟（settleText、alignLeft、evenLines）共用。 */
let work: { blocks: Element[]; hosts: HTMLElement[]; now: string } = { blocks: [], hosts: [], now: '' }, aligned: HTMLElement[] = [];

/** 還原成剛畫好的樣子，並扣掉 Safari 多出來的字寬。表格要在這之後才量欄寬。blocks 是 null 就是全部。 */
export function settleText(blocks: Iterable<Element> | null): void {
  work = { blocks: [], hosts: [], now: '' };
  if (!inPaperMode()) return;
  const now = condition(), all = [...(blocks ?? editor.children)].filter((el) => !el.firstElementChild || done.get(el.firstElementChild) !== now);
  clearEven(all);
  if (!applies()) return;
  narrowBold(all);
  work = { blocks: all, hosts: all.flatMap(hosts), now };
}
/** 先改成靠左排（樣式見 01-app.css）。量自然的字距要在這個狀態下；早一點改，表格、圖片就在同一次排版裡一起量，不必多排一次。
    只改還沒量過的段落；全部都量過就不必改。 */
export function alignLeft(on: boolean): void {
  if (on) {
    const rest = new Set(work.hosts.filter((host) => !recall(host, work.now)).map((host) => host.closest<HTMLElement>('.block') ?? host));
    aligned = rest.size * 4 > editor.children.length ? [editor] : [...rest];
  }
  for (const el of aligned) if (on) el.dataset.measuring = 'left'; else delete el.dataset.measuring;
  if (!on) aligned = [];
}
/** 整理這些段落。先呼叫過 settleText 和 alignLeft，而且段落目前沒有被切開或推移。 */
export function evenLines(now = work.now): void {
  for (const el of work.blocks) if (el.firstElementChild) done.set(el.firstElementChild, now);
  const fresh = work.hosts.filter((host) => { const marks = recall(host, now); if (marks) replay(host, marks); return !marks; });
  let list = fresh.filter(suspicious);
  for (let round = 0; list.length && round < 8; round++) { // 只有從中間斷開網址之後，下面的行跟著變，才需要再看一次
    const plans = list.map((host) => ({ host, ...plan(host) }));
    for (const { changes } of plans) apply(changes);
    list = plans.filter((p) => p.again).map((p) => p.host);
  }
  for (const host of fresh) remember(host, now);
}
