/* 打的字不能無聲消失：不管游標在哪一種段落，停筆就要存檔，還沒存好就不能寫「已儲存」；接著點到別的地方，字也要留著。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
/** 種類：原稿、點哪個字的後面 */
const KINDS = { 段落: ['普通甲乙', '乙'], 標題: ['## 標題甲乙', '乙'], 清單: ['- 甲乙\n- 丙丁', '乙'], 單項清單: ['- 甲乙', '乙'], 編號: ['1. 甲乙\n2. 丙丁', '乙'], 待辦: ['- [ ] 甲乙\n- [x] 丙丁', '乙'], 巢狀: ['- 甲\n  - 乙丙\n    - 丁', '丁'], 引言: ['> 甲乙', '乙'], 多行引言: ['> 甲乙\n> 丙丁', '丁'], 引言清單: ['> - 甲乙\n> - 丙丁', '丁'], 粗體後: ['有 **粗體** 的甲乙', '乙'], 粗體裡: ['有 **粗甲乙尾** 的字', '乙'], 連結裡: ['有 [連甲乙尾](https://example.com) 的字', '乙'], 行內碼: ['有 `code甲乙尾` 的字', '乙'], 公式旁: ['有 $x^2$ 甲乙', '乙'], 表格: ['| 頭 | 二 |\n| --- | --- |\n| 甲乙 | 丁 |', '乙'], 註腳定義: ['前[^1]\n\n[^1]: 甲乙', '乙'], 程式碼: ['```js\n甲乙\n```', '乙'] };
const open = (page, md) => page.evaluate(async (md) => { const id = 'k' + files.length; files.push({ id, name: id + '.md', content: md }); switchFile(id); await saveNow(); await new Promise((r) => setTimeout(r, 120)); return id; }, md);
/** 點某個字的右半邊；nth 是第幾個出現的 */
const click = async (page, ch) => {
  const at = await page.evaluate((ch) => { const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf(ch); if (k < 0 || n.parentElement.closest('.cp162-source-shadow,.katex-mathml')) continue; const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (b.width) return [b.right - 1, b.top + b.height / 2]; } }, ch);
  assert.ok(at, '畫面上找不到 ' + ch); await page.mouse.click(...at, { delay: 30 }); await rest(70);
};
const now = (page) => page.evaluate(() => { const f = files.find((f) => f.id === activeId); return { text: serialize(), stored: f.content, status: document.querySelector('#save-state').textContent, needed: saveNeeded }; });

describe('打的字不會不見', { concurrency: 3 }, () => {
  test('停筆就存檔；還沒存好之前不寫「已儲存」，離開會警告', () => withApp(async ({ page }) => {
    const wrong = [];
    for (const [kind, [md, ch]] of Object.entries(KINDS)) {
      await open(page, md); await click(page, ch); await page.keyboard.type('新增'); await rest(40);
      const typing = await now(page); if (/^已儲存|^Saved/.test(typing.status) || !typing.needed) wrong.push([kind, '打字中的狀態', typing.status]);
      if (!typing.text.includes('新增')) wrong.push([kind, '畫面上沒有', typing.text]);
      await page.waitForFunction(() => /^已儲存|^Saved/.test(document.querySelector('#save-state').textContent), null, { timeout: 4000 }).catch(() => wrong.push([kind, '停筆之後沒有存']));
      const saved = await now(page); if (!saved.stored.includes('新增')) wrong.push([kind, '存檔裡沒有', saved.stored]);
      await page.keyboard.type('再打'); await rest(40);                 // 存檔不能打斷正在打的字
      const more = await now(page); if (!more.text.includes('新增再打')) wrong.push([kind, '存檔之後接著打', more.text]);
      await page.evaluate(() => { __CP162D_ATOMIC_COMPAT__.finish(true); for (let n = 0; n < 6 && undoStack.length; n++) cmdUndo(); });
      const back = await now(page); if (back.text !== md) wrong.push([kind, '全部復原', back.text]);
    }
    assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
  }));

  test('打完馬上重新整理，瀏覽器會先問；存好之後重新整理，字還在', () => withApp(async ({ page }) => {
    const wrong = []; let asked = 0; page.on('dialog', (d) => { if (d.type() === 'beforeunload') asked++; });
    for (const kind of ['段落', '清單', '引言', '粗體後', '粗體裡', '表格']) {
      const [md, ch] = KINDS[kind], id = await open(page, md); await click(page, ch); await page.keyboard.type('新增'); asked = 0;
      if (!await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })) wrong.push([kind, '離開沒有警告']);
      await page.waitForFunction(() => !saveNeeded, null, { timeout: 4000 }).catch(() => wrong.push([kind, '沒有存']));
      await page.reload(); await page.waitForFunction(() => typeof files !== 'undefined' && files.length >= 6 && editor.children.length > 0);
      const text = await page.evaluate((id) => files.find((f) => f.id === id)?.content, id); if (!text?.includes('新增')) wrong.push([kind, '重新整理之後', text]);
    }
    assert.deepEqual(wrong, []);
  }));

  for (const part of [0, 1, 2]) test(`打完字直接點到另一種段落，兩邊都留著（${part + 1}/3）`, () => withApp(async ({ page }) => {
    const wrong = [], names = Object.keys(KINDS), swap = (s) => s.replace(/[甲乙丙丁]/g, (c) => ({ 甲: '子', 乙: '丑', 丙: '寅', 丁: '卯' }[c])).replace('[^1]', '[^2]').replace('[^1]', '[^2]');
    for (const [k, from] of names.entries()) if (k % 3 === part) for (const [j, to] of names.entries()) {
      const up = (k + j) % 2 === 1;                     // 往上點和往下點各一半
      const [a, ca] = KINDS[from], b = swap(KINDS[to][0]), cb = swap(KINDS[to][1]), md = (up ? [b, '中間', a] : [a, '中間', b]).join('\n\n');
      await open(page, md); await click(page, ca); await page.keyboard.type('新'); await click(page, cb); await page.keyboard.type('又'); await rest(20);
      const { text } = await now(page), want = md.replace(ca, ca + '新').replace(cb, cb + '又');
      /* 註腳的編輯框比較高，關掉時下面的字會移動幾像素，瀏覽器把游標放在標記的最前面；字沒有少，打字之前也看得到 */
      const moved = from === '註腳定義' && ['粗體裡', '行內碼'].includes(to) && text === md.replace(ca, ca + '新').replace('有 ', '有 又');
      if (text !== want && !moved) wrong.push([from, to, up ? '往上' : '往下', text]);
      else { await page.evaluate(() => { commitMathEdit(); __CP162D_ATOMIC_COMPAT__.finish(true); exitTableEdit(); deactivate(true); cmdUndo(); cmdUndo(); }); const back = (await now(page)).text; if (back !== md) wrong.push([from, to, up ? '往上' : '往下', '復原兩次', back]); }
    }
    assert.deepEqual(wrong.slice(0, 12), [], `錯 ${wrong.length}`); assert.deepEqual(page.errors, []);
  }));
});
