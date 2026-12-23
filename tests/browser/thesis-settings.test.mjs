/* 臺灣論文的字型、字級、版型寫在文件裡（core/thesis-settings.ts）：換一台電腦打開也要一樣。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const COVER = '```twthesis-titlepage\n中文標題: 範例\n研究生中文: 王小明\n```';
const BODY = '# 緒論\n\n' + Array.from({ length: 30 }, (_, i) => `第${i + 1}段。` + '這是用來測試版面設定的合成內文，長度足夠跨過好幾行，才看得出字級和版型的差別。'.repeat(4)).join('\n\n');
const block = (...lines) => '```twthesis-settings\n' + lines.join('\n') + '\n```';

/** 開一份合成稿；computer 是這台電腦原本的設定。 */
const open = (page, content, { computer = {}, mode = 'twthesis' } = {}) => page.evaluate(async ([content, computer, mode]) => {
  Object.assign(settings, computer);
  files.push({ id: 't', name: 't.md', content });
  __CP170B_THEME_MODE__.setMode(mode); switchFile('t');
  await new Promise((r) => setTimeout(r, 700));
}, [content, computer, mode]);
const look = (page) => page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 500));
  const p = [...editor.querySelectorAll('p.md-p')].find((el) => el.textContent.startsWith('第1段'));
  return { classes: ['twthesis-digital-compact', 'twthesis-digital-book', 'twthesis-print'].filter((c) => document.body.classList.contains(c)).join(),
    size: editor.style.getPropertyValue('--fz-pd'), font: editor.style.getPropertyValue('--twthesis-font').slice(0, 30), indent: getComputedStyle(p).textIndent !== '0px',
    routes: document.getElementById('user-font-routing')?.textContent ?? '', pages: document.querySelectorAll('#paper-bg .sheet').length, text: serialize() };
});

test('論文的版面設定跟著文件走', { concurrency: false }, async (t) => {
  const other = { twthesisPrint: false, twthesisDigitalStyle: 'compact', fzPaper: 4, thesisIndentZh: 'none' };
  await t.test('兩台設定不同的電腦打開同一份文件，排出來一樣', async () => {
    const text = [block('版型: 紙本版', '字級: 11.5 pt', '中文字型: 標楷體', '英文字型: Times New Roman'), COVER, BODY].join('\n\n'), seen = [];
    for (const computer of [{}, { ...other, userFonts: { twthesisZhCjk: '黑體', twthesisZhLatin: 'Arial' } }]) await withApp(async ({ page }) => { await open(page, text, { computer }); seen.push(await look(page)); assert.deepEqual(page.errors, []); });
    assert.deepEqual(seen[0], seen[1]);
    assert.equal(seen[0].classes, 'twthesis-print'); assert.equal(seen[0].size, '-0.5pt'); assert.equal(seen[0].indent, true);
    assert.match(seen[0].routes, /標楷體/); assert.match(seen[0].routes, /Times New Roman/); assert.equal(seen[0].text, text);
  });
  await t.test('A＋、選單改的是文件，不動這台電腦的設定；復原會一起還原', () => withApp(async ({ page }) => {
    const text = ['<!-- 註解 -->', block('# 自己的註解', '版型：電子版 1', '字級: 12 pt', '我的欄位: 保留'), COVER, BODY].join('\n\n');
    await open(page, text);
    assert.equal((await look(page)).classes, 'twthesis-digital-compact');
    await page.evaluate(() => { fontZoom(1); fontZoom(1); });
    let now = await look(page);
    assert.equal(now.text, text.replace('字級: 12 pt', '字級: 13 pt')); assert.equal(now.size, '1pt');
    await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 500)); setTwThesisChineseVariant('print'); });
    now = await look(page);
    assert.equal(now.text, text.replace('字級: 12 pt', '字級: 13 pt').replace('版型：電子版 1', '版型： 紙本版')); assert.equal(now.classes, 'twthesis-print');
    assert.deepEqual(await page.evaluate(() => [settings.fzPaper, settings.twthesisPrint]), [0, false]);
    await page.evaluate(() => cmdUndo()); now = await look(page);
    assert.equal(now.classes, 'twthesis-digital-compact'); assert.equal(now.size, '1pt');
    await page.evaluate(() => { cmdUndo(); cmdUndo(); }); now = await look(page);
    assert.equal(now.text, text); assert.equal(now.size, '0pt');
    await page.evaluate(() => cmdRedo()); assert.equal((await look(page)).size, '0.5pt');
    assert.deepEqual(page.errors, []);
  }));
  await t.test('舊論文沒有設定區塊：打開不會改到文件，調整時才加在封面前面，不佔版面', () => withApp(async ({ page }) => {
    const text = COVER + '\n\n' + BODY;
    await open(page, text, { computer: other });
    const before = await look(page);
    assert.equal(before.text, text); assert.equal(before.classes, 'twthesis-digital-compact'); assert.equal(before.size, '2pt'); assert.equal(before.indent, false);
    await page.evaluate(() => fontZoom(-1));
    const after = await look(page);
    assert.equal(after.text, block('版型: 電子版 1（精簡）', '字級: 13.5 pt', '中文字型: 預設', '英文字型: 預設', '首行縮排: 無') + '\n\n' + text);
    await page.evaluate(() => fontZoom(1));
    const back = await look(page);
    assert.equal(back.pages, before.pages); assert.equal(back.size, before.size); assert.equal(back.classes, before.classes);
    assert.equal(await page.evaluate(() => settings.fzPaper), 4);
    assert.equal(await page.evaluate(() => editor.children[0].offsetHeight), 0);
  }));
  await t.test('一般文件借用論文版面看：不寫進文件，改這台電腦的設定', () => withApp(async ({ page }) => {
    await open(page, BODY);
    await page.evaluate(() => { fontZoom(1); setTwThesisChineseVariant('print'); });
    const now = await look(page);
    assert.equal(now.text, BODY); assert.equal(now.size, '0.5pt'); assert.equal(now.classes, 'twthesis-print');
    assert.deepEqual(await page.evaluate(() => [settings.fzPaper, settings.twthesisPrint]), [1, true]);
  }));
  await t.test('原始碼模式：改得到設定，游標留在原處，瀏覽器的復原還在', () => withApp(async ({ page }) => {
    const text = [block('字級: 12 pt'), COVER, BODY].join('\n\n');
    await open(page, text);
    await page.evaluate(async () => { cmdSrcMode(); await new Promise((r) => setTimeout(r, 300)); const at = srcview.value.indexOf('第3段'); srcview.focus(); srcview.setSelectionRange(at, at); fontZoom(1); });
    assert.equal(await page.evaluate(() => srcview.value), text.replace('12 pt', '12.5 pt'));
    assert.equal(await page.evaluate(() => srcview.value.slice(srcview.selectionStart, srcview.selectionStart + 3)), '第3段');
    await page.evaluate(() => document.execCommand('undo')); assert.equal(await page.evaluate(() => srcview.value), text);
    await page.evaluate(() => { srcview.value = srcview.value.replace('字級: 12 pt', '字級: 14 pt'); srcview.dispatchEvent(new Event('input', { bubbles: true })); cmdSrcMode(); });
    const now = await look(page);
    assert.equal(now.size, '2pt'); assert.match(now.text, /字級: 14 pt/);
  }));
  await t.test('英文論文用英文寫；看不懂的內容用預設值；字型名稱不能夾帶程式碼', () => withApp(async ({ page }) => {
    await open(page, ['```twthesis-settings\nlayout: Print\nfont-size: huge\nlatin-font: Arial"</style><script>window.bad=1</script>\n```', COVER, BODY].join('\n\n'), { mode: 'twthesis-en' });
    const now = await look(page);
    assert.equal(now.classes, 'twthesis-print'); assert.equal(now.size, '0pt'); assert.doesNotMatch(now.routes, /[<>]/); assert.equal(await page.evaluate(() => window.bad), undefined);
    await page.evaluate(() => setTwThesisEnglishVariant(false));
    assert.match((await look(page)).text, /^```twthesis-settings\nlayout: digital\n/);
  }));
});
