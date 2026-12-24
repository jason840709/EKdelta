import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('拖放前保留剛打的字，貼回自己的 Markdown 只取代選到的字', () => withApp(async ({ page }) => {
  const failures = await page.evaluate(async () => {
    const failures = [];
    for (const raw of ['甲乙 **粗**', '- 甲乙', '> 甲乙', '甲乙']) {
      const id = 'drop' + files.length, md = raw + '\n\n尾段';
      files.push({ id, name: id + '.md', content: md });
      switchFile(id);
      editor.focus();
      const el = editor.firstElementChild;
      if (raw === '甲乙') activate(0, 1);
      else if (raw.startsWith('甲')) startPlainEdit(el, 0, el.querySelector('p').firstChild, 1, 1);
      else openStructuredEdit(0, 3);
      document.execCommand('insertText', false, '新');
      const typed = md.replace('甲', '甲新');
      if (serialize() !== typed) throw Error('未輸入 ' + serialize());
      const end = editor.lastElementChild.querySelector('p').firstChild;
      const r = new Range(); r.setStart(end, 0); r.setEnd(end, 1);
      const b = r.getBoundingClientRect(), dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', '拖');
      end.parentElement.dispatchEvent(new DragEvent('drop', { dataTransfer, clientX: b.right - 1, clientY: b.y + b.height / 2, bubbles: true, cancelable: true }));
      const got = serialize();
      cmdUndo();
      if (got !== typed.replace('尾', '尾拖') || serialize() !== typed) failures.push({ raw, got, undo: serialize() });
    }
    const id = 'rich' + files.length;
    files.push({ id, name: id + '.md', content: '甲乙丙丁' });
    switchFile(id);
    editor.focus();
    setCaretRange(editor.firstElementChild, 1, 3);
    const clipboardData = new DataTransfer();
    clipboardData.setData('application/x-ekdeta-html-markdown', '**貼**');
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    const got = serialize();
    cmdUndo();
    if (got !== '甲**貼**丁' || serialize() !== '甲乙丙丁') failures.push({ got, undo: serialize() });
    return failures;
  });
  assert.deepEqual(failures, []);
}));
