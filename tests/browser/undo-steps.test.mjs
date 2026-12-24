/* 一次復原就退回一次真的修改。點進段落、表格、公式只是看看，不佔步驟，也不會讓「重做」失效。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const MD = '甲甲甲\n\n乙**粗粗**乙\n\n- 丙丙\n- 丁丁\n\n> 戊戊\n\n| 表 | 頭 |\n| --- | --- |\n| 格 | 2 |\n\n式$x^2$後\n\n[^1]: 註註\n\n```js\n碼碼\n```\n\n己己';
const show = (page, md) => page.evaluate(async (md) => { const id = 'u' + files.length; files.push({ id, name: 'u.md', content: md }); switchFile(id); await new Promise((r) => setTimeout(r, 200)); }, md);
const text = (page) => page.evaluate(() => { commitMathEdit(); return serialize(); });
/** 用滑鼠點某個字的右半邊 */
const click = async (page, ch) => {
  const at = await page.evaluate((ch) => { const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf(ch); if (k < 0 || n.parentElement.closest('.cp162-source-shadow,.katex-mathml')) continue; n.parentElement.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (b.width) return [b.right - 1, b.top + b.height / 2]; } }, ch);
  assert.ok(at, '畫面上找不到 ' + ch); await page.mouse.click(...at); await page.waitForTimeout(90);
};
const PLACES = ['乙', '粗', '丙', '丁', '戊', '表', '格', '後', '註', '碼', '己'];

test('打字之後點過很多地方，按一次就退回', () => withApp(async ({ page }) => {
  await show(page, MD); await click(page, '甲'); await page.keyboard.type('字'); await page.waitForTimeout(500);
  const typed = await text(page); assert.equal(typed, MD.replace('甲', '甲字'));
  for (const ch of PLACES) await click(page, ch);
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(80); assert.equal(await text(page), MD);
  for (const ch of PLACES) await click(page, ch);                                  // 復原之後到處看看，仍然可以重做
  await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(80); assert.equal(await text(page), typed);
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(80); assert.equal(await text(page), MD);
  await click(page, '己'); await page.keyboard.type('新'); await page.waitForTimeout(80); const other = MD.replace(/己己$/, '己新己'); assert.equal(await text(page), other);
  await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(80); assert.equal(await text(page), other, '改過之後，舊的重做不能再蓋上來');
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(80); assert.equal(await text(page), MD);
  assert.deepEqual(page.errors, []);
}));

test('點過一百多個地方，前面的修改還退得回去；每一步的內容都對', () => withApp(async ({ page }) => {
  await show(page, MD); const states = [MD];
  for (const [ch, add] of [['甲', '一'], ['乙', '二'], ['丁', '三'], ['戊', '四'], ['格', '五'], ['己', '六']]) { await click(page, ch); await page.keyboard.type(add); await page.waitForTimeout(450); await click(page, '甲'); states.push(await text(page)); }
  assert.equal(new Set(states).size, states.length);
  await page.evaluate(async () => { for (let n = 0; n < 150; n++) { const i = [0, 2, 10][n % 3]; activate(i, 1); pushUndo(); deactivate(true); } });
  for (let n = states.length - 2; n >= 0; n--) { await page.keyboard.press('Meta+z'); await page.waitForTimeout(60); assert.equal(await text(page), states[n], `退回第 ${n} 步`); await click(page, '丙'); }
  for (let n = 1; n < states.length; n++) { await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(60); assert.equal(await text(page), states[n], `重做第 ${n} 步`); await click(page, '丙'); }
  assert.deepEqual(page.errors, []);
}));

test('論文模式：打開編輯框又關掉，不佔步驟', () => withApp(async ({ page }) => {
  await show(page, '# 緒論\n\n第一段文字。\n\n第二段文字。'); await page.evaluate(async () => { __CP170B_THEME_MODE__.setMode('twthesis'); await new Promise((r) => setTimeout(r, 1200)); });
  const before = await page.evaluate(() => serialize());
  await page.evaluate(async () => { openPaperEdit(2, 1); const box = document.querySelector('#pe-text'); box.setRangeText('改', 1, 1, 'end'); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '改' })); commitPaperEdit(); await new Promise((r) => setTimeout(r, 500)); for (let n = 0; n < 4; n++) { openPaperEdit(4, 0); commitPaperEdit(); openPaperEdit(2, 0); commitPaperEdit(); } });
  assert.notEqual(await page.evaluate(() => serialize()), before); await page.evaluate(() => cmdUndo()); assert.equal(await page.evaluate(() => serialize()), before); assert.deepEqual(page.errors, []);
}));
