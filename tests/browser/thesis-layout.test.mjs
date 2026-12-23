/* 論文分頁的省工判斷（src/thesis/layout-memo.ts）：略過之後的版面，必須和完整重排一模一樣。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('連續編輯 60 次，每次的版面都和完整重排相同；行數沒變時不重排', () => withApp(async ({ page }) => {
  const result = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const template = files.find((f) => f.builtinKind === 'twthesis').content;
    let body = '';
    for (let c = 1; c <= 4; c++) { body += `\n\n# 章 ${c}`; for (let s = 1; s <= 3; s++) { body += `\n\n## 節 ${c}.${s}`; for (let k = 0; k < 7; k++) body += '\n\n' + `第${k}段，量測樣品表面的局部電子態密度 $dI/dV$，並比較平滑參數的影響。`.repeat(3 + (k % 4)); body += '\n\n**圖 1.1：** 圖說\n\n$$\nE=mc^2\n$$'; } }
    files.push({ id: 't', name: 't.md', content: template.replace('# 總結 (Conclusion)', body.trim() + '\n\n# 總結 (Conclusion)') });
    __CP170B_THEME_MODE__.setMode('twthesis'); switchFile('t'); await document.fonts.ready; await wait(900);
    const layout = () => { const top = editor.getBoundingClientRect().top; return document.querySelector('#paper-bg').innerHTML + [...editor.children].map((el) => { const r = el.getBoundingClientRect(); return `${(r.top - top).toFixed(1)},${r.height.toFixed(1)}`; }).join() + [...editor.querySelectorAll('.twthesis-toc-row')].map((e) => e.textContent).join(); };
    let seed = 7; const random = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const different = []; let skipped = 0, times = [];
    const query = Element.prototype.getBoundingClientRect; let reads = 0;
    Element.prototype.getBoundingClientRect = function () { reads++; return query.call(this); };
    for (let n = 0; n < 60; n++) {
      const candidates = blocks.map((b, i) => [b, i]).filter(([b]) => /^第\d段/.test(b) || (n % 9 === 0 && /^(#|\*\*圖)/.test(b)));
      const [text, i] = candidates[random(candidates.length)];
      blocks[i] = n % 3 === 0 ? text + '加上一段比較長的文字讓行數有機會改變。'.repeat(1 + random(3)) : n % 3 === 1 ? text.replace('量測', '測量') : text.slice(0, -2) + '字。';
      editor.children[i].innerHTML = renderBlockHTML(blocks[i]);
      onEdited(true); reads = 0; const t = performance.now(); await wait(235); if (reads < 50) skipped++;
      const quick = layout(); paginatePaper(); const full = layout();
      if (quick !== full) different.push(n);
      schedulePaginate(); await wait(240); // 重新建立記憶，下一輪才有機會略過
    }
    return { different, skipped };
  });
  assert.deepEqual(result.different, []);
  assert.ok(result.skipped >= 15, `只略過 ${result.skipped} 次`);
}));
