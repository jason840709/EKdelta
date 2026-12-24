import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('參照連結與自動連結後的第一下，行內標記與清單投影都要對到原文', () => withApp(async ({ page }) => {
  const failures = [];
  for (const prefix of ['', '前 **粗** ', '前 $a+b$ ', '[前](https://a.test) ', '- ', '> ', '- [ ] ', '1. ', '- 父\n  - ', '> - ', '第一行\n', '- 甲\n  接續 ', '> 第一行\n> 接續 ', '- **粗** ', '> $x$ ', '- [ ] [前](https://a.test) ']) {
    for (const link of ['[文字][名稱]', '<https://example.test>', '[文字][]']) {
      const md = prefix + link + ' 甲乙丙丁\n\n[名稱]: https://n.test\n[文字]: https://w.test';
      const xy = await page.evaluate(async md => {
        const id = 'link' + files.length;
        files.push({ id, name: id + '.md', content: md });
        switchFile(id);
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let n;
        while (n = w.nextNode()) {
          const off = n.data.indexOf('乙丙');
          if (off < 0 || n.parentElement.closest('.cp162-source-shadow')) continue;
          const r = new Range(); r.setStart(n, off); r.setEnd(n, off + 1);
          const b = r.getBoundingClientRect();
          if (b.width) return [b.right - 1, b.y + b.height / 2];
        }
        throw Error('未找到可點的字 ' + md);
      }, md);
      await page.mouse.click(...xy);
      await page.keyboard.press('x');
      const got = await page.evaluate(() => { commitMathEdit(); deactivate(true); return serialize(); });
      if (got !== md.replace('乙丙', '乙x丙')) failures.push([prefix, link, got.split('\n\n')[0]]);
    }
  }
  assert.deepEqual(failures, []);
}));
