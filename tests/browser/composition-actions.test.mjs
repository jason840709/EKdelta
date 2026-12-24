import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('組字期間拖入另一段，保留原來的輸入位置和拖放位置', () => withApp(async ({ page }) => {
  const got = await page.evaluate(() => {
    const results = [];
    for (const raw of ['甲乙', '- 甲乙', '甲乙 **後**']) {
      const id = 'imedrop' + files.length;
      files.push({ id, name: id + '.md', content: raw + '\n\n尾段' });
      switchFile(id); editor.focus();
      const el = editor.children[0];
      if (raw === '甲乙') activate(0, 1);
      else if (raw.startsWith('-')) openStructuredEdit(0, 3, false);
      else startPlainEdit(el, 0, el.querySelector('p').firstChild, 1, 1);
      editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const end = editor.lastElementChild.querySelector('p').firstChild, r = new Range();
      r.setStart(end, 0); r.setEnd(end, 1);
      const rect = r.getBoundingClientRect(), dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '拖');
      end.parentElement.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: rect.right - 1, clientY: rect.y + rect.height / 2 }));
      document.execCommand('insertText', false, '字');
      editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '字' }));
      results.push(serialize());
      cmdUndo();
      results.push(serialize());
    }
    return results;
  });
  assert.deepEqual(got, ['甲字乙', '- 甲字乙', '甲字乙 **後**'].flatMap(line => [line + '\n\n尾拖段', line + '\n\n尾段']));
}));

test('候選字仍由輸入法管理時，復原指令不拆掉組字節點或把半成品記入歷史', () => withApp(async ({ page }) => {
  const got = await page.evaluate(() => {
    files.push({ id: 'ime-history', name: 'h.md', content: '甲乙' });
    switchFile('ime-history'); editor.focus(); activate(0, 1);
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    document.execCommand('insertText', false, 'ㄅ');
    const node = getSelection().anchorNode;
    cmdUndo(); cmdRedo();
    if (!node.isConnected) throw Error('組字中的文字節點已被替換');
    setCaretRange(editor.firstElementChild, 1, 2);
    document.execCommand('insertText', false, '字');
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '字' }));
    const committed = serialize();
    cmdUndo(); const undo = serialize();
    cmdRedo();
    return [committed, undo, serialize()];
  });
  assert.deepEqual(got, ['甲字乙', '甲乙', '甲字乙']);
}));

test('註腳與 HTML 的組字由獨立欄位送出，拖放不能先移除它', () => withApp(async ({ page }) => {
  const got = await page.evaluate(() => {
    const results = [];
    for (const raw of ['[^n]: 甲乙', '<div>甲乙</div>']) {
      const id = 'atomicdrop' + files.length;
      files.push({ id, name: id + '.md', content: raw + '\n\n尾段' });
      switchFile(id);
      const api = window.__CP162D_ATOMIC_COMPAT__;
      if (raw.startsWith('[')) api.startDefinition(0, '.cp162d-def-content');
      else api.startHtml(0);
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement) field.setSelectionRange(6, 6);
      else setCaret(field, 1);
      field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const end = editor.lastElementChild.querySelector('p').firstChild, r = new Range();
      r.setStart(end, 0); r.setEnd(end, 1);
      const rect = r.getBoundingClientRect(), dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '拖');
      end.parentElement.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: rect.right - 1, clientY: rect.y + rect.height / 2 }));
      if (!field.isConnected) throw Error('輸入欄位已消失');
      document.execCommand('insertText', false, '字');
      field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '字' }));
      results.push(serialize());
    }
    return results;
  });
  assert.deepEqual(got, ['[^n]: 甲字乙\n\n尾拖段', '<div>甲字乙</div>\n\n尾拖段']);
}));
