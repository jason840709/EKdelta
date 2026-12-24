/* 游標停在粗體、連結、公式等標記的正前方或正後方時打字、組字、刪除：字要出現在看到的位置，其他內容一個字都不變。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const MARKS = { 粗體: ['**甲乙丙**'], 行內碼: ['`abc`'], 刪除線: ['~~甲乙~~'], 公式: ['$x^2$'], 上色: ['<span style="color:red">紅字</span>'], 粗斜: ['***甲乙***'] };
const PLACES = { 內文: ['前面 ', ' 後面'], 緊鄰: ['前', '後'], 標題: ['# 前面 ', ' 後面'], 清單: ['- 前面 ', ' 後面'], 引言: ['> 前面 ', ' 後面'], 段尾: ['前面 ', ''], 段首: ['', ' 後面'] };

test('標記邊界的打字', { concurrency: 2 }, async (t) => {
  const some = (names) => t.test(names.join('、'), () => withApp(async ({ page }) => {
    const cdp = await page.context().newCDPSession(page), problems = []; let count = 0;
    const edges = () => page.evaluate(() => { const b = document.querySelector('#editor :is([data-si],[data-mi])').getClientRects(), f = b[0], l = b[b.length - 1]; return { front: [f.left - 1, f.top + f.height / 2], back: [l.right + 1, l.top + l.height / 2], inside: [f.left + f.width / 2 + 2, f.top + f.height / 2] }; });
    for (const place of names) for (const [mark, [token]] of Object.entries(MARKS)) for (const how of ['後緣', '前緣', 'Enter']) for (const act of ['打字', '組字', '慢打']) {
      const [a, z] = PLACES[place], raw = a + token + z; if (how === 'Enter' && (mark === '上色' || mark === '公式')) continue;
      await page.evaluate((c) => { const id = 'e' + files.length; files.push({ id, name: 'x', content: c + '\n\n結尾' }); switchFile(id); }, raw); await rest(40);
      const at = await edges();
      if (how === 'Enter') { await page.mouse.click(...at.inside); await rest(40); await page.keyboard.press('Enter'); } else await page.mouse.click(...(how === '後緣' ? at.back : at.front));
      await rest(act === '慢打' ? 250 : 30);
      if (act === '組字') { await cdp.send('Input.imeSetComposition', { text: 'ㄅㄚ', selectionStart: 2, selectionEnd: 2 }); await rest(10); await cdp.send('Input.insertText', { text: '新字' }); } else await page.keyboard.type('新字', { delay: act === '慢打' ? 60 : 0 });
      await rest(60);
      const got = (await page.evaluate(() => serialize())).replace(/\n\n結尾$/, ''), where = got.indexOf('新字'), want = how === '前緣' ? a.length : a.length + token.length, slack = token.search(/[^*`~]/); count++;
      /* 清單、引言裡按 Enter 是下一個項目：從點的地方分成兩項，標記各自成對，新字在第二項的開頭 */
      const item = how === 'Enter' && { 清單: '- ', 引言: '> ' }[place], mark2 = token.slice(0, slack), core = token.slice(slack, -slack);
      const split = (typed) => [...core].map((_, k) => `${a}${mark2}${core.slice(0, k)}${mark2}\n${item}${typed}${mark2}${core.slice(k)}${mark2}${z}`).slice(1);
      /* 貼著標記時，放在標記裡或外都算對；重點是字在、其他不變 */
      if (item ? !split('新字').includes(got) : got.replace('新字', '') !== raw || Math.abs(where - want) > Math.max(1, slack) + (mark === '上色' ? 26 : 0)) problems.push(`${place} ${mark} ${how} ${act}：${raw} → ${got}`);
      if (act === '打字') { await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await rest(30); const back = (await page.evaluate(() => serialize())).replace(/\n\n結尾$/, ''); if (item ? !split('').includes(back) : back !== raw) problems.push(`${place} ${mark} ${how} 刪回去：${raw} → ${back}`); }
    }
    assert.deepEqual(problems.slice(0, 40), [], `${count} 種裡錯 ${problems.length}`); assert.ok(count > 20); assert.deepEqual(page.errors, []);
  }));
  await Promise.all([some(['內文', '段首']), some(['緊鄰', '標題']), some(['清單', '引言', '段尾'])]);
});
