/* 字要寫在使用者點的地方：接連換地方打字、復原後接著打、換檔後直接打字、論文模式的浮動框、用公式面板插入。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (page, md) => { await page.evaluate((md) => { const id = 'w' + files.length; files.push({ id, name: 'x.md', content: md }); switchFile(id); }, md); await rest(130); };
const text = (page) => page.evaluate(() => serialize());
const click = async (page, ch) => {
  const at = await page.evaluate((ch) => { const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf(ch); if (k < 0 || n.parentElement.closest('.cp162-source-shadow,.katex-mathml')) continue; n.parentElement.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (b.width) return [b.right - 1, b.top + b.height / 2]; } }, ch);
  assert.ok(at, '畫面上找不到 ' + ch); await page.mouse.click(...at, { delay: 30 }); await rest(90);
};
const stored = (page) => page.evaluate(() => files.find((f) => f.id === activeId).content);
const saved = (page) => page.waitForFunction(() => !saveNeeded && /^已儲存/.test(document.querySelector('#save-state').textContent), null, { timeout: 5000 });
const undo = async (page, n = 1) => { for (; n; n--) { await page.keyboard.press('Meta+z'); await rest(70); } };

describe('寫在點的地方', { concurrency: 3 }, () => {
  test('清單、引言裡刪字也會標示未儲存並存檔', () => withApp(async ({ page }) => {
    for (const [md, ch, keys, want] of [['- 甲乙丙\n- 丁', '丙', ['Backspace', 'Backspace'], '- 甲\n- 丁'], ['> 甲乙丙', '乙', ['Delete'], '> 甲乙'], ['- 甲乙丙丁\n- 戊', '丁', ['Shift+ArrowLeft', 'Shift+ArrowLeft', 'Backspace'], '- 甲乙\n- 戊'], ['有 **粗** 甲乙', '乙', ['Backspace'], '有 **粗** 甲']]) {
      await open(page, md); await page.evaluate(() => saveNow()); await click(page, ch); for (const k of keys) await page.keyboard.press(k);
      assert.ok(await page.evaluate(() => saveNeeded), md); await saved(page); assert.equal(await stored(page), want);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(page.errors, []);
  }));

  test('換檔後不點任何地方直接打字：字留著，之後在別的檔案也點得準', () => withApp(async ({ page }) => {
    await open(page, '普通'); await click(page, '通');
    for (const [md, bold] of [['- 甲乙己 **丙丁** 庚\n- 戊', '丙'], ['1. 甲乙己 `丙丁` 庚\n2. 戊', '丙'], ['> 甲乙己 **丙丁** 庚', '丙'], ['甲乙己 **丙丁** 庚', '丙']]) {
      const pre = md.match(/^(?:[->] |1\. )?/)[0].length, first = md.slice(0, pre) + '子' + md.slice(pre);
      await open(page, md); await page.keyboard.type('子'); await click(page, bold); await page.keyboard.type('丑'); await click(page, '庚'); await page.keyboard.type('寅');
      assert.equal(await text(page), first.replace('丙', '丙丑').replace('庚', '庚寅'));
      await open(page, md); await click(page, '甲'); await page.keyboard.type('卯'); assert.equal(await text(page), md.replace('甲', '甲卯'));
    }
    assert.deepEqual(page.errors, []);
  }));

  test('同一段先打字，再點這一段的連結', () => withApp(async ({ page }) => {
    for (const pre of ['', '- ', '1. ', '> ', '- [ ] ', '## ']) for (const from of ['甲', '己']) {
      const md = pre + '甲乙 [丙丁戊](https://example.com) 己'; await open(page, md); await click(page, from); await page.keyboard.type('新'); await click(page, '丁'); await page.keyboard.type('又');
      assert.equal(await text(page), md.replace(from, from + '新').replace('丁', '丁又'));
    }
    assert.deepEqual(page.errors, []);
  }));

  test('復原之後不點別處接著打，新打的字也退得掉、可以重做', () => withApp(async ({ page }) => {
    for (const [md, ch] of [['- 甲乙\n- 丙', '乙'], ['> 甲乙', '乙'], ['有 **粗** 甲乙', '乙'], ['有 `甲乙` 尾', '甲'], ['甲乙', '乙']]) for (const first of [true, false]) {
      await open(page, md); await click(page, ch); if (first) { await page.keyboard.type('子'); await rest(60); } await undo(page); assert.equal(await text(page), md);
      await page.keyboard.type('丑'); const typed = await text(page); assert.equal(typed.replace('丑', ''), md); assert.ok(typed.includes('丑'));
      await undo(page); assert.equal(await text(page), md, '復原 ' + md); await page.keyboard.press('Meta+Shift+z'); await rest(70); assert.equal(await text(page), typed, '重做 ' + md);
    }
    assert.deepEqual(page.errors, []);
  }));

  test('取消首行縮排的段落：標記只有一份，剪貼的是選到的字', () => withApp(async ({ page }) => {
    for (const md of ['<!-- noindent -->甲乙丙 **粗** 丁', '<!-- noindent -->甲乙丙 $x$ 丁', '> <!-- noindent -->甲乙丙 **粗** 丁']) {
      await open(page, md + '\n\n尾段'); for (let n = 0; n < 3; n++) { await click(page, '甲'); await page.keyboard.type('新'); await click(page, '尾'); }
      assert.equal(await text(page), md.replace('甲', '甲新新新') + '\n\n尾段');
      await open(page, md + '\n\n尾段'); await click(page, '甲'); await page.keyboard.type('新'); await page.keyboard.press('Shift+ArrowRight'); await rest(40);
      const cut = await page.evaluate(() => { const n = getSelection().getRangeAt(0).startContainer, dt = new DataTransfer(); (n.nodeType === 1 ? n : n.parentElement).dispatchEvent(new ClipboardEvent('cut', { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData('text/plain'); });
      assert.equal(cut, '乙'); assert.equal(await text(page), md.replace('甲乙', '甲新') + '\n\n尾段');
    }
    assert.deepEqual(page.errors, []);
  }));

  test('組字停很久不會跳出「未儲存」，選好之後照常存；選取後組字只佔一步復原', () => withApp(async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    for (const [md, ch] of [['前[^1]\n\n[^1]: 甲乙', '乙'], ['- 甲乙\n- 丙', '乙'], ['普通甲乙', '乙']]) {
      await open(page, md); await click(page, ch); await page.evaluate(() => document.querySelector('#toast').classList.remove('show'));
      await cdp.send('Input.imeSetComposition', { text: 'ㄒㄧ', selectionStart: 2, selectionEnd: 2 }); await rest(1700);
      assert.equal(await page.evaluate(() => document.querySelector('#toast').classList.contains('show')), false, md);
      await cdp.send('Input.insertText', { text: '新' }); await saved(page); assert.equal(await stored(page), md.replace(/乙/, '乙新'));
    }
    const md = '- 甲乙丙\n- 丁戊己\n\n尾'; await open(page, md); await page.evaluate(() => { const at = (ch) => { const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) if (n.data.includes(ch) && !n.parentElement.closest('.cp162-source-shadow')) return [n, n.data.indexOf(ch) + 1]; }; getSelection().setBaseAndExtent(...at('甲'), ...at('戊')); }); await rest(60);
    await cdp.send('Input.imeSetComposition', { text: 'ㄗ', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '字' }); await rest(80); assert.equal(await text(page), '- 甲字己\n\n尾');
    await undo(page); assert.equal(await text(page), md); assert.deepEqual(page.errors, []);
  }));

  test('刪掉一大段再復原：接著打的字在原來的地方', () => withApp(async ({ page }) => {
    const md = Array.from({ length: 120 }, (_, i) => `第${i}段文字`).join('\n\n'); await open(page, md);
    await page.evaluate(async () => { const a = editor.children[108], b = editor.children[132]; a.scrollIntoView({ block: 'center', behavior: 'instant' }); await new Promise((r) => setTimeout(r, 250)); const t = (el) => { const w = document.createTreeWalker(el, 4); return w.nextNode(); }; getSelection().setBaseAndExtent(t(a), 2, t(b), 2); });
    await page.keyboard.press('Backspace'); await rest(150); assert.notEqual(await text(page), md); await undo(page); await rest(200); assert.equal(await text(page), md);
    await page.keyboard.type('新'); await rest(80); const got = await text(page), at = got.split('\n\n').findIndex((s) => s.includes('新')); assert.equal(got.replace('新', ''), md); assert.equal(at, 54); assert.deepEqual(page.errors, []);
  }));
});

describe('論文模式', { concurrency: 3 }, () => {
  const paper = (mode) => async (page, md) => { await page.evaluate(async ([mode, md]) => { __CP170B_THEME_MODE__.setMode(mode); const id = 't' + files.length; files.push({ id, name: 't.md', content: md }); switchFile(id); await new Promise((r) => setTimeout(r, 700)); }, [mode, md]); };
  const box = (page) => page.evaluate(() => [peIndex, document.querySelector('#pe-text').value]);
  const split = async (page) => { await click(page, '乙'); await rest(150); await page.keyboard.type('新'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.type('段'); };
  const TABLE = '| 頭 | 二 |\n| --- | --- |\n| 戊己 | 庚 |', BODY = ['甲乙尾。', '填充文字。', '$$\nE = mc^2\n$$', TABLE, '前一段的內容。', '尾段辰巳找我一。'], AFTER = ['甲乙新', '段尾。', ...BODY.slice(1)];
  for (const mode of ['twthesis', 'twthesis-en', 'paper']) test(`${mode}：浮動框裡分段之後點別處，改到的是點的那一段`, () => withApp(async ({ page }) => {
    const show = paper(mode);
    await show(page, BODY.join('\n\n')); await split(page); await click(page, '己'); await rest(150); await page.keyboard.type('又'); await page.keyboard.press('Escape'); await rest(150);
    assert.equal(await text(page), AFTER.join('\n\n').replace('戊己', '戊己又'));
    await show(page, BODY.join('\n\n')); await split(page); await click(page, '巳'); await rest(200); await page.keyboard.type('又'); await page.evaluate(() => commitPaperEdit()); assert.equal(await text(page), AFTER.join('\n\n').replace('辰巳', '辰巳又'));
    await show(page, BODY.join('\n\n')); await click(page, '庚'); await rest(150); await page.keyboard.type('又'); await page.keyboard.press('Escape'); await rest(100); assert.equal(await text(page), BODY.join('\n\n').replace('庚', '庚又'));
    assert.deepEqual(page.errors, []);
  }));
  test('分段之後按尋找列的下一個：打開並選到找到的字', () => withApp(async ({ page }) => {
    const show = paper('twthesis'); await show(page, BODY.join('\n\n')); await page.evaluate(() => openFind(false)); await page.fill('#fb-input', '找我'); await rest(200);
    await split(page); await page.click('#fb-input'); await page.keyboard.press('Enter'); await rest(300);
    const [, value] = await box(page); assert.equal(value, '尾段辰巳找我一。'); assert.equal(await page.evaluate(() => { const t = document.querySelector('#pe-text'); return t.value.slice(t.selectionStart, t.selectionEnd); }), '找我'); assert.equal(await text(page), AFTER.join('\n\n')); assert.deepEqual(page.errors, []);
  }));
  test('打字、完成、復原之後可以重做', () => withApp(async ({ page }) => {
    for (const mode of ['twthesis', 'paper']) for (const how of ['按鍵', '工具列', '指令']) {
      const md = `甲乙 尾${mode}${how}。\n\n第二段。`; await paper(mode)(page, md); await click(page, '乙'); await rest(150); await page.keyboard.type('新'); await page.click('#pe-done'); await rest(300);
      const run = async (kind) => { if (how === '按鍵') await page.keyboard.press(kind === 'undo' ? 'Meta+z' : 'Meta+Shift+z'); else if (how === '工具列') await page.click(`#ty-toolbar .tb-btn[data-action="${kind}"]`); else await page.evaluate((k) => (k === 'undo' ? cmdUndo() : cmdRedo()), kind); await rest(350); };
      await run('undo'); assert.equal(await text(page), md, how + '復原'); await run('redo'); assert.equal(await text(page), md.replace('乙', '乙新'), mode + how + '重做'); await run('undo'); assert.equal(await text(page), md, how + '再復原');
    }
    assert.deepEqual(page.errors, []);
  }));
});

test('公式面板：插進正在輸入的格子、註腳定義、清單與段落', () => withApp(async ({ page }) => {
  const TABLE = '| 頭 | 二 |\n| --- | --- |\n| 甲尾 | 丁 **粗** |\n| 戊 | 己 |', wrong = [];
  for (const [md, inline, block] of [['前\n\n' + TABLE + '\n\n後', '甲$y$尾', '| 戊 | 己 |\n\n$$'], ['文[^1]\n\n[^1]: 註 甲尾\n\n後', '[^1]: 註 甲$y$尾', '[^1]: 註 甲尾\n\n$$'], ['- 甲尾\n- 乙', '- 甲$y$尾', null], ['段落甲尾', '段落甲$y$尾', null]]) for (const mode of ['inline', 'block']) {
    if (mode === 'block' && !block) continue;
    await open(page, md); await click(page, '甲'); await page.click('.tb-btn[data-action="mi-open"]'); await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await page.evaluate((mode) => [...document.querySelectorAll('.mi-seg button,.mi-mode button,[data-mode]')].find((b) => b.dataset.mode === mode)?.click(), mode); await page.keyboard.press('Meta+a'); await page.keyboard.type('y'); await page.click('.mi-foot [data-act="insert"]'); await rest(150);
    await page.evaluate(() => { commitMathEdit(); exitTableEdit(); __CP162D_ATOMIC_COMPAT__.finish(true); deactivate(true); }); const got = await text(page);
    if (mode === 'inline' ? got !== md.replace('甲', '甲$y$') : !got.replace(/\n{2,}/g, '\n\n').includes(block)) wrong.push([mode, md, got]);
    await undo(page, 3); if (await text(page) !== md) wrong.push([mode, '復原', await text(page)]);
  }
  assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
}));
