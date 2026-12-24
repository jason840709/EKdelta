/* 選取一段字再打字、刪除、貼上、剪下、組字、按 Enter，以及游標停在標記邊界時打字。
   標準答案是畫面上看到的字：把看到的字直接改掉，和程式改完原稿再畫出來的，必須相同。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const DOCS = ['# Alpha Beta Gamma', '## 研究 **背景** 說明', '甲乙丙丁戊', '前面 **粗體字** 後面', '前*斜體*後', '前 `code x` 後', '前 [連結字](http://e.org "題") 後', '前 ~~刪掉~~ ==標記== 後',
  '公式 $x^2$ 後面', '色 <span style="color:red">紅字</span> 後', '跳脫 \\*星\\* 後', '- 清單一二', '- 清 **單粗體** 尾', '1. 編號一二', '- [ ] 待辦事項', '> 引言文字', '> 引 **言粗** 尾', '- 外層\n  - 內層文字', '第一行\n第二行字', '引用 [[1]] 後面'];
const PAIRS = [['甲乙丙丁', '戊己庚辛'], ['前 **粗體字** 後', '次 *斜體字* 尾'], ['# 標題文字', '內文文字'], ['- 項目一字', '- 項目二字'], ['內文文字', '- 清單文字'], ['> 引言一字', '> 引言二字'], ['前面文字', '中間一段', '後面 `碼碼` 字']];

/** 在頁面裡執行：每一種文件 × 每一種範圍 × 每一種動作。 */
const run = async ({ list, actions, step, joined }) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), problems = []; let count = 0;
  const plain = (s) => s.replace(/[\u200b\s]+/g, '');
  /** 看得到的字，跳過公式裡重複的部分。 */
  const letters = () => { const all = [], w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.lang-tag,annotation,.katex-mathml,.cp162-source-shadow') || !n.parentElement.getClientRects().length ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) }); let t; while ((t = w.nextNode())) for (let i = 0; i < t.length; i++) if (!/[\u200b\s]/.test(t.data[i])) all.push([t, i]); return all; };
  const show = (md) => { deactivate(true); commitMathEdit(); files.push({ id: 's' + files.length, name: 'x', content: md }); switchFile(files.at(-1).id); return new Promise((r) => requestAnimationFrame(() => setTimeout(r))); };   // 清單的合併顯示在下一格畫面才做完
  const seen = () => { mountDoc(serialize()); __CP162_CONTAINER_AST__.apply(); return letters().map(([t, i]) => t.data[i]).join(''); };
  for (const md of list) {
    await show(md); const all = letters().length;
    for (let a = 0; a < all; a += step) for (const len of [1, 2, 4, all]) {
      if (a + len > all && len !== all) continue; if (len === all && a) continue;
      if (joined) { const n = plain(md.split('\n\n')[0].replace(/[*`#>-]/g, '')).length; if (!(a < n && a + len > n)) continue; }
      for (const act of actions) {
        await show(md); const c = letters(), word = c.map(([t, i]) => t.data[i]), [s, e] = [c[a], c[a + len - 1]];
        if ([s, e].some(([t]) => t.parentElement.closest('.katex,.md-math'))) continue;   // 公式點下去是開公式編輯，不從中間選
        editor.focus(); getSelection().setBaseAndExtent(s[0], s[1], e[0], e[1] + 1); await wait(0);
        const clip = new DataTransfer(), key = (k) => editor.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        let put = '';
        if (act === '打字') { put = 'Ｑ'; if (editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: put, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, put); }
        else if (act === '刪除') key('Backspace');
        else if (act === '貼上') { put = 'ＰＰ'; clip.setData('text/plain', put); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true })); }
        else if (act === '剪下') document.activeElement.dispatchEvent(new ClipboardEvent('cut', { clipboardData: clip, bubbles: true, cancelable: true }));
        else if (act === 'Enter') key('Enter');
        await wait(0); count++;
        const raw = serialize(), got = seen(), want = word.slice(0, a).join('') + put + word.slice(a + len).join(''), at = `${JSON.stringify(md)} 選「${word.slice(a, a + len).join('')}」${act}`;
        if (got !== want) problems.push(`${at} → ${JSON.stringify(raw)}　看到「${got}」應是「${want}」`);
        if (act === '剪下') { await show(clip.getData('text/plain')); const cut = letters().map(([t, i]) => t.data[i]).join(''); if (cut !== word.slice(a, a + len).join('')) problems.push(`${at}：剪貼簿 ${JSON.stringify(clip.getData('text/plain'))}`); continue; }
        if (act === '刪除' || act === '打字') { await show(md); const c2 = letters(); getSelection().setBaseAndExtent(c2[a][0], c2[a][1], c2[a + len - 1][0], c2[a + len - 1][1] + 1); key('Backspace'); cmdUndo(); if (serialize() !== md) problems.push(`${at} 復原 → ${JSON.stringify(serialize())}`); }
      }
    }
  }
  return { count, problems };
};
const check = async (page, options) => { const { count, problems } = await page.evaluate(run, options); assert.deepEqual(problems.slice(0, 12), [], `${count} 種裡錯 ${problems.length}`); assert.ok(count > 30, `只測了 ${count} 種`); assert.deepEqual(page.errors, []); return count; };

test('選取範圍', { concurrency: 2 }, async (t) => {
  await Promise.all([
    t.test('段落裡選一段：刪除、打字', () => withApp(({ page }) => check(page, { list: DOCS, actions: ['刪除', '打字'], step: 3 }))),
    t.test('段落裡選一段：貼上、剪下、Enter', () => withApp(({ page }) => check(page, { list: DOCS, actions: ['貼上', '剪下', 'Enter'], step: 3 }))),
    t.test('跨段選取', () => withApp(({ page }) => check(page, { list: PAIRS.map((p) => p.join('\n\n')), actions: ['刪除', '打字', '貼上', '剪下', 'Enter'], step: 1, joined: true }))),
  ]);
});

test('全選：複製拿到整份原稿，刪除後是空的，剪下再貼回一樣', () => withApp(async ({ page }) => {
  const docs = ['## 標題\n\n內文甲\n\n尾', '- 甲\n- 乙\n\n尾', '> 甲\n\n尾', '**粗** 後\n\n尾**粗**', '1. 甲\n2. 乙', '- [ ] 甲\n- [x] 乙', '甲\n\n```js\nx\n```', '```js\nx\n```\n\n甲', '| a | b |\n| - | - |\n| 1 | 2 |\n\n尾', '甲\n\n| a | b |\n| - | - |\n| 1 | 2 |', '| a | b |\n| - | - |\n| 1 | 2 |', '$$\nx\n$$\n\n尾', '尾\n\n$$\nx\n$$', '[連結](http://a.b) 後\n\n看[連結](http://a.b)'], wrong = [];
  const clip = (type, text = '') => page.evaluate(([type, text]) => { const t = new DataTransfer(); if (text) t.setData('text/plain', text); (document.activeElement ?? editor).dispatchEvent(new ClipboardEvent(type, { clipboardData: t, bubbles: true, cancelable: true })); return t.getData('text/plain'); }, [type, text]);
  for (const md of docs) for (const act of ['複製', '剪下再貼回', '刪除', '打字']) {
    await page.evaluate(async (md) => { const id = 'all' + files.length; files.push({ id, name: 'x.md', content: md }); switchFile(id); editor.focus(); await new Promise((r) => setTimeout(r, 60)); }, md);
    await page.keyboard.press('Meta+a'); await page.waitForTimeout(60); let want = md, got;
    if (act === '複製') got = await clip('copy');
    else { if (act === '剪下再貼回') { const text = await clip('cut'); if (await page.evaluate(() => serialize()) !== '') wrong.push([md, '剪下後還有內容']); await clip('paste', text); } else { want = act === '刪除' ? '' : '字'; if (want) await page.keyboard.type(want); else await page.keyboard.press('Backspace'); } await page.waitForTimeout(60); got = await page.evaluate(() => { commitMathEdit(); exitTableEdit(); deactivate(true); return serialize(); }); }
    if (got !== want) wrong.push([act, md, got]);
  }
  assert.deepEqual(wrong, []);
}));
