import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('HTML 與定義欄位輸入就標記未儲存，保留欄位外的原文並自動存檔', () => withApp(async ({ page, reload }) => {
  const cases = [
    ['<div>甲乙</div>', 'textarea', 6],
    ['   [^n]:甲乙', '.cp162d-def-content', 1],
    ['[n]: <https://example.test>  "甲乙"  ', '.cp162d-def-title', 1],
  ];
  const failures = [];
  for (const [md, field, off] of cases) {
    await page.evaluate(async ({ md, field, off }) => {
      const id = 'atomic' + files.length;
      files.push({ id, name: id + '.md', content: md });
      switchFile(id);
      if (!await saveNow(true)) throw Error('初始存檔失敗');
      const api = window.__CP162D_ATOMIC_COMPAT__;
      if (field === 'textarea') api.startHtml(0);
      else api.startDefinition(0, field);
      const el = editor.querySelector(field);
      el.focus();
      if (el instanceof HTMLTextAreaElement) el.setSelectionRange(off, off);
      else setCaret(el, off);
    }, { md, field, off });
    await page.keyboard.press('x');
    const want = md.replace('甲乙', '甲x乙');
    const state = await page.evaluate(() => [serialize(), saveNeeded, document.querySelector('#save-state').className]);
    if (state[0] !== want || !state[1] || state[2] !== 'unsaved') failures.push({ field, state });
    await page.waitForTimeout(1600);
    await reload();
    const saved = await page.evaluate(() => serialize());
    if (saved !== want) failures.push({ field, saved });
  }
  assert.deepEqual(failures, []);
}));
