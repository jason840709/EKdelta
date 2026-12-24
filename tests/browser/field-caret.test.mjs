import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('表格和註腳第一下點到行內格式前、中、後，打字位置與原稿相符', () => withApp(async ({ page }) => {
  const failures = [];
  for (const table of [true, false]) {
    for (const content of ['甲乙 **粗體** 尾', '前 **甲乙** 尾', '前 **粗** 甲乙尾', '前 $a+b$ 甲乙尾', '前 `甲乙` 尾', '前 [甲乙](https://a.test) 尾', '前 **粗** $a$ `碼` [連](https://n.test) 甲乙尾', '前 <https://a.test> 甲乙尾']) {
      const md = table ? '| **標** | $x$ |\n| --- | --- |\n| **前** | ' + content + ' |' : '[^n]: ' + content;
      const xy = await page.evaluate(async md => {
        const id = 'field' + files.length;
        files.push({ id, name: id + '.md', content: md });
        switchFile(id);
        await new Promise(requestAnimationFrame);
        const w = document.createTreeWalker(editor.querySelector('td:last-child,.md-def-content'), NodeFilter.SHOW_TEXT);
        let n;
        while (n = w.nextNode()) {
          const off = n.data.indexOf('甲乙');
          if (off < 0) continue;
          const r = new Range(); r.setStart(n, off); r.setEnd(n, off + 1);
          const b = r.getBoundingClientRect();
          return [b.right - 1, b.y + b.height / 2];
        }
        throw Error('找不到測試文字');
      }, md);
      await page.mouse.click(...xy);
      await page.keyboard.press('x');
      const got = await page.evaluate(() => { exitTableEdit(); window.__CP162D_ATOMIC_COMPAT__.finish(); return serialize(); });
      if (got !== md.replace('甲乙', '甲x乙')) failures.push([table, content, got]);
    }
  }
  assert.deepEqual(failures, []);
}));
