/* 論文固定用「每個 CSS 像素對應兩個螢幕像素」的精細度排版。
   Chrome 排版時，每行的高度會取整到螢幕像素。同一份論文在一般螢幕、Retina、瀏覽器縮放 90% 之下，有些段落就差半個到
   兩個像素，累積起來換頁位置便不同。所以論文的畫面先用 CSS zoom 補到固定的精細度，再用 transform 縮回原來的大小：
   看起來一樣大，換頁卻不再受螢幕影響。Retina 螢幕、縮放 100% 時本來就是 2，什麼都不用補。
   2 這個數字來自實際交出去的論文：當時就是在 Retina 螢幕上排的。
   Safari 排版時不看螢幕精細度，只看使用者把頁面放大多少；補的方法相同，取整的方式就和 Chrome 一致。
   Firefox 的取整方式不同，沒有驗證過，照它原本的方式排。 */
import { inPaperMode } from '../core/state.ts';

export const PAPER_RATIO = 2;
const { fround } = Math;

/* 瀏覽器怎麼取整，用量的，不看它叫什麼名字：排五個有零頭的長度，看它們被捨成多少，就知道它用多細的刻度。
   只在螢幕或縮放改變時量一次，之後照這個數字算；從來不看排出來的結果再回頭調，所以不會抖動。
   可能的刻度：螢幕精細度（Chrome）、頁面縮放倍率（Safari，它不提供目前是多少，只能從這裡認）。 */
const LENGTHS = [10.3, 33.37, 71.19, 123.47, 211.83], ZOOMS = [1, 0.5, 0.75, 0.85, 1.15, 1.25, 1.5, 1.75, 2, 2.5, 3];
let measuredAt = '', scale = 0;
/** 瀏覽器目前用多細的刻度排版：每個 CSS 像素相當於幾個它取整用的像素。0 是認不出來，那就不補，照它原本的方式排。 */
export function engineScale(): number {
  const now = [window.devicePixelRatio, window.innerWidth, window.innerHeight, window.outerWidth, window.outerHeight].join();
  if (measuredAt === now) return scale;
  measuredAt = now;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden';
  probe.innerHTML = LENGTHS.map((length) => `<div style="height:${length}px"></div>`).join('') + '<div style="height:10px;zoom:2"></div>';
  document.body.appendChild(probe);
  const got = Array.from(probe.children, (el) => el.getBoundingClientRect().height);
  probe.remove();
  /* CSS zoom 要依標準運作（Chrome 128 起），量到的大小包含 zoom；更早的版本不補 */
  const standard = Math.abs(got[LENGTHS.length] - 20) < 0.1;
  scale = standard ? [window.devicePixelRatio || 1, ...ZOOMS].find((zoom) => LENGTHS.every((length, i) => Math.abs(Math.floor(fround(length * zoom) * 64) / 64 / zoom - got[i]) < 1e-3)) ?? 0 : 0;
  return scale;
}

let ratio = 0, fill = 1;
/** 要補的倍率：乘上瀏覽器目前排版的精細度剛好是 2。瀏覽器用單精度相乘，乘出來寧可多一點點，否則整數長度會被捨去一個排版單位。 */
export function ratioFill(): number {
  const now = engineScale();
  if (!now) return 1;
  if (ratio !== now) {
    ratio = now;
    fill = fround(PAPER_RATIO / now);
    while (fround(fill * fround(now)) < PAPER_RATIO) fill = fround(fill * (1 + 2 ** -23));
  }
  return fill;
}

/** 論文裡量到的長度或距離，去掉瀏覽器回報時的零頭，回到排版用的數字（最小單位是 1/64 個螢幕像素）。
    寫進樣式或列印文件之前都要經過這裡：列印時每一行會落在整數像素上，剛好在一半的時候，差千分之一就會跳到另一邊。 */
export const exact = (px: number): number => (paperZoom() === 1 ? px : Math.round(px * 64 * PAPER_RATIO) / (64 * PAPER_RATIO));   // 沒有補的時候，量到的就是原來的數字

/** 目前的畫面實際補了多少。國際論文的頁面由 TeX 決定，不在此列。 */
export function paperZoom(): number {
  return inPaperMode() && !document.body.classList.contains('revtex-thesis') ? ratioFill() : 1;
}
