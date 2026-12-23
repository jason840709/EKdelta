/* 頁面忙碌時點一下馬上按鍵（真的滑鼠、鍵盤與輸入法事件），結果要和慢慢來相同：字不會不見，也不會刪到別的地方。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const DOC = '# 標題一二三四五\n\n一般段落文字甲乙\n\n- 清單甲乙丙丁\n- 第二項內容文字\n  - 巢狀子項目\n\n> 引言第一行內容\n> 引言第二行內容\n\n## 有 **粗體** 的標題\n\n結尾';
const PLACES = ['標題一', '一般段', '清單甲', '巢狀子', '引言第二'];
const KEYS = {
  打字: (p) => [p.keyboard.type('XY')], 倒退: (p) => [p.keyboard.press('Backspace')], 刪除: (p) => [p.keyboard.press('Delete')], 換行打字: (p) => [p.keyboard.press('Enter'), p.keyboard.type('Q')],
  往下打字: (p) => [p.keyboard.press('ArrowDown'), p.keyboard.type('Q')], 往右打字: (p) => [p.keyboard.press('ArrowRight'), p.keyboard.type('Q')],
  組字: (p, ime) => [ime.send('Input.imeSetComposition', { text: 'ㄓ', selectionStart: 1, selectionEnd: 1 }), ime.send('Input.imeSetComposition', { text: 'ㄓㄨㄥ', selectionStart: 3, selectionEnd: 3 }), ime.send('Input.insertText', { text: '中文' })],
};

test('點一下馬上按鍵，和慢慢來一樣', { timeout: 110_000 }, () => withApp(async ({ page, context }) => {
  const ime = await context.newCDPSession(page), rest = (ms) => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
  await page.evaluate((text) => { files.push({ id: 'q', name: 'q.md', content: text }, { id: 'other', name: 'o.md', content: '' }); }, DOC);
  const once = async (place, act, busy) => {
    await page.evaluate(async (text) => { commitMathEdit(); deactivate(true); getSelection().removeAllRanges(); document.activeElement?.blur(); switchFile('other'); files.find((f) => f.id === 'q').content = text; switchFile('q'); await new Promise((r) => setTimeout(r, 60)); }, DOC);
    const at = await page.evaluate((text) => { const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode()) && !n.data.includes(text)); const r = document.createRange(), k = n.data.indexOf(text) + text.length; r.setStart(n, k); r.setEnd(n, k); const b = r.getBoundingClientRect(); return [b.left + 3, b.top + b.height / 2]; }, place);
    if (busy) await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 120); }); });
    const click = [page.mouse.move(...at), page.mouse.down(), page.mouse.up()];
    if (!busy) { await Promise.all(click); await rest(100); }
    await Promise.all([...click, ...KEYS[act](page, ime)]); await rest(100);
    return page.evaluate(() => { commitMathEdit(); deactivate(true); return serialize(); });
  };
  for (const place of PLACES) for (const act of Object.keys(KEYS)) assert.equal(await once(place, act, true), await once(place, act, false), `點在「${place}」後面，${act}`);
  assert.deepEqual(page.errors, []);
}));
