import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('超長文件另選一段再捲遠，仍保留尚未提交的編輯框並可儲存', () => withApp(async ({ page }) => {
  const state = await page.evaluate(async () => {
    const md = '段一\n\n段二\n\n甲乙 **後**' + '\n\n段落'.repeat(2100);
    files.push({ id: 'far', name: 'far.md', content: md });
    switchFile('far');
    await new Promise(requestAnimationFrame);
    editor.focus();
    const el = editor.children[4];
    startPlainEdit(el, 4, el.querySelector('p').firstChild, 1, 1);
    document.execCommand('insertText', false, '新');
    const want = md.replace('甲乙', '甲新乙');
    if (serialize() !== want) throw Error('初始輸入失敗');
    // 跳開二十段的游標保留範圍，原來的局部編輯仍在，讓附近的其他段落暫停排版。
    const other = editor.children[40].querySelector('p').firstChild;
    getSelection().setBaseAndExtent(other, 0, other, 1);
    scroller.scrollTop = 4200;
    const start = performance.now();
    while (editor.children[2].firstChild && performance.now() - start < 3000) await new Promise(requestAnimationFrame);
    const paused = !editor.children[2].firstChild;
    const attached = mathEditEl?.isConnected, visible = serialize() === want;
    const saved = await saveNow(true);
    return { paused, attached, visible, saved, current: activeFile().content === want };
  });
  assert.deepEqual(state, { paused: true, attached: true, visible: true, saved: true, current: true });
}));
