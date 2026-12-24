/* 真的按 ⌘C、⌘X、⌘V：剛打的字還在編輯框裡、還沒寫回原稿時，複製到的、剪掉的、貼上取代的，都是畫面上選到的字。
   剪貼簿換成記憶體裡的假的，不動使用者的剪貼簿。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
/** 原稿、點哪個字的後面、按鍵、選到的原稿、剪下之後。打進去的字是「新」 */
const CASES = [
  ['- 甲乙丙\n- 丁', '甲', ['Shift+ArrowRight'], '乙', '- 甲新丙\n- 丁'], ['- 甲乙丙\n- 丁', '甲', ['Shift+ArrowLeft'], '新', '- 甲乙丙\n- 丁'],
  ['> 甲乙丙', '乙', ['Shift+ArrowLeft', 'Shift+ArrowLeft'], '乙新', '> 甲丙'], ['- [ ] 甲乙丙', '甲', ['Shift+ArrowRight', 'Shift+ArrowRight'], '乙丙', '- [ ] 甲新'],
  ['有 **粗** 甲乙丙', '甲', ['Shift+ArrowRight'], '乙', '有 **粗** 甲新丙'], ['有 **甲乙丙** 尾', '甲', ['Shift+ArrowRight'], '乙', '有 **甲新丙** 尾'], ['1. 甲乙丙\n2. 丁', '乙', ['Shift+ArrowRight'], '丙', '1. 甲乙新\n2. 丁'],
];
test('打字之後選字，複製、剪下、貼上都對', () => withApp(async ({ page }) => {
  const wrong = [];
  for (const [md, ch, keys, picked, after] of CASES) for (const act of ['c', 'x', 'v', '多行']) {
    const at = await page.evaluate(async ([md, ch]) => {
      const id = 'k' + files.length; files.push({ id, name: 'x', content: md }); switchFile(id); await new Promise((r) => setTimeout(r, 120));
      const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf(ch); if (k < 0 || n.parentElement.closest('.cp162-source-shadow')) continue; const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (b.width) return [b.right - 1, b.top + b.height / 2]; }
    }, [md, ch]);
    await page.mouse.click(...at); await rest(80); await page.keyboard.type('新'); for (const k of keys) await page.keyboard.press(k); await rest(40);
    const typed = md.replace(ch, ch + '新'), paste = act === '多行' ? '一\n\n二' : '貼', kind = { c: 'copy', x: 'cut' }[act] ?? 'paste';
    const { copied, stopped } = await page.evaluate(([kind, paste]) => {        // 和瀏覽器一樣，送給選取範圍所在的元素
      const n = getSelection().getRangeAt(0).startContainer, target = n.nodeType === 1 ? n : n.parentElement, clipboardData = new DataTransfer(); if (kind === 'paste') clipboardData.setData('text/plain', paste);
      const text = getSelection().toString(), stopped = !target.dispatchEvent(new ClipboardEvent(kind, { clipboardData, bubbles: true, cancelable: true }));
      if (!stopped && kind !== 'paste') { if (kind === 'cut') document.execCommand('delete'); return { copied: text, stopped }; }   // 程式沒有接手時，瀏覽器自己做
      return { copied: clipboardData.getData('text/plain'), stopped };
    }, [kind, paste]); await rest(60);
    const got = await page.evaluate(() => serialize()), at2 = after.length, one = typed.replace(picked, '貼');
    if (act === 'c' && (copied !== picked || got !== typed)) wrong.push([md, act, copied, got]);
    if (act === 'x' && (copied !== picked || got !== after)) wrong.push([md, act, copied, got, at2]);
    if (act === 'v' && got !== one) wrong.push([md, act, got]);
    if (act === '多行' && got.replace(/[一二\s]/g, '') !== typed.replace(picked, '').replace(/\s/g, '')) wrong.push([md, act, got]);
  }
  assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
}));
