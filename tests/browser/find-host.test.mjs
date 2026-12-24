import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

test('從編輯中的表格尋找並取代，離開後不會被舊格子覆蓋', () => withApp(async ({ page }) => {
  const md = '| A | B |\n| --- | --- |\n| 甲乙 | D |\n\n尾文';
  const got = await page.evaluate(md => {
    files.push({ id: 'findtable', name: 't.md', content: md });
    switchFile('findtable');
    enterTableEdit(0, { r: 1, c: 0 });
    openFind(true);
    document.querySelector('#fb-input').value = '甲';
    document.querySelector('#fb-rep').value = '改';
    gotoHit(1);
    replaceOne();
    exitTableEdit(); deactivate(true);
    const raw = serialize();
    cmdUndo();
    return [raw, serialize()];
  }, md);
  assert.deepEqual(got, [md.replace('甲', '改'), md]);
}));

test('尋找列開著切到原始碼，單筆與全部取代都要改到正在看的稿子', () => withApp(async ({ page }) => {
  const got = await page.evaluate(() => {
    files.push({ id: 'findsource', name: 's.md', content: '前段\n\n甲乙甲' });
    switchFile('findsource');
    openFind(true);
    document.querySelector('#fb-input').value = '甲';
    document.querySelector('#fb-rep').value = '改';
    cmdSrcMode();
    srcview.focus(); srcview.setSelectionRange(0, 0);
    document.execCommand('insertText', false, '新');
    gotoHit(1);
    const selected = srcview.value.slice(srcview.selectionStart, srcview.selectionEnd);
    replaceOne();
    const one = srcview.value;
    replaceAll();
    const all = srcview.value;
    cmdSrcMode();
    const raw = serialize();
    cmdUndo();
    return [selected, one, all, raw, serialize()];
  });
  assert.deepEqual(got, ['甲', '新前段\n\n改乙甲', '新前段\n\n改乙改', '新前段\n\n改乙改', '前段\n\n甲乙甲']);
}));

test('論文模式尋找後，在浮動編輯框選取及取代原稿', () => withApp(async ({ page }) => {
  const got = await page.evaluate(async () => {
    files.push({ id: 'findpaper', name: 'p.md', content: '前 **甲乙** 後' });
    switchFile('findpaper');
    __CP170B_THEME_MODE__.setMode('twthesis');
    await new Promise(requestAnimationFrame);
    openFind(true);
    document.querySelector('#fb-input').value = '甲';
    document.querySelector('#fb-rep').value = '改';
    gotoHit(1);
    await new Promise(requestAnimationFrame);
    const pe = document.querySelector('#pe-text');
    const selected = pe.value.slice(pe.selectionStart, pe.selectionEnd);
    replaceOne();
    commitPaperEdit();
    const raw = serialize();
    cmdUndo();
    return [selected, raw, serialize()];
  });
  assert.deepEqual(got, ['甲', '前 **改乙** 後', '前 **甲乙** 後']);
}));

test('焦點還在取代列時，儲存快捷鍵會寫入剛取代的內容', () => withApp(async ({ page }) => {
  await page.evaluate(async () => {
    files.push({ id: 'repsave', name: 'r.md', content: '甲乙' });
    switchFile('repsave');
    openFind(true);
    document.querySelector('#fb-input').value = '甲';
    const rep = document.querySelector('#fb-rep');
    rep.value = '改';
    rep.focus();
    await saveNow(true);
    replaceAll();
  });
  await page.keyboard.press('Meta+s');
  await page.waitForTimeout(250);
  const state = await page.evaluate(() => [saveNeeded, JSON.parse(localStorage.ekdeta).files.find(f => f.id === 'repsave').content]);
  assert.deepEqual(state, [false, '改乙']);
}));
