/* 超大文件：遠處的段落沒有內容、高度是估計的（src/editor/hollow.ts、offscreen.ts）。使用者不該察覺：
   看得到的地方一定有正確的內容，跳到哪裡、改哪裡都要對，複製與列印拿到的是整份。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';
import { notes } from '../bench/corpus.mjs';

const TEXT = notes(500_000) + '\n\n## 目標小節\n\n這裡有一個特別的詞：**紫水晶**在這裡。\n\n' + notes(60_000);
const open = async (page, text = TEXT) => { await page.evaluate(async (md) => { files.push({ id: 'huge', name: 'huge.md', content: md }); switchFile('huge'); await new Promise((r) => setTimeout(r, 100)); }, text); await rest(page); };
const rest = async (page) => { await page.waitForFunction(() => !__EKD_OFFSCREEN__.pending && document.fonts.status === 'loaded', null, { timeout: 30_000 }); await page.waitForTimeout(150); };
/** 畫面上的段落：有沒有內容、內容是不是這一段原稿該有的樣子。回傳不對的。 */
const wrong = (page) => page.evaluate(() => {
  const view = scroller.getBoundingClientRect(), bad = [], plain = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.textContent.replace(/\u200b/g, ''); };
  for (const [i, el] of [...editor.children].entries()) {
    const r = el.getBoundingClientRect(); if (!r.height || r.bottom <= view.top || r.top >= view.bottom) continue;
    if (el.matches('.active')) continue;   // 正在編輯的空白段落本來就沒有內容
    if (!el.firstChild) bad.push([i, '沒有內容']);
    else if (!el.matches('.cp162-container-root,.active') && !el.querySelector('[contenteditable=true]') && el.textContent.replace(/\u200b/g, '') !== plain(renderBlockHTML(blocks[i]))) bad.push([i, el.textContent.slice(0, 40), blocks[i].slice(0, 40)]);
    const inner = el.firstElementChild?.getBoundingClientRect(); if (inner && inner.height > r.height + 1.5) bad.push([i, '內容比外框高', inner.height, r.height]);
  }
  return bad;
});
const same = (page, text) => page.evaluate((text) => serialize() === text, text);
const center = (page, find) => page.evaluate((find) => { const el = editor.children[blocks.findIndex((b) => b.includes(find))], r = el.getBoundingClientRect(), v = scroller.getBoundingClientRect(); return Math.round(r.top + r.height / 2 - v.top - v.height / 2); }, find);

describe('超大文件', { concurrency: 2 }, () => {
  test('遠處不留內容；直接跳、連續捲、拖到底，當下看到的都正確', () => withApp(async ({ page }) => {
    await open(page);
    const { total, empty } = await page.evaluate(() => ({ total: editor.children.length, empty: [...editor.children].filter((el) => !el.firstChild).length }));
    assert.ok(total > 4000 && empty > total * 0.7, `${total} 段裡只有 ${empty} 段沒有內容`);
    for (const part of [0.5, 0.93, 1, 0.31, 0.311, 0]) {
      await page.evaluate((p) => new Promise((r) => { scroller.scrollTop = p * scroller.scrollHeight; requestAnimationFrame(() => requestAnimationFrame(r)); }), part);   // 只等一格畫面
      assert.deepEqual(await wrong(page), [], `剛跳到 ${part}`);
      await rest(page); assert.deepEqual(await wrong(page), [], `停在 ${part}`);
    }
    await page.mouse.move(640, 450);
    for (let k = 0; k < 40; k++) { await page.mouse.wheel(0, 1500); if (k % 8 === 7) assert.deepEqual(await wrong(page), [], `滾輪 ${k}`); }
    const still = await page.evaluate(async () => { const el = editor.children[Math.round(editor.children.length / 2)]; el.scrollIntoView(); await new Promise((r) => setTimeout(r, 60)); const first = [...editor.children].find((e) => e.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 5), top = first.getBoundingClientRect().top; await new Promise((r) => setTimeout(r, 2500)); return first.getBoundingClientRect().top - top; });
    assert.ok(Math.abs(still) <= 1, `背景量尺寸時，看著的內容移動了 ${still} 像素`);
  }));

  test('大綱、尋找跳到遠處：停在正中央，在那裡打字、復原', () => withApp(async ({ page }) => {
    await open(page);
    await page.evaluate(() => { switchTab('outline'); }); await page.waitForTimeout(200);
    await page.evaluate(() => [...document.querySelectorAll('.outline-item')].find((el) => el.textContent.includes('目標小節')).click()); await page.waitForTimeout(700);
    assert.ok(Math.abs(await center(page, '## 目標小節')) < 40, `大綱：離中央 ${await center(page, '## 目標小節')}`); assert.deepEqual(await wrong(page), []);
    await page.keyboard.press('Meta+ArrowRight'); await page.keyboard.type('新字'); await rest(page);
    assert.ok((await page.evaluate(() => blocks)).includes('## 目標小節新字'));
    await page.evaluate(() => { deactivate(true); scroller.scrollTop = 0; }); await rest(page);
    await page.evaluate(() => { document.querySelector('#fb-input').value = '紫水晶'; openFind(false); gotoHit(1); }); await page.waitForTimeout(700);
    assert.ok(Math.abs(await center(page, '紫水晶')) < 40, `尋找：離中央 ${await center(page, '紫水晶')}`);
    assert.equal(await page.evaluate(() => getSelection().toString()), '紫水晶'); await page.evaluate(() => closeFind());
    await page.evaluate(() => { cmdUndo(); }); await rest(page);
    assert.ok(await same(page, TEXT), '復原之後和原稿不同');
  }));

  test('尋找的標示：捲到哪裡都看得到', () => withApp(async ({ page }) => {
    await open(page);
    await page.evaluate(() => { document.querySelector('#fb-input').value = '退火'; openFind(false); doSearch(); });
    const marked = () => page.evaluate(() => { const v = scroller.getBoundingClientRect(), marks = [...(CSS.highlights.get('ty-find-all') ?? [])].map((r) => r.getBoundingClientRect()).filter((r) => r.width && r.bottom > v.top && r.top < v.bottom).length; const text = [...editor.children].filter((el) => { const r = el.getBoundingClientRect(); return r.height && r.top > v.top && r.bottom < v.bottom; }).map((el) => el.textContent).join('\n'); return [marks, text.split('退火').length - 1]; });
    for (const part of [0, 0.5, 0.8]) { await page.evaluate((p) => { scroller.scrollTop = p * scroller.scrollHeight; }, part); await page.waitForTimeout(300); const [marks, there] = await marked(); assert.ok(marks >= there, `${part}：畫面上有 ${there} 處，只標了 ${marks} 處`); }
  }));

  test('全選複製、跨很遠選取再刪、全部取代，原稿都對', () => withApp(async ({ page }) => {
    await open(page);
    const copy = () => page.evaluate(() => { let got = ''; const t = new DataTransfer(), e = new ClipboardEvent('copy', { clipboardData: t, bubbles: true, cancelable: true }); (document.activeElement ?? editor).dispatchEvent(e); got = t.getData('text/plain'); return got; });
    const box = await page.evaluate(() => { const r = editor.children[2].getBoundingClientRect(); return [r.left + 60, r.top + 10]; }); await page.mouse.click(...box); await page.keyboard.press('Meta+a'); await page.waitForTimeout(400);
    const copied = await copy(); assert.ok(copied.trimEnd() === TEXT.trimEnd(), `複製到 ${copied.length} 字，原稿 ${TEXT.length} 字，開頭「${copied.slice(0, 30)}」結尾「${copied.slice(-30)}」`);
    const plain = (from) => page.evaluate((from) => { const i = blocks.findIndex((b, i) => i > from && b.startsWith("這一段沒有任何格式")), el = editor.children[i]; el.scrollIntoView({ block: 'center' }); return new Promise((r) => setTimeout(() => { const b = el.getBoundingClientRect(); r([i, b.left, b.top + 12]); }, 200)); }, from);
    const [i, x, y] = await plain(500); await page.mouse.click(x + 100, y); await page.waitForTimeout(100);
    const [j, x2, y2] = await plain(7000); await page.keyboard.down('Shift'); await page.mouse.click(x2 + 100, y2); await page.keyboard.up('Shift'); await page.waitForTimeout(300);
    const want = await page.evaluate(([i, j]) => { return { i, j, a: blocks[i], b: blocks[j], count: blocks.length }; }, [i, j]);
    await page.keyboard.press('Backspace'); await rest(page);
    const after = await page.evaluate((i) => ({ joined: blocks[i], count: blocks.length }), i);
    assert.equal(after.count, want.count - (j - i)); assert.ok(want.a.startsWith(after.joined.slice(0, 5)) && want.b.endsWith(after.joined.slice(-5)), JSON.stringify([want, after]));
    assert.deepEqual(await wrong(page), []); await page.evaluate(() => { cmdUndo(); }); await rest(page); assert.ok(await same(page, TEXT), '復原之後和原稿不同');
    const before = await page.evaluate(() => { document.querySelector('#fb-input').value = '退火'; document.querySelector('#fb-rep').value = '加熱處理一段時間'; openFind(true); scroller.scrollTop = 0.6 * scroller.scrollHeight; return new Promise((r) => setTimeout(() => r([...editor.children].findIndex((e) => e.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 5)), 300)); });
    await page.evaluate(() => { replaceAll(); closeFind(); }); await page.waitForTimeout(100);
    assert.ok(await same(page, TEXT.replaceAll('退火', '加熱處理一段時間')), '全部取代的結果不對'); assert.deepEqual(await wrong(page), []);
    const now = await page.evaluate(() => [...editor.children].findIndex((e) => e.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 5)); assert.ok(Math.abs(now - before) <= 2, `取代前看著第 ${before} 段，取代後變成第 ${now} 段`);
  }));

  test('改字級、主題、寬度、進出原始碼：看著的那一段留在畫面上', () => withApp(async ({ page }) => {
    await open(page);
    const first = () => page.evaluate(() => [...editor.children].findIndex((e) => e.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top + 5));
    await page.evaluate(() => { scroller.scrollTop = 0.55 * scroller.scrollHeight; }); await rest(page);
    const steps = { 大兩級: () => { fontZoom(1); fontZoom(1); }, 還原: () => fontZoom(0), 換主題: () => setTheme('night'), 原始碼來回: async () => { cmdSrcMode(); await new Promise((r) => setTimeout(r, 300)); cmdSrcMode(); await new Promise((r) => setTimeout(r, 400)); } };
    for (const [name, step] of Object.entries(steps)) { const was = await first(); await page.evaluate(step); await page.waitForTimeout(300); assert.deepEqual(await wrong(page), [], name); await rest(page); const now = await first(); assert.ok(Math.abs(now - was) <= 4, `${name}：原本看第 ${was} 段，變成第 ${now} 段`); }
    const was = await first(); await page.setViewportSize({ width: 900, height: 800 }); await page.waitForTimeout(400); await rest(page); assert.deepEqual(await wrong(page), []); assert.ok(Math.abs(await first() - was) <= 6, '改寬度');
  }));

  test('原始碼模式進出兩次：著色層與行號每次都完整，離開就收掉', () => withApp(async ({ page }) => {
    await open(page);
    for (let round = 0; round < 2; round++) {
      await page.evaluate(() => cmdSrcMode()); await page.waitForTimeout(500);
      const layer = await page.evaluate(() => { const mark = document.querySelector('#src-highlight'), text = [...mark.children].map((el) => el.textContent.replace(/^\u200b$/, '')).join('\n'); return { same: text === srcview.value, lines: srcview.value.split('\n').length, numbers: document.querySelector('#src-gutter-inner').childElementCount, gap: Math.abs(mark.scrollHeight - srcview.scrollHeight), color: CSS.highlights.get('src-math').size }; });
      assert.ok(layer.same && layer.numbers === layer.lines && layer.gap <= 2 && layer.color > 5, JSON.stringify(layer));
      await page.evaluate(() => { const at = srcview.value.indexOf('紫水晶'); srcview.setRangeText('大', at, at, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '大' })); }); await page.waitForTimeout(150);
      await page.evaluate(() => cmdSrcMode()); await page.waitForTimeout(300); await rest(page); assert.deepEqual(await wrong(page), []);
      assert.equal(await page.evaluate(() => document.querySelector('#src-highlight').childElementCount), 0);
    }
    assert.ok(await same(page, TEXT.replace('紫水晶', '大大紫水晶'))); await page.evaluate(() => { cmdUndo(); cmdUndo(); }); assert.ok(await same(page, TEXT), '復原');
  }));

  test('原始碼的顏色：只畫畫面附近，但看得到的每一行都要對，捲動、打字、改圍欄之後也是', () => withApp(async ({ page }) => {
    await open(page); await page.evaluate(() => cmdSrcMode()); await page.waitForTimeout(500);
    /** 看得到的每一行，和從頭逐行算出來的顏色比 */
    const check = async (name) => { const r = await page.evaluate(() => {
      const mark = document.querySelector('#src-highlight'), view = srcview.getBoundingClientRect(), st = { fence: '', front: false, comment: false }, want = srcview.value.split('\n').map((line, i) => srcLineTokens(line, st, i));
      const have = new Map(); let total = 0; for (const [kind, h] of CSS.highlights) if (kind.startsWith('src-')) for (const range of h) { total++; const list = have.get(range.startContainer) ?? []; list.push(kind.slice(4) + range.startOffset + '-' + range.endOffset); have.set(range.startContainer, list); }
      const wrong = []; let seen = 0; [...mark.children].forEach((el, i) => { const b = el.getBoundingClientRect(); if (b.bottom < view.top || b.top > view.bottom) return; seen++; const a = want[i].map((t) => t.kind + t.start + '-' + t.end).sort().join(), c = (have.get(el.firstChild) ?? []).sort().join(); if (a !== c) wrong.push([i, a, c]); });
      return { wrong: wrong.slice(0, 3), seen, total };
    }); assert.deepEqual(r.wrong, [], name); assert.ok(r.seen > 5 && r.total < 6000, `${name}：${JSON.stringify(r)}`); };
    const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await check('剛進來');
    for (const part of [0.4, 0.41, 1, 0.7, 0]) { await page.evaluate((p) => { srcview.scrollTop = p * srcview.scrollHeight; }, part); await frame(); await check(`捲到 ${part}`); }
    const type = (text, at) => page.evaluate(([text, at]) => { srcview.setRangeText(text, at, at, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); }, [text, at]);
    await type('**新字** $x$ ', 20); await frame(); await check('打字'); await type('```\n', 0); await frame(); await check('最前面多一個圍欄，後面全部變成程式碼'); await type('```\n', 4); await frame(); await check('圍欄收尾');
    await page.evaluate(() => { srcview.scrollTop = 0.5 * srcview.scrollHeight; }); await frame(); await check('捲到中間');
    await page.evaluate(() => { srcview.value = srcview.value.split('\n').slice(0, 3000).join('\n'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' })); }); await frame(); await check('刪到門檻以下'); 
  }));

  test('列印之前全部放回來，和從來沒拿掉過一樣', () => withApp(async ({ page }) => {
    await open(page); for (const part of [0.2, 0.7, 0.4, 0]) { await page.evaluate((p) => { scroller.scrollTop = p * scroller.scrollHeight; }, part); await rest(page); }
    const bad = await page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); const t = document.createElement('template'); return [...editor.children].filter((el, i) => { if (el.matches('.cp162-container-root,.cp162-source-shadow')) return false; t.innerHTML = renderBlockHTML(blocks[i]); return el.classList.contains('offscreen') || t.innerHTML.replace(/ data-cp1[^ >]*/g, '') !== el.innerHTML.replace(/ data-cp1[^ >]*/g, ''); }).map((el) => [el.className, el.innerHTML.slice(0, 80)]).slice(0, 4); });
    assert.deepEqual(bad, []);
  }));
});
