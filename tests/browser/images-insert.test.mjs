/* 貼上與拖放圖片：圖要落在游標或放開的地方，選到的字被換掉。
   1.3.2 在粗體、清單等局部編輯框裡貼圖，圖會無聲消失；拖到標題或粗體裡，位置會差好幾個字。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

/* 〔圖〕是點一下或拖放時應該出現的位置；選取的是「丙」。改動：選取後貼上的結果，沒寫就是把丙換掉 */
const cases = {
  一般段落: '甲乙〔圖〕丙丁\n\n尾', 標題: '# 甲乙〔圖〕丙丁\n\n尾', 粗體: '前面 **甲乙〔圖〕丙丁** 後面\n\n尾', 粗體開頭: '**甲乙〔圖〕丙丁** 後面\n\n尾', 連結: '看[甲乙〔圖〕丙丁](http://a.b)後\n\n尾',
  清單: '- 甲乙〔圖〕丙丁\n- 戊\n\n尾', 編號清單: '1. 一\n2. 甲乙〔圖〕丙丁\n\n尾', 待辦: '- [ ] 甲乙〔圖〕丙丁\n\n尾', 巢狀清單: '- 一\n  - 甲乙〔圖〕丙丁\n- 戊\n\n尾', 引言: '> 甲乙〔圖〕丙丁\n> 戊\n\n尾', 引言裡的清單: '> - 甲乙〔圖〕丙丁\n> - 戊\n\n尾',
  硬換行: '一行  \n甲乙〔圖〕丙丁\n三行\n\n尾', 粗體後面: '**前** 甲乙〔圖〕丙丁\n\n尾',
};
const picture = `(async () => { const c = document.createElement('canvas'); c.width = c.height = 2; const blob = await new Promise((r) => c.toBlob(r)), t = new DataTransfer(); t.items.add(new File([blob], '圖.png', { type: 'image/png' })); return t; })()`;
const result = (page) => page.evaluate(() => serialize().replace(/!\[圖\]\(data:image[^)]*\)/g, '〔圖〕'));
async function open(page, md) {
  await page.evaluate(async (md) => { settings.imgMode = 'embed'; const id = 'p' + files.length; files.push({ id, name: 'x.md', content: md }); switchFile(id); await new Promise((r) => setTimeout(r, 200)); }, md);
}
/** 「丙」在畫面上的位置：左緣、右緣、中線 */
const target = (page) => page.evaluate(() => {
  const walk = document.createTreeWalker(editor, 4);
  for (let n; (n = walk.nextNode());) { const i = n.data.indexOf('丙'); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); return [b.left, b.right, b.top + b.height / 2]; } }
});
const paste = (page) => page.evaluate(async (make) => { const t = await eval(make), at = document.activeElement; (at && editor.contains(at) ? at : editor).dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 250)); }, picture);
const drop = (page, x, y) => page.evaluate(async ([make, x, y]) => { const t = await eval(make); document.elementFromPoint(x, y).dispatchEvent(new DragEvent('drop', { dataTransfer: t, clientX: x, clientY: y, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 250)); }, [picture, x, y]);

for (const how of ['點一下再貼', '選取再貼', '拖放', '正在編輯別段時拖放']) test(how, () => withApp(async ({ page }) => {
  const wrong = [];
  for (const [name, want] of Object.entries(cases)) {
    const md = want.replace('〔圖〕', ''); await open(page, md);
    const [left, right, y] = await target(page);
    if (how === '點一下再貼') { await page.mouse.click(left + 1, y); await page.waitForTimeout(120); await paste(page); }
    if (how === '選取再貼' && name === '連結') {   // 在連結上按住滑鼠移動，瀏覽器當成拖曳連結，選不到字
      await page.evaluate(() => { const a = editor.querySelector('a').firstChild, i = a.data.indexOf('丙'); editor.focus(); getSelection().setBaseAndExtent(a, i, a, i + 1); }); await page.waitForTimeout(120); await paste(page);
    } else if (how === '選取再貼') { await page.mouse.move(left, y); await page.mouse.down(); await page.mouse.move(right, y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(120); await paste(page); }
    if (how === '正在編輯別段時拖放') { const [x, y] = await page.evaluate(() => { const r = [...editor.children].at(-1).getBoundingClientRect(); return [r.left + 5, r.top + r.height / 2]; }); await page.mouse.click(x, y); await page.waitForTimeout(120); }
    if (how.endsWith('拖放')) await drop(page, Math.ceil(left) + 1, y);
    const got = await result(page), expected = how === '選取再貼' ? want.replace('丙', '') : want;
    if (got !== expected) { wrong.push({ name, expected, got }); continue; }
    await page.evaluate(() => { cmdUndo(); }); if (how === '選取再貼' && await result(page) !== md) await page.evaluate(() => { cmdUndo(); });
    if (await result(page) !== md) wrong.push({ name: name + '：復原', expected: md, got: await result(page) });
  }
  assert.deepEqual(wrong, []);
}));

test('公式、程式碼、表格與空白處', () => withApp(async ({ page }) => {
  const spot = (text, at) => page.evaluate(([text, at]) => { const walk = document.createTreeWalker(editor, 4); for (let n; (n = walk.nextNode());) { const i = n.data.indexOf(text); if (i >= 0) { const r = document.createRange(); r.setStart(n, i + at); r.setEnd(n, i + at + 1); const b = r.getBoundingClientRect(); return [Math.ceil(b.left) + 1, b.top + b.height / 2]; } } }, [text, at]);
  await open(page, '前面 $x^2$ 後面\n\n尾'); let at = await spot('x', 0); await page.mouse.click(...at); await page.waitForTimeout(200); await paste(page);
  assert.equal(await result(page), '前面 $x^2$〔圖〕 後面\n\n尾', '圖片不能放進公式裡');
  await open(page, '```\n甲乙丙丁\n```\n\n尾'); await drop(page, ...await spot('甲乙', 1));
  assert.equal(await result(page), '```\n甲乙丙丁\n```\n〔圖〕\n\n尾', '不能放進程式碼裡');
  await open(page, '| a | b |\n| --- | --- |\n| 甲乙 | 丙丁 |\n\n尾'); await drop(page, ...await spot('丙丁', 1));
  assert.equal(await result(page), '| a | b |\n| --- | --- |\n| 甲乙 | 丙丁〔圖〕 |\n\n尾');
  await open(page, '甲\n\n尾'); const below = await page.evaluate(() => { const r = scroller.getBoundingClientRect(); return [r.left + 20, r.bottom - 30]; }); await drop(page, ...below);
  assert.match(await result(page), /〔圖〕\s*$/, '放在空白處就加在文件最後');
}));
