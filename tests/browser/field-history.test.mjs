import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('註腳及 HTML 剪下、貼上、拖入都能在原欄位復原與重做', () => withApp(async ({ page }) => {
  const failures = await page.evaluate(() => {
    const failures = [];
    for (const md of ['[^n]: 甲乙', '<div>甲乙</div>']) for (const action of ['paste', 'cut', 'drop']) {
      const id = 'history' + files.length;
      files.push({ id, name: id + '.md', content: md }); switchFile(id);
      const api = window.__CP162D_ATOMIC_COMPAT__;
      if (md.startsWith('[')) api.startDefinition(0, '.cp162d-def-content');
      else api.startHtml(0);
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement) el.setSelectionRange(5, 6);
      else setCaretRange(el, 0, 1);
      const data = new DataTransfer(); data.setData('text/plain', '貼');
      const opts = { bubbles: true, cancelable: true };
      el.dispatchEvent(action === 'drop' ? new DragEvent(action, { ...opts, dataTransfer: data }) : new ClipboardEvent(action, { ...opts, clipboardData: data }));
      const want = md.replace('甲', action === 'cut' ? '' : '貼'), got = serialize();
      document.execCommand('undo');
      const undo = serialize();
      document.execCommand('redo');
      const redo = serialize();
      if (got !== want || undo !== md || redo !== want) failures.push({ md, action, got, undo, redo });
    }
    return failures;
  });
  assert.deepEqual(failures, []);
}));
