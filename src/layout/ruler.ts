/* 用瀏覽器排版的最小單位（1/64 像素）量段落，得到沒有捨入誤差的整數。
   瀏覽器內部用整數單位排版，對外卻回報單精度小數：離畫面約 26 萬像素以外（一般螢幕第 227 頁起，
   Retina 第 114 頁起），最後一位就被捨掉了。量遠處的段落時，先把編輯區暫時上移，讓它落在準確的範圍內。
   移的是相對定位，不影響任何換行或高度，量完在同一個工作內還原，畫面不會看到。 */
import { editor } from '../core/state.ts';
import { engineScale, paperZoom } from './pixel-ratio.ts';

export interface Ruler {
  /** 每個 CSS 像素有幾個單位。 */
  readonly scale: number;
  /** 量到的像素（座標或高度，離畫面不能太遠）→ 排版單位。 */
  units(px: number): number;
  /** 高度是這麼多單位的元素，offsetHeight 會是多少（瀏覽器用單精度除以倍率，1.1 倍時剛好一半的會進位）。 */
  whole(height: number): number;
  /** 樣式裡的長度 → 排版單位（瀏覽器一律捨去）。 */
  length(px: number): number;
  /** 寫進樣式的長度，用 getComputedStyle 讀回來會是多少。捨入規則不只一層，直接問瀏覽器；很少用到。 */
  readBack(px: number): number;
  /** 讀一個元素的外框，保證上緣是準確的。 */
  box(el: Element): DOMRect;
  /** 依序量每一段：和上一段的間距、自己的高度。有一段長到量不準就回傳 false。 */
  read(els: readonly Element[], above: Int32Array, height: Int32Array): boolean;
  /** 還原暫時的上移。 */
  release(): void;
}

let ratio = 0;
let zoom = 0;
/** 瀏覽器縮放與 Retina 都會放大排版座標；倍率由一個已知長度反推，認不出來就回傳 0。 */
function layoutZoom(): number {
  const now = engineScale() || window.devicePixelRatio || 1;
  if (ratio === now) return zoom;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;height:100mm;width:1px';
  document.body.appendChild(probe);
  const got = probe.getBoundingClientRect().height, real = Math.fround(100 * 96 / 25.4);
  probe.remove();
  ratio = now;
  zoom = [now, 1].find((z) => Math.abs(Math.floor(Math.fround(real * z) * 64) / (64 * z) - got) < 1e-3) ?? 0;
  return zoom;
}

/** mover 是用來上移的元素：它要能用 top 移動（有定位），而且編輯區在它裡面。 */
export function createRuler(mover: HTMLElement = editor): Ruler | null {
  const fill = paperZoom(), z = Math.fround(layoutZoom() * fill);
  if (!z) return null;
  const scale = 64 * z, inverse = Math.fround(1 / z);
  const even = fill === 1 && Number.isInteger(Math.log2(z)), reach = (even ? 250_000 : 24_000) / z, tallest = (even ? 250_000 : 120_000) / z;
  const { fround } = Math;
  let offset = 0;
  const shift = (px: number) => { offset = px; mover.style.top = px ? `${px}px` : ''; };
  const moved = () => Math.trunc(fround(offset * z) * 64);
  const edTop = editor.getBoundingClientRect().top;
  let precise = edTop * scale;   // 只用來求 odd
  if (Math.abs(edTop) > (even ? reach : 1000)) { // 捲得很遠：編輯區頂端自己也被捨入了，移近再讀（倍率不是 2 的次方時，多除一次，更早就不準）
    const px = -Math.round(edTop);
    shift(px);
    precise = editor.getBoundingClientRect().top * scale - moved();
    shift(0);
  }
  /* 論文補過精細度時（pixel-ratio.ts），編輯區頂端落在螢幕像素上，不一定剛好在排版單位上；
     每一段都帶著同樣的零頭，先扣掉再取整，否則零頭接近一半時會忽進忽捨。 */
  const odd = fill === 1 ? 0 : precise - Math.round(precise);
  const units = (px: number) => Math.round(px / inverse * 64);  // 瀏覽器回報時乘的是單精度的倒數，要用同一個數除回來
  const box = (el: Element): DOMRect => {
    const r = el.getBoundingClientRect();
    if (Math.abs(r.top) <= reach && Math.abs(r.top + (el === editor ? 0 : r.height)) <= reach) return r;
    if (Math.abs(r.top) <= 1000) return r; // 一段就比準確範圍還長：移了也沒用
    shift(offset - Math.round(r.top));
    return el.getBoundingClientRect();
  };
  return {
    scale, box, units,
    length: (px) => Math.floor(fround(px * z) * 64),
    whole: (height) => Math.round(fround(fround(height / 64) / fround(z))),
    readBack(px) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden';
      probe.style.paddingTop = px + 'px';
      (fill === 1 ? document.body : mover.parentElement!).appendChild(probe);
      const got = parseFloat(getComputedStyle(probe).paddingTop) || 0;
      probe.remove();
      return got;
    },
    read(els, above, height) {
      const place = (r: DOMRect) => Math.round(r.top / inverse * 64 - odd) - moved();  // 扣掉暫時的上移，前後兩段在不同的上移之下量也能相減
      let bottom = place(box(editor)), exact = true;
      for (let i = 0; i < els.length; i++) {
        const r = box(els[i]), top = place(r), tall = units(r.height);
        if (r.height > tallest) exact = false;
        above[i] = top - bottom;
        height[i] = tall;
        bottom = top + tall;
      }
      if (offset) shift(0);
      return exact;
    },
    release() { if (offset) shift(0); },
  };
}
