import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('清單與引言打字後選取框內一字，複製、剪下或貼上都以新內容為準', () => withApp(async ({ page }) => {
  const failures = await page.evaluate(() => {
    const bad = [];
    for (const md of ['- 甲乙丙', '> 甲乙丙', '- [ ] 甲乙丙', '甲乙丙 **後**']) {
      for (const action of ['copy', 'cut', 'paste']) {
        const id = 'clip' + files.length;
        files.push({ id, name: id + '.md', content: md });
        switchFile(id); editor.focus();
        const el = editor.firstElementChild;
        if (md.startsWith('甲')) startPlainEdit(el, 0, el.querySelector('p').firstChild, 1, 1);
        else openStructuredEdit(0, md.indexOf('乙'), false);
        document.execCommand('insertText', false, '新');
        const typed = md.replace('甲乙', '甲新乙');
        if (serialize() !== typed) throw Error('未輸入 ' + serialize());
        setCaretRange(mathEditEl, 2, 3);
        const clipboardData = new DataTransfer();
        if (action === 'paste') clipboardData.setData('text/plain', '貼');
        editor.dispatchEvent(new ClipboardEvent(action, { clipboardData, cancelable: true, bubbles: true }));
        const want = typed.replace('乙', { copy: '乙', cut: '', paste: '貼' }[action]);
        const got = serialize(), copied = clipboardData.getData('text/plain');
        if (got !== want || (action !== 'paste' && copied !== '乙')) bad.push({ md, action, got, copied });
        if (commitMathEdit() === false) throw Error('修改與原稿衝突 ' + JSON.stringify(bad));
        if (serialize() !== want) throw Error('離開後內容有誤 ' + serialize());
        if (action !== 'copy') { cmdUndo(); if (serialize() !== typed) throw Error('復原時遺失了剛輸入的字 ' + serialize()); }
      }
    }
    return bad;
  });
  assert.deepEqual(failures, []);
}));

test('跨出局部編輯框時，剪貼簿和刪除範圍都含剛打的字', () => withApp(async ({ page }) => {
  const failures = await page.evaluate(() => {
    const bad = [];
    const md = '甲初\n\n前乙丙 **粗體** 後\n\n丁末';
    const cases = [
      ['首段', '新乙丙 **粗體** 後\n\n丁', '甲初\n\n前末'],
      ['中間', '初\n\n前新乙丙 **粗體** 後\n\n丁', '甲末'],
      ['末段', '初\n\n前新乙', '甲丙 **粗體** 後\n\n丁末'],
      ['同段', '新乙丙 **粗**', '甲初\n\n前**體** 後\n\n丁末'],
    ];
    for (const [where, clip, kept] of cases) for (const action of ['copy', 'cut', 'paste']) {
      const id = 'outsideclip' + files.length;
      files.push({ id, name: id + '.md', content: md }); switchFile(id); editor.focus();
      const el = editor.children[2], a = editor.firstElementChild.querySelector('p').firstChild, b = editor.lastElementChild.querySelector('p').firstChild;
      startPlainEdit(el, 2, el.querySelector('p').firstChild, 1, 1);
      document.execCommand('insertText', false, '新');
      const h = mathEditEl.firstChild, sel = getSelection(), typed = md.replace('前乙', '前新乙');
      if (where === '首段') sel.setBaseAndExtent(h, 1, b, 1);
      if (where === '中間') sel.setBaseAndExtent(a, 1, b, 1);
      if (where === '末段') sel.setBaseAndExtent(a, 1, h, 3);
      if (where === '同段') sel.setBaseAndExtent(h, 1, el.querySelector('strong').firstChild, 1);
      const clipboardData = new DataTransfer();
      if (action === 'paste') clipboardData.setData('text/plain', '貼');
      editor.dispatchEvent(new ClipboardEvent(action, { clipboardData, bubbles: true, cancelable: true }));
      const text = clipboardData.getData('text/plain'), got = serialize();
      const want = action === 'copy' ? typed : action === 'cut' ? kept : kept.replace(/^(甲初\n\n前|甲)/, '$1貼');
      if ((action !== 'paste' && text !== clip) || got !== want) bad.push({ where, action, text, got });
      if (action !== 'copy') { cmdUndo(); if (serialize() !== typed) bad.push({ where, action, undo: serialize() }); }
    }
    return bad;
  });
  assert.deepEqual(failures, []);
}));
