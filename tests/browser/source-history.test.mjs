/* 在原始碼模式改的內容，切回一般畫面之後仍然可以復原；組字還沒完成時不切換模式。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const open = (page, content) => page.evaluate(async (content) => {
  files.push({ id: 's', name: 's.md', content }, { id: 'o', name: 'o.md', content: '另一份' }); switchFile('s'); await new Promise((r) => setTimeout(r, 300));
}, content);
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page) => page.evaluate(() => [serialize(), activeFile().content]);
const toggle = (page) => page.evaluate(() => { cmdSrcMode(); });

test('原始碼模式與復原、組字', { concurrency: false }, async (t) => {
  for (const wait of [0, 300]) await t.test(`第一筆修改就在原始碼裡做，${wait ? '等一下' : '立刻'}切回來也能復原與重做`, () => withApp(async ({ page }) => {
    const start = '# 標題\n\n原文\n\n' + '後面的段落。\n\n'.repeat(20) + '結尾';
    await open(page, start); await toggle(page);
    await page.evaluate(() => { srcview.focus(); srcview.setSelectionRange(srcview.value.length, srcview.value.length); });
    await page.keyboard.insertText('新字'); await page.keyboard.insertText('與第二次');
    await rest(wait); await toggle(page);
    assert.deepEqual(await text(page), Array(2).fill(start + '新字與第二次'));
    await page.evaluate(() => cmdUndo()); await rest(150); assert.deepEqual(await text(page), Array(2).fill(start));
    await page.evaluate(() => cmdRedo()); await rest(150); assert.deepEqual(await text(page), Array(2).fill(start + '新字與第二次'));
    await page.evaluate(() => cmdUndo()); await rest(150); assert.deepEqual(await text(page), Array(2).fill(start));
    assert.deepEqual(page.errors, []);
  }));
  await t.test('一般畫面的修改和原始碼的修改，各自是一步；沒改就不多出一步', () => withApp(async ({ page }) => {
    await open(page, '甲\n\n乙\n\n丙');
    await page.evaluate(async () => { pushUndo(); blocks[0] = '甲一'; rerender(0); onEdited(); await new Promise((r) => setTimeout(r, 200)); });
    await toggle(page); await toggle(page);                                   // 看一下原始碼，沒有改
    await toggle(page); await page.evaluate(() => { srcview.focus(); srcview.setSelectionRange(srcview.value.length, srcview.value.length); });
    await page.keyboard.insertText('二'); await toggle(page);
    assert.equal((await text(page))[0], '甲一\n\n乙\n\n丙二');
    await page.evaluate(() => cmdUndo()); await rest(150); assert.equal((await text(page))[0], '甲一\n\n乙\n\n丙');
    await page.evaluate(() => cmdUndo()); await rest(150); assert.equal((await text(page))[0], '甲\n\n乙\n\n丙');
    await page.evaluate(() => { cmdRedo(); }); await rest(150); await page.evaluate(() => { cmdRedo(); }); await rest(150);
    assert.deepEqual(await text(page), Array(2).fill('甲一\n\n乙\n\n丙二'));
  }));
  await t.test('在原始碼模式換過文件，不會復原到別份文件的內容', () => withApp(async ({ page }) => {
    await open(page, '第一份'); await toggle(page);
    await page.evaluate(async () => { switchFile('o'); await new Promise((r) => setTimeout(r, 200)); }); await toggle(page);
    await page.evaluate(() => cmdUndo()); assert.equal((await text(page))[0], '另一份');
  }));
  await t.test('組字還沒完成：不切模式，選好的字只留一份', () => withApp(async ({ page }) => {
    await open(page, '開頭：'); await toggle(page);
    await page.evaluate(() => { srcview.focus(); srcview.setSelectionRange(3, 3); });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'pinyin', selectionStart: 6, selectionEnd: 6 });
    const during = await page.evaluate(() => { __CP170B_THEME_MODE__.setMode('paper'); return [settings.srcmode, settings.cp170Mode]; });
    assert.deepEqual(during, [true, 'markdown']);
    await cdp.send('Input.insertText', { text: '拼音' }); await rest(100);
    assert.equal(await page.evaluate(() => srcview.value), '開頭：拼音');
    assert.equal(await page.evaluate(() => { __CP170B_THEME_MODE__.setMode('paper'); return settings.cp170Mode; }), 'paper');
  }));
});
