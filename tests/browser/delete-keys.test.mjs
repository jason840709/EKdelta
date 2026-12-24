/* 刪除鍵的各種按法（⌫、⌦、⌥⌫、⌘⌫、⌃K、剪下），在段落、編輯框、程式碼、表格的邊界上：
   原稿要和畫面一致，不能少一段、多一段，也不能刪了又跑回來。每一種都檢查復原會回到最初。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const right = (n) => Array(n).fill('Shift+ArrowRight'), left = (n) => Array(n).fill('Shift+ArrowLeft');
const CODE = '甲\n\n```js\n乙丙\n丁\n```\n戊\n\n己', TWO = '甲\n\n乙丙\n丁戊\n\n己', TABLE = '甲乙\n\n| 庚辛 | 壬 |\n| --- | --- |\n| 癸 | **子** 丑 |\n\n寅卯';
/* [原稿, 點哪個字的右邊, 按鍵, 之後的原稿]；「打」是打字，「組」是注音選字 */
const CASES = [];
for (const md of ['甲 $x^2$ 乙丙', '甲 **乙** 丙丁', '## 甲 **乙** 丙丁', '- 甲 **乙** 丙丁', '> 甲 **乙** 丙丁']) for (const key of ['Backspace', 'Delete', 'Meta+x', '組申']) CASES.push([md, '甲', ['Home', ...right(2), key, ...(key === '組申' ? [] : ['打申'])], md.replace('甲 ', '申')]);
for (const head of ['', '## ', '- ', '> ']) {
  const md = head + '甲 **乙** 丙丁', then = (keys, want) => CASES.push([md, '丁', ['End', ...keys, '打申'], head + want]);
  then([...left(3), 'Backspace'], '甲 **乙**申'); then(['Alt+Backspace'], '甲 **乙** 申'); then(Array(3).fill('Alt+Backspace'), '甲 申'); then(['Meta+Backspace'], '申'); then(['Control+k'], '甲 **乙** 丙丁申');
  CASES.push([md, '甲', ['Home', 'Control+k', '打申'], head + '申'], [md, '甲', ['Home', 'Alt+Delete', '打申'], head + '申 **乙** 丙丁']);
}
CASES.push(['- 甲乙\n- 丙丁', '乙', ['End', 'Meta+Backspace', '打申'], '- 申\n- 丙丁'], ['甲 $x^2$ 丁', '式', ['Home', 'Shift+End', 'Backspace', '打申'], '申'],
  ...['Backspace', 'Alt+Backspace', 'Meta+Backspace'].flatMap((key) => [
    [TWO, '乙', ['Home', key], '甲\n乙丙\n丁戊\n\n己'], [TWO, '丁', ['Home', key], '甲\n\n乙丙丁戊\n\n己'], [CODE, '乙', ['Home', key], CODE], [CODE, '戊', ['Home', key], CODE], [CODE, '戊', ['Delete', key, key, '打申'], '甲\n\n```js\n乙丙\n申\n```\n\n己'],
    ['甲\n\n| 乙 | 丁 |\n| --- | --- |\n| 戊 | 庚 |\n丙', '丙', ['Home', key], '甲\n\n| 乙 | 丁 |\n| --- | --- |\n| 戊 | 庚 |\n丙'], ['甲\n\n$$\nx\n$$\n丙', '丙', ['Home', key], '甲\n\n$$\nx\n$$\n丙'], ['甲\n\n---\n丙', '丙', ['Home', key], '甲\n\n---\n丙'],
    ['甲\n\n> - 乙丙\n> - 丁戊\n\n己', '乙', ['Home', key, key], '甲\n- 乙丙\n> - 丁戊\n\n己']]),
  ...['Delete', 'Alt+Delete', 'Control+k'].flatMap((key) => [[TWO, '丙', ['End', key], '甲\n\n乙丙丁戊\n\n己'], [TWO, '戊', ['End', key], '甲\n\n乙丙\n丁戊\n己'], [CODE, '丁', ['End', key], CODE], ['甲\n```js\n乙\n```', '甲', ['End', key], '甲\n```js\n乙\n```']]),
  [TWO, '乙', ['Control+k'], '甲\n\n乙\n丁戊\n\n己'], ['- 甲乙\n\n  丙丁戊', '丁', ['Control+k'], '- 甲乙\n\n  丙丁'], ['  甲乙丙\n丁', '甲', ['Alt+Backspace', '打申'], '  申乙丙\n丁'],
  [TWO, '丙', ['End', 'Meta+Backspace', 'Meta+Backspace', '打申'], '甲\n申\n丁戊\n\n己'],
  // 選取停在表格旁邊、沒選到裡面的字：表格留著，中間的空行也留著
  [TABLE, '乙', [...right(2), '打申'], TABLE.replace('乙', '乙申')], [TABLE, '乙', [...right(2), 'Backspace'], TABLE], [TABLE, '寅', ['Home', ...left(2), '打申'], TABLE.replace('寅', '申寅')]);

/* 項目一開頭就是連結、粗體：前面的編輯框是空的，裡面墊著一個看不見的字，不能算進位置 */
for (const [md, shown] of [['- [乙丙](https://example.com) 丁\n\n己', '[乙丙](https://example.com)'], ['> **乙丙** 丁\n\n己', '**乙丙**'], ['[乙丙](https://example.com) 丁\n\n己', '[乙丙](https://example.com)']])
  CASES.push([md, '丁', ['Home', ...right(2), '打申'], md.replace('乙丙', '申')], [md, '丁', ['Home', ...right(2), 'Backspace', '打申'], md.replace(shown, '申')], [md, '丁', ['Home', ...right(2), 'Enter'], md.replace(shown, md[0] === '[' ? '\n' : '\n' + md.slice(0, 2)).replace('- \n- ', '- \n- ')]);
/* 表格裡選取超出一格。格子兩邊的空白不影響內容，比的時候不算 */
const CELLS = '| 甲乙 | 丙 |\n| --- | --- |\n| 丁 | 戊己 |\n\n庚';
CASES.push([CELLS, '乙', [...left(3), '打申'], CELLS.replace('甲乙', '申')], [CELLS, '乙', [...left(3), 'Backspace', '打申'], CELLS.replace('甲乙', '申')], [CELLS, '乙', [...right(2), '打申'], CELLS.replace('甲乙 | 丙', '甲乙申 |  ')], [CELLS, '乙', [...right(2), 'Meta+x'], CELLS.replace('| 丙', '|  ')], [CELLS, '己', ['Shift+ArrowUp', '打申'], '?'], [CELLS, '乙', [...right(2), '組申'], CELLS.replace('甲乙 | 丙', '甲乙申 |  ')]);

CASES.push(['| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n戊', '戊', ['Backspace', 'Backspace', '打申'], '| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁申 |']);   // 刪掉表格下面的空段，游標進最後一格

/* ⌃K 只刪到這一項、這一段的結尾，不會一路刪到後面幾項；剛開檔、還沒點內文就按也一樣 */
CASES.push(['甲\n- 乙丙丁戊\n- 己\n庚', '丙', ['Control+k'], '甲\n- 乙丙\n- 己\n庚'], ['## 甲 **乙** 丙丁\n戊己\n辛', '丙', ['Control+k'], '## 甲 **乙** 丙\n戊己\n辛'], ['- 甲乙\n```\n己庚\n```\n辛', '乙', ['Control+k'], '- 甲乙\n```\n己庚\n```\n辛'], ['> 甲乙\n> 丙丁\n\n戊', '甲', ['Control+k', '打申'], '> 甲申\n> 丙丁\n\n戊'], ['甲\n1. 乙丙\n2. 丁戊\n己', '戊', ['End', 'Control+k'], '甲\n1. 乙丙\n2. 丁戊\n己'], ['- [ ] 甲乙\n- [ ] 丙丁\n戊', '甲', ['Control+k', '打申'], '- [ ] 甲申\n- [ ] 丙丁\n戊'],
  ['甲乙\n丙丁', '', ['Control+d', '打申'], '申乙\n丙丁'], ['甲乙\n丙丁', '', ['Control+k', '打申'], '申\n丙丁'], ['甲乙\n\n- 丙丁', '', ['Meta+Backspace', 'Alt+Delete', '打申'], '申\n\n- 丙丁']);
/* 選取從程式碼裡面跨出圍欄：接著打的字留在最後一行程式碼，圍欄自成一行；還沒寫結尾圍欄的，最後兩行照常可以接起來 */
const FENCE = '```\n甲乙\n```\n丙丁\n戊';
CASES.push(...['Backspace', 'Meta+x', '打申'].map((key) => [FENCE, '甲', ['Shift+ArrowDown', 'Shift+ArrowDown', key, ...(key === '打申' ? [] : ['打申'])], '```\n甲申\n```\n戊']), ['```\n丙丁\n```\n\n庚辛', '丁', ['Shift+ArrowRight', 'Backspace'], '```\n丙丁\n```\n\n庚辛'], ['```\n丙丁\n```\n\n庚辛', '丁', ['Shift+ArrowRight', '打申'], '```\n丙丁申\n```\n\n庚辛'], ['```\n丙丁\n```\n\n庚辛', '丁', ['Shift+ArrowRight', '組申'], '```\n丙丁申\n```\n\n庚辛'],
  ...['Delete', 'Alt+Delete', 'Control+k'].map((key) => ['甲\n```js\n乙丙\n丁戊', '丙', ['End', key], '甲\n```js\n乙丙丁戊']), ...['Backspace', 'Alt+Backspace'].map((key) => ['甲\n```js\n乙丙\n丁戊', '丁', ['Home', key], '甲\n```js\n乙丙丁戊']));
/* 分隔線和上面的文字之間一定要留空行，否則重新開檔會變成標題 */
CASES.push(['甲\n\n---\n乙', '甲', [...right(2), 'Backspace'], '甲\n\n---\n乙'], ['甲乙\n\n---\n\n庚辛', '乙', ['Shift+ArrowDown', 'Shift+ArrowDown', '打申'], '甲乙申\n\n---\n\n庚辛'], ['甲\n\n---\n乙', '甲', ['End', 'Delete'], '甲\n\n---\n乙'], ['甲乙\n\n---\n\n庚辛', '庚', ['Home', ...left(6), 'Backspace', '打申'], '?']);
/* 換行在段落的最後面：接著打的字在新的一行，⌫ 刪掉的是換行 */
CASES.push(['甲乙\n丙', '乙', ['Shift+Enter', '打申'], '甲乙\n申\n丙'], ['甲乙\n丙', '乙', ['Shift+Enter', 'Backspace'], '甲乙\n丙'], ['甲乙\n丙', '乙', ['Shift+Enter', '組申'], '甲乙\n申\n丙'], ['甲\n```js\n乙丙\n丁戊', '戊', ['Enter', '打申'], '甲\n```js\n乙丙\n丁戊\n申'], ['甲\n```js\n乙丙\n丁戊', '戊', ['Enter', 'Backspace'], '甲\n```js\n乙丙\n丁戊']);

/* 點擊與游標：同一次點擊只處理一次；表格外框、文件設定、清單復原之後，接著打的字都在游標的地方 */
const FOUR = '| 甲乙 | 丙 |\n| --- | --- |\n| 丁 | 戊己 |\n\n庚';
CASES.push(['```js\n丙丁\n戊\n```\n\n> ## 己庚\n> 辛壬\n\n- 癸子\n- 甲\n\n寅', '戊', ['點壬', '打申'], '```js\n丙丁\n戊\n```\n\n> ## 己庚\n> 辛壬申\n\n- 癸子\n- 甲\n\n寅'], ['```js\n丙丁\n戊\n```\n\n> ## 己庚\n> 辛壬\n\n- 癸子\n- 甲\n\n寅', '戊', ['點壬', 'Backspace'], '```js\n丙丁\n戊\n```\n\n> ## 己庚\n> 辛\n\n- 癸子\n- 甲\n\n寅'],
  ['1. 請見[這裡](https://example.com)的說明\n2. 丁\n\n庚', '見', ['打申'], '1. 請見申[這裡](https://example.com)的說明\n2. 丁\n\n庚'], ['- 甲[乙丙](https://example.com) 丁', '甲', ['打申'], '- 甲申[乙丙](https://example.com) 丁'],
  [FOUR, '己', ['ArrowRight', '打申'], FOUR.replace('戊己', '戊己申')], [FOUR, '己', ['ArrowRight', 'Backspace'], FOUR.replace('戊己', '戊')], [FOUR, '己', ['ArrowRight', '組申'], FOUR.replace('戊己', '戊己申')], [FOUR, '甲', ['ArrowLeft', 'ArrowLeft', '打申'], FOUR.replace('甲乙', '申甲乙')],
  ['---\ntitle: 甲乙\nkey: 丙\n---\n\n丙丁', '甲', ['打申'], '---\ntitle: 甲申乙\nkey: 丙\n---\n\n丙丁'], ['---\ntitle: 甲乙\nkey: 己\n---\n\n丙丁', '己', ['Delete', 'Shift+ArrowRight', '打申'], '---\ntitle: 甲乙\nkey: 己申\n---\n\n丙丁'],
  ...['- ', '1. ', '- [ ] ', '> '].map((head) => [head + '甲乙丙丁\n\n寅', '乙', ['Enter', 'Meta+z', '打申'], head + '甲乙申丙丁\n\n寅']));

const HALF = Math.ceil(CASES.length / 3);
for (const k of [0, 1, 2]) test(`刪除鍵 ${k + 1}／3`, () => withApp(async ({ page, context }) => {
  const cdp = await context.newCDPSession(page), wrong = [];
  for (const [md, ch, keys, want] of CASES.slice(k * HALF, (k + 1) * HALF)) {
    await page.evaluate(async (md) => { const id = 'd' + files.length; files.push({ id, name: id, content: md }); switchFile(id); await saveNow(); }, md); await page.waitForTimeout(50);
    const place = (ch) => page.evaluate((ch) => {
      if (!ch) return [0, 0];
      if (ch === '式') { const b = editor.querySelector('.katex-html').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }
      const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf(ch); if (k < 0 || n.parentElement.closest('.cp162-source-shadow') || !n.parentElement.getClientRects().length) continue; const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); return [b.right - 3, b.top + b.height / 2]; }
    }, ch);
    const [x, y] = await place(ch);
    if (ch) await page.mouse.click(x, y); else await page.evaluate(() => editor.focus()); await page.waitForTimeout(40);
    for (const key of keys) {
      if (key[0] === '點') await page.mouse.click(...await place(key.slice(1)), { delay: 15 });
      else if (key[0] === '打') await page.keyboard.type(key.slice(1));
      else if (key[0] === '組') { await cdp.send('Input.imeSetComposition', { text: 'ㄕ', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: key.slice(1) }); }
      else { if (key === 'Delete' && keys[0] === key && ch === '戊') await page.keyboard.press('Home'); await page.keyboard.press(key); }
      await page.waitForTimeout(30);
    }
    const [got, view, back] = await page.evaluate(() => { const got = serialize(); commitMathEdit(); exitTableEdit(); deactivate(true); const view = editor.innerText; for (let n = 0; n < 12 && undoStack.length; n++) cmdUndo(); return [got, view, serialize()]; });
    const cells = (s) => (s.includes('| --- |') ? s.replace(/ *\| */g, '|') : s), words = (s) => [...s.replace(/[^\u4e00-\u9fff]/g, '')].sort().join('');
    if ((want !== '?' && cells(got) !== cells(want)) || back !== md || words(view) !== words(got)) wrong.push([md, ch + ' ' + keys.join(' '), '得到', got, '應該', want, ...(back === md ? [] : ['復原後', back]), ...(words(view) === words(got) ? [] : ['畫面', view])]);
  }
  assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
}));
