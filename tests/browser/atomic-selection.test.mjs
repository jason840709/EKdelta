import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('表格、定義或 HTML 開著時，跨段改前面的字，後面的原稿不動', () => withApp(async ({ page }) => {
  const failures = [];
  for (const block of ['| A | B |\n| --- | --- |\n| C | D |', '[^n]: 內容', '<div>內容</div>']) {
    for (const action of ['cut', 'paste', 'Backspace', 'Delete', 'Enter', 'x', '組字']) {
      const tail = '\n\n' + block + '\n\n保留\n\n結尾', md = '甲乙\n\n丙丁' + tail;
      await page.evaluate(md => {
        const id = 'outside' + files.length;
        files.push({ id, name: id + '.md', content: md });
        switchFile(id);
        const atomic = window.__CP162D_ATOMIC_COMPAT__;
        if (blocks[4].startsWith('|')) enterTableEdit(4);
        else if (blocks[4].startsWith('[')) atomic.startDefinition(4, '.cp162d-def-content');
        else atomic.startHtml(4);
        if (!tableEdit && !atomic.active) throw Error('未進入編輯');
        editor.focus();
        getSelection().setBaseAndExtent(editor.children[0].querySelector('p').firstChild, 1, editor.children[2].querySelector('p').firstChild, 1);
      }, md);
      if (['cut', 'paste', '組字'].includes(action)) await page.evaluate(action => {
        if (action === '組字') {
          editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
          document.execCommand('insertText', false, '注');
          editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '注' }));
          return;
        }
        const clipboardData = new DataTransfer();
        if (action === 'paste') clipboardData.setData('text/plain', '貼');
        editor.dispatchEvent(new ClipboardEvent(action, { clipboardData, bubbles: true, cancelable: true }));
        if (action === 'cut' && clipboardData.getData('text/plain') !== '乙\n\n丙') throw Error('剪下內容有誤');
      }, action);
      else await page.keyboard.press(action);
      const got = await page.evaluate(() => {
        exitTableEdit(); deactivate(true);
        const raw = serialize(), count = editor.children.length === blocks.length;
        cmdUndo();
        return { raw, count, undo: serialize() };
      });
      const raw = '甲' + ({ paste: '貼', Enter: '\n', x: 'x', 組字: '注' }[action] ?? '') + '丁' + tail;
      if (got.raw !== raw || !got.count || got.undo !== md) failures.push({ block, action, ...got });
    }
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(page.errors, []);
}));
