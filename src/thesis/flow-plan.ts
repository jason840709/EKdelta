/* 先算好、一次寫入、再驗證。

   分頁規則每一步都要知道「前面推完之後，這一段在哪裡」。直接照做的話，每推一段就要請瀏覽器重排整份文件一次，
   200 頁就是六百多次。但推移的效果其實算得出來：上方加了多少空白，後面就整體下移多少。所以改成：
     1. 量一次每一段的自然間距與高度（整數單位，沒有誤差）。
     2. 規則照原樣跑一遍，位置用加法推算，只記下「要推多少、在哪一行切開」。
     3. 和畫面上現有的比，只改不一樣的段落，瀏覽器重排一次。
     4. 再量一次。每一段都和推算相同，就證明規則當時看到的數字和逐步重量一模一樣；
        不同的話，記住實際值再算一輪。幾輪都對不上就回傳 null，由呼叫端改用逐步重量的老方法。

   被推過或切開的段落，自然高度已經看不到了，要記住（Cell）。下面任何一種情況就作廢重量：
     - 版面條件變了（layoutKey：模式、寬度、設定、字型、縮放、語言…）或中間有一段時間沒在監看 → 全部作廢；
     - 這一段的內容、屬性、內嵌樣式、圖片載入有變，或前一段換人 → 這一段作廢；
     - 切開過的標題每次都作廢：章節號由樣式表計數，變了也看不到；
     - 這一段被推移，而前一段的狀況和量自然間距時不同 → 收回推移，重量間距（見 beside）；
     - 畫面上的間距或高度和上次分頁完的不同 → 這一段作廢（不管原因是什麼）。
   沒有被動過的段落不記任何東西，每次都直接量。 */
import { blocks, editor } from '../core/state.ts';
import { cp191RecordPaginationStruts } from '../editor/containers/view.ts';
import { acceptChanges, changedBlocks, inlineStyle, layoutKey, watchChanges } from '../layout/changes.ts';
import { breakContentsRows, twthesisInkBounds } from '../layout/geometry.ts';
import type { Entry } from '../layout/outline.ts';
import { type Flow, type Grid, flowing } from './flow.ts';
import { clearBlockFlow, clearPaperFlowArtifacts, clearPushes } from './page-flow.ts';
import { breakTableRows } from './repeated-headers.ts';
import { type Ruler, createRuler } from '../layout/ruler.ts';
import { relabelFits } from './table-fit.ts';
import { type LineAnchor, insertStruts, paperLineSplitHost, planLineBreaks, visualLines } from './split-tall.ts';

const ROUNDS = 8;

/** 段落裡的一行，座標相對於段落的自然上緣。位置用「從容器往下走第幾個子節點」記，切開再還原後仍然找得到。 */
interface Line { path: number[]; kind: LineAnchor['kind']; offset: number; top: number; bottom: number }
interface Row { el: HTMLElement; cells: HTMLElement[]; bases: number[] | null; height: number; top: number; bottom: number }

/** 一段要怎麼動。key 相同就代表畫面上的結果相同。 */
interface Plan {
  key: string;
  /** 段落上方的內距與累計推移量（寫進樣式與 data-ppush-px 的值）；沒推就是 0。 */
  padding: number; pushed: number;
  lines: { line: number; h: number }[];
  rows: { row: number; padding: number[]; pushed: number }[];
  /** 自己長高多少（單位）：推移、行間、列間。 */
  grown: number;
}

interface Cell {
  previous: Element | null;
  above: number; height: number;              // 自然狀態
  beside: string;                             // 量 above 的時候前一段的狀況，見 beside()
  /** 推移之後上邊距不再和前一段合併：與前一段的間距、留在自己裡面的邊距。 */
  gap: number; lead: number;
  base: number;                               // 原本的上內距（px）
  lines?: Line[] | null; rows?: Row[]; contents?: Row[];
  /** 在這幾行前面切開之後，實際會多出多少高度（切在公式或粗體旁，剩下的字偶爾會重新換行）。 */
  extra?: Map<string, number>;
  plan: Plan | null;
  aboveNow: number; heightNow: number;        // 分頁完成後畫面上的值
}

/** 推算不適用：巢狀表格、合併儲存格、浮動的東西伸進下一段，或量到的和推算始終對不上。 */
class Unplannable extends Error {}

let cells = new Map<Element, Cell>();
let known = '';        // 上次分頁時的版面條件
let session = -1;      // 上次分頁時的監看編號
/** 上次分頁完，有記錄的段落與有表格的段落的內嵌樣式。 */
let styles = new Map<Element, string>();

/** 給測試與診斷看的：上一次分頁怎麼做的。 */
export const lastPagination = { planned: false, rounds: 0, measured: 0, written: 0, reason: '' };

function forgetPlan(): void { cells.clear(); known = ''; }

const fresh = (previous: Element | null, beside: string, above: number, height: number): Cell =>
  ({ previous, beside, above, height, gap: NaN, lead: 0, base: NaN, plan: null, aboveNow: above, heightNow: height });

/** 還原需要重量的段落，回傳它們；全部重來時回傳 null。 */
function release(grid: Grid, ruler: Ruler): Element[] | null {
  const now = watchChanges(), key = [layoutKey(), grid.USABLE].join('|'), changed = changedBlocks();
  const all = now !== session || key !== known || !changed;
  session = now; known = key;
  if (all) {
    cells.clear();
    clearPaperFlowArtifacts();
    clearPushes();
    editor.style.minHeight = '';
    return null;
  }
  const stale = new Set([...changed].filter((el) => el.parentElement === editor));
  for (const [el, style] of styles) if (el.parentElement === editor && inlineStyle(el) !== style) stale.add(el);
  /* 章節號是樣式表的計數器產生的：前面增刪一章，後面的標題沒有任何變動，字卻變寬變窄，換行位置跟著移。 */
  for (const [el, cell] of cells) if (cell.lines && el.parentElement === editor && el.querySelector('h1,h2,h3')) stale.add(el);
  for (const el of stale) { cells.delete(el); clearBlockFlow(el as HTMLElement); }
  return [...stale];
}

/** 上方有了內距，邊距就不再和前一段合併，間距會改變。 */
const separated = (cell: Cell, plan: Plan, ruler: Ruler): boolean => !!ruler.length(plan.padding) && !ruler.length(cell.base);
const gapOf = (cell: Cell, plan: Plan | null, ruler: Ruler): number => (plan && separated(cell, plan, ruler) ? cell.gap : cell.above);

/** 前一段的什麼狀況會影響這一段的自然間距。很矮的段落（例如分隔線）靠最小高度撐著，下邊距被吃在裡面；
    它自己被推移之後變高，下邊距就透出來了。這一段若也被推移，自然間距看不到，只能靠這個知道量的時候算不算數。 */
const beside = (before: Cell | undefined, ruler: Ruler): string => (before && before.height < ruler.length(40) ? before.plan?.key ?? '' : '');

/** 上方的內距讓裡面的內容下移多少。 */
const lowered = (cell: Cell, plan: Plan | null, ruler: Ruler): number => {
  if (!plan?.padding) return 0;
  return ruler.length(plan.padding) - ruler.length(cell.base) + (separated(cell, plan, ruler) ? cell.lead : 0);
};

/** 依內容往下走：這一段的上（下）邊距會和外面合併到多大。只算正的邊距；算錯了驗證時會改用實際值。 */
function margin(el: Element | null, side: 'Top' | 'Bottom', ruler: Ruler): number {
  let widest = 0;
  for (let node = el; node;) {
    const css = getComputedStyle(node);
    if (!/^(?:block|list-item|table|flex|grid|flow-root)$/.test(css.display)) break;
    widest = Math.max(widest, ruler.length(parseFloat(css[`margin${side}`]) || 0));
    if (!/^(?:block|list-item)$/.test(css.display) || css.overflowY !== 'visible' ||
      parseFloat(css[`padding${side}`]) || parseFloat(css[`border${side}Width`])) break;
    node = side === 'Top' ? node.firstElementChild : node.lastElementChild;
  }
  return widest;
}

const pathTo = (host: Node, node: Node): number[] => {
  const path: number[] = [];
  for (let at = node; at !== host; at = at.parentNode!) path.push(Array.prototype.indexOf.call(at.parentNode!.childNodes, at));
  return path.reverse();
};
const follow = (host: Node, path: number[]): Node => path.reduce((at, i) => at.childNodes[i], host);

/* 以下三個量段落內部，座標相對於自然上緣。段落可以正被推移著（offset 是內容因此下移多少），但不能已經切開。 */
function measureLines(el: HTMLElement, offset: number, ruler: Ruler): Line[] | null {
  el.normalize();
  const top = ruler.box(el).top, lines = visualLines(el);
  if (!lines) return null;
  const host = paperLineSplitHost(el), units = (y: number) => ruler.units(y - top) - offset;
  return lines.map(({ anchor, top: a, bottom: b }) => ({ path: pathTo(host, anchor.node), kind: anchor.kind, offset: anchor.offset ?? 0, top: units(a), bottom: units(b) }));
}

function measureRows(el: HTMLElement, offset: number, ruler: Ruler): Row[] {
  if (el.querySelector('table table')) throw new Unplannable('巢狀表格');
  const top = ruler.box(el).top;
  return Array.from(el.querySelectorAll('tr'), (tr) => {
    const r = tr.getBoundingClientRect(), y = ruler.units(r.top - top) - offset;
    return { el: tr, cells: [...tr.querySelectorAll<HTMLElement>('th,td')], bases: null, height: tr.offsetHeight, top: y, bottom: y };
  });
}

function measureContents(el: HTMLElement, offset: number, ruler: Ruler): Row[] {
  const top = ruler.box(el).top, units = (y: number) => ruler.units(y - top) - offset;
  return Array.from(el.querySelectorAll<HTMLElement>('.twthesis-toc-row'), (row) => {
    const ink = twthesisInkBounds(row);
    return { el: row, cells: [row], bases: null, height: 0, top: units(ink.top), bottom: units(ink.bottom) };
  });
}

/** 用推算的位置回答分頁規則的問題，把決定記在 plans。 */
class PlannedFlow implements Flow {
  readonly plans = new Map<number, Plan>();
  private at = -1;       // 正在處理第幾段
  private start = 0;     // 這一段推移前的上緣（單位，從編輯區頂端起算）
  private moved = 0;     // 推移讓內容下移多少
  private inner = 0;     // 切開行、列讓它長高多少
  readonly entries: readonly Entry[];
  private readonly slots: readonly Cell[];
  private readonly grid: Grid;
  private readonly ruler: Ruler;

  constructor(entries: readonly Entry[], slots: readonly Cell[], grid: Grid, ruler: Ruler) {
    this.entries = entries; this.slots = slots; this.grid = grid; this.ruler = ruler;
  }

  private content(y: number): number { return y / this.ruler.scale - this.grid.padTop; }
  private get bottom(): number { return this.at < 0 ? 0 : this.start + this.slots[this.at].height + this.moved + this.inner; }
  private plan(i: number): Plan {
    let plan = this.plans.get(i);
    if (!plan) this.plans.set(i, plan = { key: '', padding: 0, pushed: 0, lines: [], rows: [], grown: 0 });
    return plan;
  }

  enter(i: number): void {
    let y = this.bottom;
    for (let j = this.at + 1; j < i; j++) y += this.slots[j].above + this.slots[j].height;
    this.at = i; this.start = y + this.slots[i].above; this.moved = this.inner = 0;
  }
  top(i: number): number {
    if (i === this.at) return this.content(this.start);
    let y = this.bottom;
    for (let j = this.at + 1; j < i; j++) y += this.slots[j].above + this.slots[j].height;
    return this.content(y + this.slots[i].above);
  }
  height(i: number): number { return this.ruler.whole(this.slots[i].height); }

  push(i: number, px: number): void {
    const { ruler } = this, cell = this.slots[i], el = this.entries[i].el, plan = this.plan(i), add = Math.max(0, +px || 0);
    if (Number.isNaN(cell.base)) cell.base = parseFloat(getComputedStyle(el).paddingTop) || 0;
    /* 同一段推第二次時（例如先推到次頁、再置底的關鍵字），原本會讀回剛寫入的內距。 */
    const from = plan.pushed ? ruler.readBack(plan.padding) : cell.base;
    plan.padding = from + add;
    plan.pushed += add;
    const base = ruler.length(cell.base), padding = ruler.length(plan.padding);
    if (base || !padding) { this.moved = padding - base; return; }
    if (Number.isNaN(cell.gap)) { // 自然間距 = 兩邊邊距取大的；推移之後兩邊都算
      cell.lead = margin(el, 'Top', ruler);
      cell.gap = cell.above - Math.max(0, cell.lead - margin(i ? this.entries[i - 1].el : null, 'Bottom', ruler));
    }
    this.moved = cell.gap + cell.lead + padding - cell.above;
  }

  breakLines(i: number): boolean {
    const cell = this.slots[i];
    if (cell.lines === undefined) cell.lines = measureLines(this.entries[i].el, lowered(cell, cell.plan, this.ruler), this.ruler);
    if (!cell.lines) return false;
    const from = this.start + this.moved;
    const { ruler, grid } = this;
    const breaks = planLineBreaks(cell.lines.map(({ top, bottom }) => ({ top: this.content(from + top), bottom: this.content(from + bottom) })), grid.USABLE, grid.STRIDE);
    if (!breaks.length) return false;
    if (breaks[0].line === 0) this.push(i, breaks.shift()!.h); // 首行就放不下：整段推走，不在段落裡面切
    const plan = this.plan(i);
    plan.lines = breaks;
    for (const { h } of breaks) this.inner += ruler.length(h);
    this.inner += cell.extra?.get(cuts(plan)) ?? 0;
    return true;
  }

  /** 表格與目錄的各列：推一列，後面的列跟著下移。 */
  private shiftRow(plan: Plan, row: Row, index: number, px: number): void {
    const add = Math.max(0, +px || 0), { ruler } = this;
    row.bases ??= row.cells.map((c) => parseFloat(getComputedStyle(c).paddingTop) || 0);
    plan.rows.push({ row: index, padding: row.bases.map((b) => b + add), pushed: add });
    this.inner += Math.max(...row.bases.map((b) => ruler.length(b + add) - ruler.length(b)));
  }
  breakRows(i: number): void {
    const cell = this.slots[i], rows = cell.rows ??= measureRows(this.entries[i].el, lowered(cell, cell.plan, this.ruler), this.ruler), plan = this.plan(i);
    const from = this.start + this.moved;
    breakTableRows(rows.filter((r) => r.cells.length).map((r) => ({
      head: r === rows[0], height: r.height,
      top: () => this.content(from + this.inner + r.top),
      push: (px) => this.shiftRow(plan, r, rows.indexOf(r), px),
    })), this.grid.USABLE, this.grid.STRIDE, rows.length ? rows[0].height : 0);
  }
  breakContents(i: number): void {
    const cell = this.slots[i], rows = cell.contents ??= measureContents(this.entries[i].el, lowered(cell, cell.plan, this.ruler), this.ruler), plan = this.plan(i);
    const from = this.start + this.moved, { ruler } = this;
    breakContentsRows(rows.map((r, k) => ({
      ink: () => { const top = (from + this.inner + r.top) / ruler.scale, bottom = (from + this.inner + r.bottom) / ruler.scale; return { top, bottom, height: Math.max(0, bottom - top) }; },
      push: (px) => this.shiftRow(plan, r, k, px),
    })), this.grid.USABLE, this.grid.STRIDE, 0, this.grid.padTop);
  }

  /** 規則跑完：留下真的有動到的，並算好每段應有的間距與高度。 */
  finish(): void {
    const { ruler } = this;
    for (const [i, plan] of this.plans) {
      if (!plan.pushed && !plan.padding && !plan.lines.length && !plan.rows.length) { this.plans.delete(i); continue; }
      const cell = this.slots[i];
      plan.grown = lowered(cell, plan, ruler);
      for (const { h } of plan.lines) plan.grown += ruler.length(h);
      plan.grown += cell.extra?.get(cuts(plan)) ?? 0;
      const rows = cell.rows ?? cell.contents;
      for (const r of plan.rows) plan.grown += Math.max(...r.padding.map((p, k) => ruler.length(p) - ruler.length(rows![r.row].bases![k])));
      plan.key = JSON.stringify([plan.padding, plan.pushed, plan.lines, plan.rows]);
    }
  }
}

const cuts = (plan: Plan): string => plan.lines.map((l) => l.line).join();

/** 推移過的元素，以及其中這一輪才第一次有內嵌樣式的：算錯一輪又收回時，不留下空的 style。 */
const styled = new WeakSet<HTMLElement>(), unstyled = new Set<HTMLElement>();
const label = (el: HTMLElement, pushed: number, contents = false): void => {
  el.dataset.ppush = '1';
  el.dataset.ppushPx = String((+el.dataset.ppushPx || 0) + pushed); // 照逐段推移的寫法先讀再寫：讀這一下會決定 style 屬性排在哪裡
  if (contents) el.dataset.twthesisTocPush = '1';
};
const mark = (el: HTMLElement, padding: number, pushed: number, contents = false): void => {
  if (!styled.has(el) && !el.hasAttribute('style')) unstyled.add(el);
  styled.add(el);
  el.style.paddingTop = padding + 'px';
  label(el, pushed, contents);
};

function write(el: HTMLElement, cell: Cell, plan: Plan): void {
  if (plan.pushed || plan.padding) mark(el, plan.padding, plan.pushed);
  if (plan.lines.length) {
    const host = paperLineSplitHost(el);
    insertStruts(plan.lines.map(({ line, h }) => { const { path, kind, offset } = cell.lines![line]; return { anchor: { kind, node: follow(host, path), offset }, h }; }));
    cp191RecordPaginationStruts(el, new Set());
  }
  for (const { row, padding, pushed } of plan.rows) {
    const { cells: targets } = (cell.rows ?? cell.contents)![row];
    targets.forEach((c, k) => mark(c, padding[k], pushed, !!cell.contents));
  }
}

/** 沒有變的段落只重貼標記。標記不影響排版，但逐段重量時每次都會重貼，屬性的先後才會相同，匯出與列印的 HTML 才會逐字一樣。 */
function relabel(el: HTMLElement, cell: Cell, plan: Plan): void {
  const redo = (x: HTMLElement, pushed: number, contents = false) => { delete x.dataset.ppush; delete x.dataset.ppushPx; delete x.dataset.twthesisTocPush; label(x, pushed, contents); };
  if (plan.padding) redo(el, plan.pushed);
  for (const { row, pushed } of plan.rows) (cell.rows ?? cell.contents)![row].cells.forEach((c) => redo(c, pushed, !!cell.contents));
}

/** 列有沒有真的停在推算的位置（合併儲存格會讓推移的效果不單純）。 */
function rowsAgree(el: HTMLElement, cell: Cell, plan: Plan, ruler: Ruler): boolean {
  if (!plan.rows.length) return true;
  const offset = lowered(cell, plan, ruler), rows = (cell.rows ?? cell.contents)!;
  const now = cell.rows ? measureRows(el, offset, ruler) : measureContents(el, offset, ruler);
  let grown = 0, next = 0;
  for (let k = 0; k < rows.length; k++) {
    const push = plan.rows[next]?.row === k ? plan.rows[next++] : null;
    const own = push ? Math.max(...push.padding.map((p, c) => ruler.length(p) - ruler.length(rows[k].bases![c]))) : 0;
    if (now[k].top !== rows[k].top + grown + (cell.contents ? own : 0)) return false; // 表格看列的外框，目錄看字
    grown += own;
  }
  return true;
}

/** 有沒有浮動的東西（原始 HTML 的 float 或 align）比自己那一段還長。它會讓後面幾段繞著它換行，段落的自然高度就不只由自己決定，
    被推走之後也看不到了。段落已經切開時看不出原本的長度，一律當成有。 */
function floatsIntrude(): boolean {
  return blocks.some((raw, i) => {
    const el = /<[^>]*(?:float|align|&)/i.test(raw) && editor.children[i];
    if (!el) return false;
    const floats = [...el.querySelectorAll('*')].filter((x) => getComputedStyle(x).float !== 'none');
    if (!floats.length) return false;
    const end = el.getBoundingClientRect().bottom;
    return !!cells.get(el)?.plan?.lines.length || floats.some((x) => x.getBoundingClientRect().bottom + parseFloat(getComputedStyle(x).marginBottom) > end);
  });
}

/**
 * 分頁。place 是分頁規則，prepare 處理要先縮放的表格與圖片（傳入要處理的段落，null 是全部）。
 * 成功回傳 place 的結果；推算不適用時回傳 null，這時畫面可能停在半路，呼叫端要全部清掉重來。
 */
export function planPages<T>(grid: Grid, prepare: (blocks: Element[] | null) => void, place: (flow: Flow) => T): { result: T } | null {
  Object.assign(lastPagination, { planned: false, rounds: 0, measured: 0, written: 0, reason: '' });
  const ruler = createRuler();
  if (!ruler) { forgetPlan(); return null; }
  try {
    const stale = release(grid, ruler);
    if (stale) relabelFits();
    if (!stale || stale.length) prepare(stale);
    const entries = flowing(), n = entries.length, els = entries.map((e) => e.el);
    const above = new Int32Array(n), height = new Int32Array(n);
    const measure = () => { if (!ruler.read(els, above, height)) throw new Unplannable('有一段長到量不準'); };
    for (;;) { // 量目前的畫面；記住的和看到的不合，就還原那一段再量
      measure();
      const wrong = els.filter((el, i) => {
        const cell = cells.get(el);
        if (!cell) return false;
        const pushed = cell.plan!.padding && (cell.previous !== (els[i - 1] ?? null) || cell.aboveNow !== above[i]);
        return pushed || cell.heightNow !== height[i];
      });
      if (!wrong.length) break;
      for (const el of wrong) { cells.delete(el); clearBlockFlow(el); }
      prepare(wrong);
    }
    if (n && !els[0].getClientRects().length) throw new Unplannable('版面沒有顯示');
    if (floatsIntrude()) throw new Unplannable('浮動的東西伸進下一段');
    const slots: Cell[] = [];
    els.forEach((el, i) => {
      const cell = cells.get(el), before = beside(slots[i - 1], ruler);
      if (!cell) { lastPagination.measured++; slots.push(fresh(els[i - 1] ?? null, before, above[i], height[i])); return; }
      if (!cell.plan!.padding) { cell.above = above[i]; cell.beside = before; } // 只切開、沒推移：間距看得到，用現量的
      slots.push(cell);
    });
    unstyled.clear();

    for (let round = 1; round <= ROUNDS; round++) {
      const flow = new PlannedFlow(entries, slots, grid, ruler), result = place(flow);
      flow.finish();
      ruler.release();
      let written = 0;
      els.forEach((el, i) => {
        const cell = slots[i], plan = flow.plans.get(i) ?? null;
        if ((cell.plan?.key ?? '') !== (plan?.key ?? '')) {
          if (cell.plan) clearBlockFlow(el);
          if (plan) write(el, cell, plan);
          written++;
        } else if (plan && round === 1) relabel(el, cell, plan);
        cell.plan = plan;
      });
      lastPagination.rounds = round; lastPagination.written += written;
      if (written) measure();
      const unseen = els.map((_, i) => i).filter((i) => slots[i].plan && separated(slots[i], slots[i].plan!, ruler) && slots[i].beside !== beside(slots[i - 1], ruler));
      if (unseen.length) { // 自然間距是在別的狀況下量的：先收回這幾段的推移，重量一次
        for (const i of unseen) { clearBlockFlow(els[i]); slots[i].plan = null; }
        measure();
        for (const i of unseen) { slots[i].above = above[i]; slots[i].height = height[i]; slots[i].beside = beside(slots[i - 1], ruler); }
        continue;
      }
      let agreed = true;
      els.forEach((el, i) => {
        const cell = slots[i], plan = cell.plan;
        if (!plan || !separated(cell, plan, ruler)) cell.beside = beside(slots[i - 1], ruler);
        if (above[i] === gapOf(cell, plan, ruler) && height[i] === cell.height + (plan?.grown ?? 0)) return;
        agreed = false; // 記住實際值，下一輪用
        const off = height[i] - cell.height - (plan?.grown ?? 0);
        if (plan && separated(cell, plan, ruler)) cell.gap = above[i]; else cell.above = above[i];
        if (!plan) cell.height = height[i];
        else if (plan.rows.length) throw new Unplannable(`第 ${i} 段切開後高度差 ${off}`);
        else if (plan.lines.length) (cell.extra ??= new Map()).set(cuts(plan), off + (cell.extra?.get(cuts(plan)) ?? 0));
        else cell.lead += off;
      });
      if (!agreed) continue;
      if (lastPagination.written) els.forEach((el, i) => { const p = slots[i].plan; if (p && !rowsAgree(el, slots[i], p, ruler)) throw new Unplannable(`第 ${i} 段的列沒有停在推算的位置`); });
      cells = new Map();
      slots.forEach((cell, i) => { if (cell.plan) { cell.previous = els[i - 1] ?? null; cell.aboveNow = above[i]; cell.heightNow = height[i]; cells.set(els[i], cell); } });
      lastPagination.planned = true;
      return { result };
    }
  } catch (e) {
    if (!(e instanceof Unplannable)) throw e;
    lastPagination.reason = e.message;
  } finally {
    ruler.release();
    for (const el of unstyled) if (!el.style.length) { el.removeAttribute('style'); styled.delete(el); }
    unstyled.clear();
  }
  forgetPlan();
  return null;
}

/** 整輪分頁結束（頁碼、裁切都寫完）後呼叫：自己造成的變動不算「被改過」。 */
export function settlePlan(): void {
  acceptChanges();
  styles = new Map();
  if (!lastPagination.planned) return;
  for (const el of cells.keys()) styles.set(el, inlineStyle(el));
  for (const table of editor.querySelectorAll('table.md-table')) {
    let el: Element | null = table;
    while (el && el.parentElement !== editor) el = el.parentElement;
    if (el && !styles.has(el)) styles.set(el, inlineStyle(el));
  }
}
