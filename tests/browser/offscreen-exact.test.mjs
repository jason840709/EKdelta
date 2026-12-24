/* 遠處段落暫停排版時，每一段都必須停在和正常排版完全相同的位置。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';
import { notes } from '../bench/corpus.mjs';

const special = ['# 大標題', '', '## 小標題', '', '> 引言一', '> 引言二', '', '- 甲', '- 乙', '  - 丙', '', '1. 一', '2. 二', '', '```js', 'let a = 1;', '```', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', '', '$$', 'x^2', '$$', '', '***', '', '- [ ] 待辦', '', '第一行  ', '第二行', ''].join('\n');
const TEXT = notes(40_000) + '\n\n' + Array(14).fill(special).join('\n') + '\n\n' + notes(40_000);
const open = (page, text = TEXT) => page.evaluate(async (md) => { files.push({ id: 'long', name: 'long.md', content: md }); switchFile('long'); await new Promise((r) => setTimeout(r, 60)); }, text);
/** 等到遠處的段落都暫停了，而且全部量準 */
const settled = (page) => page.waitForFunction(() => {
  const now = editor.querySelectorAll('.offscreen').length + '|' + editor.childElementCount, same = !__EKD_OFFSCREEN__.pending && document.fonts.status === 'loaded' && parseInt(now) > 300 && now === window.lastState; window.lastState = now; return same;
}, null, { polling: 400, timeout: 20000 });
/** 每一段的位置，以及全部恢復正常之後的位置 */
const compare = (page) => page.evaluate(() => {
  const read = () => { const top = editor.getBoundingClientRect().top; return [...editor.children].map((el) => { const r = el.getBoundingClientRect(); return r.height ? r.top - top : null; }); };
  const near = () => { const v = scroller.getBoundingClientRect(); return [...editor.children].map((el, i) => [i, el.getBoundingClientRect()]).filter(([, r]) => r.height && r.bottom > v.top && r.top < v.bottom).map(([i, r]) => [i, r.top]); };
  /* 捲動位置只能是整數，整個畫面可以一起差半個像素；各段之間的距離必須相同 */
  const alike = (a, b) => a.length === b.length && a.every(([i, y], k) => i === b[k][0] && Math.abs(y - b[k][1]) <= 0.51 && Math.abs(y - b[k][1] - a[0][1] + b[0][1]) < 0.05);
  const seen = near(), fast = read(), count = editor.querySelectorAll('.offscreen').length, tall = scroller.scrollHeight;
  __EKD_OFFSCREEN__.resumeAll();
  const plain = read(), worst = Math.max(...plain.map((y, i) => (y === null ? 0 : Math.abs(y - fast[i])))), result = { count, worst, tall: scroller.scrollHeight - tall, seen: alike(seen, near()) };
  scroller.dispatchEvent(new Event('scroll')); return result;
});

describe('遠處段落的位置', { concurrency: 2 }, () => {
  for (const [name, zoom, theme] of [['一般', 100, 'github'], ['縮放 125% 與夜間主題', 125, 'night']]) test(name + '：量完之後和全部正常排版時相同', () => withApp(async ({ page }) => {
    await page.evaluate(([zoom, theme]) => { setTheme(theme); settings.viewZoom = zoom; applyTheme(); }, [zoom, theme]);
    await open(page); await settled(page);
    for (const part of [0.3, 0.8, 0.1]) { await page.evaluate((p) => { scroller.scrollTop = p * scroller.scrollHeight; }, part); await page.waitForTimeout(200); }
    await settled(page);
    const { count, worst, tall, seen } = await compare(page);
    assert.ok(count > 300, `只暫停了 ${count} 段`); assert.ok(worst < 0.05, `最多差 ${worst} 像素`); assert.equal(tall, 0, '捲軸長度'); assert.equal(seen, true);
  }));

  test('剛開檔就點大綱跳到遠處：平滑捲動不會半途停下，標題停在正中央', () => withApp(async ({ page }) => {
    const off = await page.evaluate(async (md) => {
      files.push({ id: 'long', name: 'long.md', content: md + '\n\n## 最後的小節\n\n' + '結尾。\n\n'.repeat(60) }); switchFile('long'); switchTab('outline');
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      [...document.querySelectorAll('.outline-item')].find((el) => el.textContent.includes('最後的小節')).click();
      // 電腦忙的時候，平滑捲動中途會停頓一秒左右；連續三秒不動才算停
      for (let last = -1, same = 0; same < 60; ) { await new Promise((r) => setTimeout(r, 50)); same = scroller.scrollTop === last ? same + 1 : 0; last = scroller.scrollTop; }
      const v = scroller.getBoundingClientRect(), r = [...editor.querySelectorAll('h2')].at(-1)?.getBoundingClientRect() ?? editor.children[activeIndex].getBoundingClientRect();
      const h = editor.children[blocks.findIndex((b) => b.includes('最後的小節'))].getBoundingClientRect(); return h.top + h.height / 2 - (v.top + v.height / 2);
    }, TEXT);
    assert.ok(Math.abs(off) < 30, `離正中央 ${off} 像素`);
  }));

  test('捲到中間全部取代、進出原始碼模式、改視窗寬度後，位置仍然正確', () => withApp(async ({ page }) => {
    await open(page); await settled(page);
    await page.evaluate(() => { scroller.scrollTop = 0.5 * scroller.scrollHeight; }); await page.waitForTimeout(200);
    const steps = {
      全部取代: () => { document.querySelector('#fb-input').value = '退火'; document.querySelector('#fb-rep').value = '加熱處理'; openFind(true); replaceAll(); closeFind(); },
      原始碼: async () => { cmdSrcMode(); await new Promise((r) => setTimeout(r, 80)); const at = srcview.value.length >> 1; srcview.setRangeText('插入一行\n', at, at, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 80)); cmdSrcMode(); },
    };
    for (const [name, step] of Object.entries(steps)) {
      await page.evaluate(step); await page.waitForTimeout(150);
      const now = await compare(page); assert.ok(now.seen, `${name}：看得到的部分要立刻正確 ${JSON.stringify(now)}`);
      await settled(page); const later = await compare(page); assert.ok(later.worst < 0.05 && later.seen, `${name}：量完之後 ${JSON.stringify(later)}`);
    }
    await page.setViewportSize({ width: 820, height: 700 }); await page.waitForTimeout(300); await settled(page);
    const r = await compare(page); assert.ok(r.worst < 0.05 && r.seen, `改寬度：${JSON.stringify(r)}`);
  }));
});
