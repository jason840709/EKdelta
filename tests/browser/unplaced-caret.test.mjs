import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('切檔還沒點內文，只有看得到開頭才從開頭輸入', () => withApp(async ({ page }) => {
  const failures = [], md = '開頭\n\n' + '段落\n\n'.repeat(80) + '結尾';
  for (const away of [false, true]) for (const key of ['Enter', 'Backspace', 'Delete', 'x', 'paste', 'Tab']) {
    await page.evaluate(async ({ md, away }) => {
      const id = 'unplaced' + files.length;
      editor.focus();
      files.push({ id, name: id + '.md', content: md });
      switchFile(id);
      getSelection().collapse(editor, 0);
      scroller.scrollTop = away ? 1000 : 0;
      await new Promise(requestAnimationFrame);
    }, { md, away });
    if (key === 'paste') await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '貼');
      editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    });
    else await page.keyboard.press(key);
    const got = await page.evaluate(() => [serialize(), editor.children.length === blocks.length, editor.firstElementChild.textContent, scroller.scrollTop]);
    const want = away ? md : key === 'Delete' ? md.slice(1) : ({ x: 'x', Enter: '\n', paste: '貼', Tab: '  ' }[key] ?? '') + md;
    if (got[0] !== want || !got[1] || (away && (got[2] !== '開頭' || got[3] < 500))) failures.push([away, key, got[0].slice(0, 8), ...got.slice(1)]);
  }
  assert.deepEqual(failures, []);
}));

test('檔頭是表格時第一個字進入首格原稿', () => withApp(async ({ page }) => {
  const md = '| A | B |\n| --- | --- |\n| 甲 | 乙 |';
  await page.evaluate(md => {
    editor.focus();
    files.push({ id: 'firsttable', name: 't.md', content: md });
    switchFile('firsttable');
    getSelection().collapse(editor, 0);
  }, md);
  await page.keyboard.press('x');
  assert.equal(await page.evaluate(() => serialize()), md.replace('A', 'xA'));
}));
