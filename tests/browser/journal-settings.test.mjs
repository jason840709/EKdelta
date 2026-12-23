/* 國際論文的版面設定：調整時才寫進文件；打開、切換模式、換文件都不動原稿。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const NOTE = '# 筆記\n\n第一段文字。\n\n- 清單\n- 第二項\n\n結尾';
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page) => page.evaluate(() => [settings.srcmode ? srcview.value : serialize(), activeFile().content]);
/** 開一份文件並進入國際論文模式，等背景工作都跑過幾輪。 */
async function enter(page, content, id = 'n') {
  await page.evaluate(([content, id]) => { files.push({ id, name: id + '.md', content }); switchFile(id); __CP171__.enterIntlMode(); }, [content, id]);
  await rest(1500);
}
/** 和版面設定面板按下去走同一條路。 */
const adjust = (page, key, value) => page.evaluate(async ([key, value]) => {
  settings[key] = value; const D = __CP171__.registry.revtexDocumentSettings; D.normalizeRuntime(null, { replace: false, reason: 'layout-panel' }); D.runtimeChanged('layout-panel'); await new Promise((r) => setTimeout(r, 500));
}, [key, value]);

test('國際論文的設定調整時才寫', { concurrency: false }, async (t) => {
  await t.test('只是切過去看、換文件、打字、進出原始碼，都不會多出設定', () => withApp(async ({ page }) => {
    await enter(page, NOTE);
    assert.deepEqual(await text(page), [NOTE, NOTE]);
    assert.equal(await page.evaluate(() => __CP171__.isIntlMode()), true);
    await page.evaluate(() => { files.push({ id: 'b', name: 'b.md', content: '另一份' }); switchFile('b'); }); await rest(700);
    assert.deepEqual(await text(page), ['另一份', '另一份']);
    await page.evaluate(() => switchFile('n')); await rest(700);
    await page.evaluate(() => { cmdSrcMode(); srcview.focus(); srcview.setSelectionRange(srcview.value.length, srcview.value.length); });
    await page.keyboard.insertText('新字'); await rest(700); await page.evaluate(() => { cmdSrcMode(); }); await rest(700);
    assert.deepEqual(await text(page), [NOTE + '新字', NOTE + '新字']);
    await page.evaluate(() => __CP170B_THEME_MODE__.setMode('markdown')); await rest(500);
    assert.deepEqual(await text(page), [NOTE + '新字', NOTE + '新字']);
    assert.deepEqual(page.errors, []);
  }));
  await t.test('調整一項就寫在最前面；復原會連版面一起還原，重做會加回來', () => withApp(async ({ page }) => {
    await enter(page, NOTE);
    await adjust(page, 'revtexPaper', 'a4paper');
    const [now] = await text(page);
    assert.ok(now.startsWith('```revtex-settings\n') && now.endsWith('```\n\n' + NOTE)); assert.match(now, /^revtexPaper: a4paper$/m);
    await page.evaluate(() => cmdUndo()); await rest(900);
    assert.deepEqual(await text(page), [NOTE, NOTE]); assert.equal(await page.evaluate(() => settings.revtexPaper), 'letterpaper');
    await page.evaluate(() => cmdRedo()); await rest(900);
    assert.deepEqual(await text(page), [now, now]); assert.equal(await page.evaluate(() => settings.revtexPaper), 'a4paper');
    await page.evaluate(() => { files.push({ id: 'b', name: 'b.md', content: '另一份' }); switchFile('b'); }); await rest(700);
    assert.deepEqual([(await text(page))[0], await page.evaluate(() => settings.revtexPaper)], ['另一份', 'letterpaper']);
    await page.evaluate(() => switchFile('n')); await rest(700);
    assert.deepEqual([(await text(page))[0], await page.evaluate(() => settings.revtexPaper)], [now, 'a4paper']);
  }));
  await t.test('已經有設定的稿件照設定排，打開時一個字都不改；在原始碼刪掉就回到預設，不會自己補回來', () => withApp(async ({ page }) => {
    const own = '---\ntitle: x\n---\n\n```revtex-settings\n# 我的註解\nrevtexPaper: a4paper\nmyField: 1\n```\n\n' + NOTE;
    await enter(page, own);
    assert.deepEqual(await text(page), [own, own]); assert.equal(await page.evaluate(() => settings.revtexPaper), 'a4paper');
    await page.evaluate(() => { cmdSrcMode(); const v = srcview.value, a = v.indexOf('```revtex'), z = v.indexOf('```\n\n', a + 5) + 5; srcview.focus(); srcview.setSelectionRange(a, z); document.execCommand('delete'); }); await rest(900);
    assert.equal((await text(page))[0], own.replace(/```revtex-settings[^]*?```\n\n/, '')); assert.equal(await page.evaluate(() => settings.revtexPaper), 'letterpaper');
  }));
  await t.test('原始碼模式調整：游標與焦點不動，瀏覽器的復原還在', () => withApp(async ({ page }) => {
    await enter(page, NOTE);
    await page.evaluate(() => { cmdSrcMode(); const at = srcview.value.indexOf('第一段'); srcview.focus(); srcview.setSelectionRange(at, at); }); await rest(300);
    await page.evaluate(() => { const b = document.createElement('button'); b.id = 'probe'; document.body.append(b); b.focus(); });
    await adjust(page, 'revtexPaper', 'a4paper');
    const [now, saved] = await text(page); assert.equal(now, saved); assert.match(now, /^```revtex-settings\n/);
    assert.deepEqual(await page.evaluate(() => [srcview.value.slice(srcview.selectionStart, srcview.selectionStart + 3), document.activeElement.id]), ['第一段', 'probe']);
    await page.evaluate(() => { srcview.focus(); document.execCommand('undo'); }); await rest(900);
    assert.equal((await text(page))[0], NOTE); assert.equal(await page.evaluate(() => settings.revtexPaper), 'letterpaper');
  }));
});
