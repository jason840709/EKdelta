/* 分頁規則（paginate.ts 的 placeBlocks）只透過這個介面問「這一段現在在哪裡」和「把它推下去」。
   有兩種實作：flow-plan.ts 用量好的數字推算，一次寫入再驗證；這裡的 liveFlow 每一步都直接改畫面、直接重量。
   兩者結果相同，liveFlow 慢幾十倍，只在推算不適用時使用。 */
import { editor } from '../core/state.ts';
import { paginateTwThesisTocRows } from '../layout/geometry.ts';
import { type Entry, hidden, outline } from '../layout/outline.ts';
import { paginateTableRows } from './repeated-headers.ts';
import { splitTallBlock } from './split-tall.ts';

/** 一輪分頁用到的尺寸，單位都是 CSS 像素。 */
export interface Grid {
  USABLE: number;   // 每頁內容高
  STRIDE: number;   // 一頁頂到下一頁頂
  padTop: number;   // 編輯區頂端到第一頁版心
}

export interface Flow {
  /** 沒有被藏起來的段落。以下的 i 都是它的索引，要由小到大處理。 */
  readonly entries: readonly Entry[];
  enter(i: number): void;
  /** 內容座標：第一頁版心頂端為 0。 */
  top(i: number): number;
  height(i: number): number;
  push(i: number, px: number): void;
  breakRows(i: number): void;
  breakContents(i: number): void;
  /** 在行與行之間切開；切不動回傳 false。 */
  breakLines(i: number): boolean;
}

export const flowing = (): Entry[] => outline().filter((e) => !hidden(e));

export function liveFlow({ USABLE, STRIDE, padTop }: Grid): Flow {
  const entries = flowing(), edTop = editor.getBoundingClientRect().top;
  const yOf = (el: Element) => el.getBoundingClientRect().top - edTop - padTop;   // 內容座標
  const pushEl = (el: HTMLElement, px: number) => {
    const add = Math.max(0, +px || 0);
    const base = parseFloat(getComputedStyle(el).paddingTop) || 0;
    el.style.paddingTop = (base + add) + 'px';
    el.dataset.ppush = '1';
    el.dataset.ppushPx = String((+el.dataset.ppushPx || 0) + add);
  };
  return {
    entries, enter() {},
    top: (i) => yOf(entries[i].el),
    height: (i) => entries[i].el.offsetHeight,
    push: (i, px) => pushEl(entries[i].el, px),
    breakRows: (i) => { paginateTableRows(entries[i].el, yOf, USABLE, STRIDE); },
    breakContents: (i) => { paginateTwThesisTocRows(entries[i].el, USABLE, STRIDE, edTop, padTop, pushEl); },
    breakLines: (i) => splitTallBlock(entries[i].el, USABLE, STRIDE, edTop, padTop),
  };
}
