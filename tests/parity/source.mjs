/* 原始碼模式對照：同樣的隨機修改在兩個成品各做一遍，每一步比對著色層的每一行文字、每一個著色範圍、每一格行號與游標所在行。
     node tests/parity/source.mjs 基準.html 新版.html [--edits 60] [--seed 1] */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { notes } from '../bench/corpus.mjs';
import { ready } from '../bench/page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), take = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : +args.splice(i, 2)[1]; };
const edits = take('edits', 60), seed = take('seed', 1), [before, after] = args;
const mixed = ['---', 'title: 檔頭', '---', '# 標題 *斜體*', '', '一般文字 **粗體** `code` $a_1$ [連結](https://a.b "x") ![圖](a.png)', '> 引言 ==標記==', '- 清單', '- [ ] 待辦', '| a | b |', '| --- | --- |', '| 1 | `2` |', '```js', 'let a = 1; // ``', '```', '<!-- 註解開始', '註解中間', '結束 --> 後面 **粗**', '$$', 'x^2', '$$', '<div>html</div>', '~~~', '圍欄', '~~~', '***', '很長的一行會自動換行，'.repeat(12)].join('\n');
const DOCS = { 各種語法: mixed + '\n\n' + mixed, 筆記: notes(12_000), 空白: '' };

const install = () => {
  let state = 1; const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
  const pieces = ['字', '```', '\n```\n', '---\n', '<!--', '-->', '\n', '\n\n', '**粗**', '$$\n', '~~~', '# 標題\n', '| a | b |\n', '`', '很長'.repeat(80), '- ', '> '];
  window.Probe = {
    seed(n) { state = n; }, rest: async () => { for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 4))); },
    edit() {
      const v = srcview.value, kind = random(10); let a = random(v.length + 1), b = a, text = pieces[random(pieces.length)];
      if (kind < 2) { b = Math.min(v.length, a + random(200)); text = ''; } else if (kind === 2) { a = b = 0; } else if (kind === 3) { a = b = v.length; }
      else if (kind === 4) { a = v.lastIndexOf('\n', a) + 1; b = v.indexOf('\n', a) + 1 || v.length; text = random(2) ? v.slice(a, b).repeat(2) : ''; } else if (kind === 5 && random(4) === 0) { a = 0; b = v.length; text = '全部換掉\n```\n' + v.slice(0, 400); }
      srcview.setRangeText(text, a, b, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); return `${kind}:${a}-${b} ${JSON.stringify(text.slice(0, 20))}`;
    },
    snapshot() {
      const mirror = document.querySelector('#src-highlight'), gutter = document.querySelector('#src-gutter-inner'), lines = [...mirror.children], at = new Map(lines.map((el, i) => [el.firstChild, i]));
      const paint = [...CSS.highlights].filter(([k]) => k.startsWith('src-')).map(([k, h]) => k + ':' + [...h].map((r) => [at.get(r.startContainer) ?? '不在畫面上', r.startOffset, r.endOffset]).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]).join(' ')).join('\n');
      return { 文字: lines.map((el) => el.textContent).join('\n'), 每行一個文字節點: lines.every((el) => el.childNodes.length === 1), 著色: paint, 著色順序: [...CSS.highlights.keys()].filter((k) => k.startsWith('src-')).join(), 行號: [...gutter.children].map((el) => el.textContent + '@' + el.style.height + (el.className === 'src-ln' ? '' : el.className)).join(' '), 目前行: lines.findIndex((el) => el.classList.contains('active')), 樣式: mirror.getAttribute('style') };
    },
  };
};
const browser = await chromium.launch({ channel: 'chrome', headless: true }), failures = []; let compared = 0;
const around = (x, y) => { x = String(x); y = String(y); let i = 0; while (i < x.length && x[i] === y[i]) i++; return `第 ${i} 字  舊「${x.slice(Math.max(0, i - 40), i + 60)}」  新「${y.slice(Math.max(0, i - 40), i + 60)}」`; };
await Promise.all(Object.entries(DOCS).map(async ([name, text], k) => {
  const pages = await Promise.all([before, after].map(async (html) => { const page = await (await browser.newContext({ viewport: { width: 900, height: 700 } })).newPage(); page.on('pageerror', (e) => failures.push(`${name}：頁面錯誤 ${e.message.slice(0, 200)}`)); await page.goto('file://' + resolve(html)); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(install); return page; }));
  const both = (work, arg) => Promise.all(pages.map((p) => p.evaluate(work, arg))), done = [];
  await both(async ([text, seed]) => { files.push({ id: 's', name: 's.md', content: text }); switchFile('s'); cmdSrcMode(); Probe.seed(seed); await Probe.rest(); }, [text, seed * 7919 + k]);
  for (let n = 0; n <= edits; n++) {
    if (n) { const [a, b] = await both(() => Probe.edit()); done.push(a); if (a !== b) { failures.push(`${name} 第 ${n} 步選到不同的修改`); break; } }
    if (n % 20 === 19) await both(async () => { cmdSrcMode(); await Probe.rest(); cmdSrcMode(); });
    await both(() => Probe.rest());
    const [x, y] = await both(() => Probe.snapshot()), bad = Object.keys(x).filter((key) => x[key] !== y[key]); compared++;
    if (bad.length) { failures.push(`${name} 第 ${n} 步後 ${bad.join('、')} 不同　經過：${done.slice(-3).join('　')}\n    ${bad.slice(0, 2).map((key) => key + '：' + around(x[key], y[key])).join('\n    ')}`); break; }
    if (n % 10 === 5) { const [p, q] = await Promise.all(pages.map((page) => page.screenshot({ style: '*{caret-color:transparent!important;transition:none!important}#toast,#save-state{visibility:hidden!important}#app-ver{display:none!important}' }))); compared++; if (!p.equals(q)) { failures.push(`${name} 第 ${n} 步後畫面像素不同　經過：${done.slice(-3).join('　')}`); break; } }
  }
}));
for (const f of failures) console.log('✖ ' + f);
console.log(`原始碼模式對照：比對 ${compared} 次，不同 ${failures.length}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
process.exit(failures.length ? 1 : 0);
