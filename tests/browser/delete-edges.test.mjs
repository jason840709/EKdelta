/* 游標點在某個字的前面，按 Delete 或 Backspace：看到的字剛好少掉後面或前面那一個，其餘不變，標記仍然成對。
   粗體、連結的邊緣，1.3.2 會沒反應、只把原始碼打開，或刪到標記本身。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const LINES = ['前**甲乙**丙', '**甲乙**丙', '前*甲乙*', '前`甲乙`丙', '前~~甲乙~~丙', '前[甲乙](u)丙', '前**甲**丙', '**甲乙**`丙丁`', '前***甲乙***丙', '前$x$丙', '前**甲**', '甲乙丙'];
const PLACES = { 段落: '', 清單: '- ', 編號: '1. ', 待辦: '- [ ] ', 引言: '> ' };   // 標題點進去就顯示原始碼，照原始碼刪
/** 看得到的字；每一個字所在的文字節點與位置 */
const letters = `() => { const out = [], w = document.createTreeWalker(editor.children[2], 4); for (let n; (n = w.nextNode());) for (let k = 0; k < n.data.length; k++) if (/[^\\u200b\\s]/.test(n.data[k])) out.push([n, k]); return out; }`;

test('在標記邊緣刪字', { concurrency: 3 }, async (t) => {
  await Promise.all(Object.entries(PLACES).map(([place, prefix]) => t.test(place, () => withApp(async ({ page }) => {
    const wrong = []; let count = 0;
    const show = (md) => page.evaluate(async (md) => { const id = 'd' + files.length; files.push({ id, name: 'x', content: md }); switchFile(id); editor.focus(); await new Promise((r) => setTimeout(r, 40)); }, md);
    const seen = (md) => page.evaluate(([md, letters]) => { files.push({ id: 'seen' + files.length, name: 'x', content: md }); switchFile(files.at(-1).id); return new Promise((r) => setTimeout(() => r(eval('(' + letters + ')')().map(([n, k]) => n.data[k]).join('')), 30)); }, [md, letters]);
    for (const line of LINES) {
      const md = '頭\n\n' + prefix + line + '\n\n尾'; await show(md);
      const word = await seen(md);
      for (let at = 0; at < word.length; at++) for (const key of ['Delete', 'Backspace']) {
        if (key === 'Backspace' && !at) continue;   // 段首的 Backspace 是取消清單、和上一段合併，另外測
        if (line.includes('](') && (key === 'Backspace' ? at === 1 : false)) continue;   // 點在連結文字上會顯示整個連結的原始碼
        if (line.includes('$') && word[at] === 'x') continue;   // 點在公式上是編輯公式
        await show(md);
        const [x, y] = await page.evaluate(([letters, at]) => { const [n, k] = eval('(' + letters + ')')()[at], r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); return [b.left + 1, b.top + b.height / 2]; }, [letters, at]);
        await page.mouse.click(x, y); await rest(50); await page.keyboard.press(key); await rest(40); count++;
        const raw = await page.evaluate(() => { commitMathEdit(); deactivate(true); return serialize(); }), got = await seen(raw), gone = key === 'Delete' ? at : at - 1, want = word.slice(0, gone) + word.slice(gone + 1);
        if (got !== want || !raw.startsWith('頭\n\n' + prefix) || !raw.endsWith('\n\n尾')) wrong.push(`${prefix}${line} 在「${word[at]}」前面按 ${key} → ${JSON.stringify(raw.slice(3, -3))}　看到「${got}」應是「${want}」`);
      }
    }
    assert.deepEqual(wrong.slice(0, 40), [], `${count} 種裡錯 ${wrong.length}`); assert.ok(count > 40); assert.deepEqual(page.errors, []);
  }))));
});

test('程式碼、待辦、剛開啟的文件：點在哪裡就改哪裡', () => withApp(async ({ page }) => {
  /** ｜是點的地方；動作之後的原稿 */
  const cases = [
    ['```js\n｜甲乙\n```', '字', '```js\n字甲乙\n```'], ['```js\n甲乙｜\n```', '字', '```js\n甲乙字\n```'], ['```python\n甲\n乙｜丙\n```', '字', '```python\n甲\n乙字丙\n```'], ['```js\n｜甲乙\n```', 'Delete', '```js\n乙\n```'],
    ['```js\n｜甲乙\n```', 'Backspace', '```js\n甲乙\n```'], ['```js\n甲乙｜\n```', 'Delete', '```js\n甲乙\n```'], ['```js\n甲乙｜\n```', 'Backspace', '```js\n甲\n```'],
    ['- [ ] ｜甲乙', '字', '- [ ] 字甲乙'], ['- [ ] 甲｜乙', 'Enter+字', '- [ ] 甲\n- [ ] 字乙'], ['- [ ] 甲乙｜', 'Enter+字', '- [ ] 甲乙\n- [ ] 字'], ['- [ ] ｜甲乙', 'Delete+字', '- [ ] 字乙'], ['- [x] 甲｜乙', 'Backspace+字', '- [x] 字乙'],
    ['[^1]: 甲｜乙丙', '字', '[^1]: 甲字乙丙'], ['| 丁 | 戊 |\n| --- | --- |\n| 甲｜乙丙 | 2 |', '字', '| 丁 | 戊 |\n| --- | --- |\n| 甲字乙丙 | 2 |'],
    ['- **甲｜乙**丙\n- 丁', 'Enter', '- **甲**\n- **乙**丙\n- 丁'], ['- 前`甲｜乙`', 'Enter', '- 前`甲`\n- `乙`'], ['- [ ] 前~~甲｜乙~~', 'Enter+字', '- [ ] 前~~甲~~\n- [ ] 字~~乙~~'], ['> 前*甲｜乙*', 'Enter', '> 前*甲*\n> *乙*'], ['- **｜甲乙**', 'Enter', '- \n- **甲乙**'],
    ['[丙丁][r]甲｜乙\n\n[r]: https://example.com', '字', '[丙丁][r]甲字乙\n\n[r]: https://example.com'], ['前[甲｜乙][r]後\n\n[r]: https://example.com', '字', '前[甲字乙][r]後\n\n[r]: https://example.com'], ['前<https://a.com/b>甲｜乙', '字', '前<https://a.com/b>甲字乙'], ['前甲｜<br>乙', '字', '前甲字<br>乙'], ['前<br>甲｜乙', '字', '前<br>甲字乙'],
    ['前[^1]甲｜乙', '字', '前[^1]甲字乙'], ['前<sup>2</sup>甲｜乙', '字', '前<sup>2</sup>甲字乙'], ['前$x^2$甲｜乙', '字', '前$x^2$甲字乙'], ['甲｜乙\n====', '字', '甲字乙\n===='],
  ], wrong = [];
  for (const [line, act, want] of cases) {
    const at = line.indexOf('｜'), raw = line.replace('｜', ''), after = at === raw.length || '\n<'.includes(raw[at]);
    await page.evaluate(async (md) => { const id = 'c' + files.length; files.push({ id, name: 'x', content: md }); switchFile(id); editor.focus(); await new Promise((r) => setTimeout(r, 60)); }, '頭\n\n' + raw + '\n\n尾');
    const [x, y] = await page.evaluate(([ch, after]) => { const w = document.createTreeWalker(editor.children[2], 4); let n; while ((n = w.nextNode()) && (!n.data.includes(ch) || n.parentElement.closest('.lang-tag'))); const k = n.data.indexOf(ch), r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); return [after ? b.right - 1 : b.left + 1, b.top + b.height / 2]; }, [raw[after ? at - 1 : at], after]);
    await page.mouse.click(x, y); await rest(60);
    for (const step of act.split('+')) { if (step === '字') await page.keyboard.type('字'); else await page.keyboard.press(step); await rest(50); }
    const got = await page.evaluate(() => { commitMathEdit(); exitTableEdit(); __CP162D_ATOMIC_COMPAT__.finish(true); deactivate(true); return serialize().slice(3, -3); }); if (got !== want) wrong.push([line, act, got]);
  }
  /* 剛換到這份文件、什麼都還沒點：游標在最前面 */
  for (const [md, key, want] of [['## 甲乙', 'Delete', '## 乙'], ['甲乙', 'Delete', '乙'], ['甲乙', 'Enter', '\n甲乙'], ['- 甲乙', 'Delete', '- 乙'], ['- 甲乙', 'Enter', '- \n- 甲乙'], ['甲乙', '字', '字甲乙']]) {
    await page.evaluate(async (md) => { const id = 'n' + files.length; files.push({ id, name: 'x', content: md }); switchFile(id); editor.focus(); await new Promise((r) => setTimeout(r, 60)); }, md);
    if (key === '字') await page.keyboard.type(key); else await page.keyboard.press(key); await rest(50);
    const got = await page.evaluate(() => { commitMathEdit(); deactivate(true); return serialize(); }); if (got !== want) wrong.push(['剛開啟 ' + md, key, got]);
  }
  assert.deepEqual(wrong, []);
}));
