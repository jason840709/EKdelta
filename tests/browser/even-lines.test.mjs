/* 左右對齊的中文行不能撐得太開（src/layout/even-lines.ts）。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadThesisFonts, ready } from '../bench/page.mjs';
import { withoutEvenLines } from '../parity/intended.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const PARTS = ['本文件的最新版本可於線上取得：https://example.org/documentation/user-guide-en/index.html。本文件提供多種語言版本，即英文、法文與俄文；所有語言版本皆列於線上頁面 <https://example.org/documentation/>。',
  '其主要設計目的為分析透過掃描探針顯微鏡技術，包含原子力顯微鏡（Atomic Force Microscopy，AFM）、磁力顯微鏡（Magnetic Force Microscopy，MFM）、掃描穿隧顯微鏡（Scanning Tunneling Microscopy，STM）及掃描近場光學顯微鏡（Near-field Scanning Optical Microscopy，NSOM）所測得之高度場資料。',
  '設定檔位於 C:\\libs\\Python\\Win32\\python27_d.lib 資料夾，函式 `gwy_app_data_browser_get_current` 會傳回**目前開啟**的資料，其中 $E_F$ 與 $\\sum_{n=1}^{m}h_n$ 由儀器決定。', '- 清單裡的長名稱 anticlockwise-rotation-parameter-estimation 也要能正常排版，不要讓前一行空出一大片。'];
const DOC = Array.from({ length: 48 }, (_, i) => (i % 9 ? '' : `# 第 ${i} 章\n\n`) + (PARTS[i % 4].startsWith('-') ? '- ' + '前面的字'.repeat(i % 7) + PARTS[3].slice(2) : '補上不同長度的開頭文字，讓換行落在各種位置，'.slice(0, i % 23) + PARTS[i % 4])).join('\n\n');

describe('中文行的鬆緊', () => {
  let browser; const plain = resolve('target/even-off.html');
  before(async () => { mkdirSync('target', { recursive: true }); writeFileSync(plain, withoutEvenLines(readFileSync('dist/EKdelta.html', 'utf8'))); browser = await chromium.launch({ channel: 'chrome', headless: true }); });
  after(() => browser.close());
  const open = async (file) => {
    const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); page.on('dialog', (d) => d.accept());
    await page.goto('file://' + resolve(file)); await page.evaluate(ready); await page.evaluate(loadThesisFonts);
    await page.evaluate(async (text) => { files.push({ id: 'even', name: 'even.md', content: text }); switchFile('even'); setTwThesisChineseVariant('compact'); await new Promise((r) => setTimeout(r, 500)); clearTimeout(paperTimer); paginatePaper(); }, DOC);
    return page;
  };
  /** 每一行相鄰中文字之間多撐開幾分之幾個字，以及文件的文字與頁數。 */
  const look = (page) => page.evaluate(() => {
    const range = document.createRange(), stretch = [], han = /[\u4e00-\u9fff]/;
    for (const p of editor.querySelectorAll('p.md-p,li')) {
      const size = parseFloat(getComputedStyle(p).fontSize), walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), line = new Map(); let last = null;
      for (let n; (n = walk.nextNode());) { if (n.parentElement.closest('.katex')) { last = null; continue; } for (let i = 0; i < n.data.length; i++) { range.setStart(n, i); range.setEnd(n, i + 1); const r = range.getClientRects()[0]; if (!r) continue; const ch = n.data[i]; if (last && han.test(ch) && han.test(last.ch) && Math.abs(r.top - last.r.top) < 3) { const k = Math.round(r.top); if (!line.has(k)) line.set(k, []); line.get(k).push((r.left - last.r.left) / size - 1); } last = { r, ch }; } }
      for (const gaps of line.values()) if (gaps.length >= 4) stretch.push(gaps.sort((a, b) => a - b)[gaps.length >> 1]);
    }
    return { worst: Math.max(...stretch), loose: stretch.filter((s) => s > 0.14).length, text: editor.textContent, source: serialize(), pages: document.querySelector('#paper-bg').children.length, marks: editor.querySelectorAll('[data-even]').length, html: editor.innerHTML.replace(/data-ll-[a-z-]+="[^"]*"/g, '') };
  });

  test('太鬆的行會消失，文字、原稿與頁數都不變', async () => {
    const [on, off] = await Promise.all([open('dist/EKdelta.html'), open(plain)]), [a, b] = await Promise.all([look(on), look(off)]);
    assert.ok(b.loose > 5, `這份稿件要真的有太鬆的行，只有 ${b.loose}`);
    assert.equal(a.loose, 0, `還有 ${a.loose} 行太鬆，最多 ${a.worst.toFixed(2)}`);
    assert.equal(a.text, b.text); assert.equal(a.source, b.source); assert.ok(Math.abs(a.pages - b.pages) <= 1); assert.equal(b.marks, 0); assert.ok(a.marks > 5);
    await on.evaluate(() => { paginatePaper(); paginatePaper(); }); assert.equal((await look(on)).html, a.html, '再排一次結果要相同');
    await on.evaluate(() => __CP170B_THEME_MODE__.setMode('markdown')); await on.waitForTimeout(300); assert.equal(await on.evaluate(() => editor.querySelectorAll('[data-even]').length), 0, '離開論文模式要全部拿掉');
    await Promise.all([on.context().close(), off.context().close()]);
  });

  test('在整理過的段落上點一下，編輯框的游標落在點到的字', async () => {
    const page = await open('dist/EKdelta.html'), wrong = [];
    const spots = await page.evaluate(() => [...editor.children].map((el, i) => (el.querySelector('span[data-even]') ? i : -1)).filter((i) => i >= 0).slice(0, 5));
    assert.ok(spots.length >= 3);
    for (const i of spots) for (const inside of [true, false]) {
      const spot = await page.evaluate(([i, inside]) => { const el = editor.children[i], span = el.querySelector('span[data-even]'); el.scrollIntoView({ block: 'center' }); const n = inside ? span.firstChild : span.nextSibling, range = document.createRange(); range.setStart(n, 1); range.setEnd(n, 2); const r = range.getClientRects()[0]; return { x: r.left + r.width * 0.2, y: (r.top + r.bottom) / 2, next: n.data.slice(1, 5) }; }, [i, inside]);
      await page.mouse.click(spot.x, spot.y); await page.waitForTimeout(150);
      const got = await page.evaluate(() => { const box = document.querySelector('#pe-text'); return box.value.slice(box.selectionStart, box.selectionStart + 4); }); if (!got.startsWith(spot.next)) wrong.push(`${i} 要「${spot.next}」得「${got}」`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    }
    assert.deepEqual(wrong, []); await page.context().close();
  });

  test('改字之後的鬆緊，和整份重排的結果相同', async () => {
    const page = await open('dist/EKdelta.html');
    for (let n = 1; n <= 6; n++) await page.evaluate(async (n) => { const i = blocks.findIndex((b, k) => k > 6 * n && b.includes('顯微鏡')); openPaperEdit(i, 0); const box = document.querySelector('#pe-text'); box.setRangeText('改動'.repeat(n), 4, 4, 'end'); box.dispatchEvent(new InputEvent('input', { bubbles: true })); commitPaperEdit(); await new Promise((r) => setTimeout(r, 400)); }, n);
    const quick = await look(page); await page.evaluate(() => { document.body.classList.add('x-again'); clearTimeout(paperTimer); paginatePaper(); document.body.classList.remove('x-again'); paginatePaper(); });
    const full = await look(page); assert.equal(quick.loose, 0); assert.equal(quick.html, full.html); await page.context().close();
  });

  test('排好之後畫面不再動；瀏覽器改了預設值，換行也不變', async () => {
    const page = await open('dist/EKdelta.html'), first = await look(page);
    const moves = await page.evaluate(async () => { // 盯著看一秒半：排好之後一格都不能再變
      const now = () => editor.innerHTML.length + '|' + editor.offsetHeight + '|' + editor.lastElementChild.getBoundingClientRect().top + '|' + [...editor.querySelectorAll('[data-even]')].length; let last = now(), n = 0;
      for (const end = performance.now() + 1500; performance.now() < end;) { await new Promise((r) => requestAnimationFrame(r)); const next = now(); if (next !== last) { n++; last = next; } } return n; });
    assert.equal(moves, 0, `排好之後畫面又動了 ${moves} 次`);
    await page.addStyleTag({ content: 'html,body{text-autospace:normal;line-break:loose;hyphens:auto;word-break:break-all;text-wrap:balance;font-kerning:none;hanging-punctuation:allow-end}' });
    await page.evaluate(() => { clearTimeout(paperTimer); paginatePaper(); }); const again = await look(page);
    assert.equal(again.html, first.html); assert.equal(again.pages, first.pages); await page.context().close();
  });
});
