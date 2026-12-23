/* 單一 HTML 用 Safari 開，論文要和 Chrome 排出同樣的行與頁，列印文件的頁數也要相同。只能在裝了 Xcode 工具的 Mac 上跑，其他電腦跳過。
     node tests/webkit/thesis.mjs [成品.html] [--zooms 1,0.85]    縮放是 Safari「檢視 → 縮小」的倍率
   Safari 用系統內建的同一個核心（WKWebView）代表；比對每一段在第幾頁、有幾行、在哪裡切開。 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadThesisFonts, ready } from '../bench/page.mjs';
import { synthetic } from '../parity/thesis-ratio.mjs';

if (process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0) { console.log('跳過：這台電腦沒有 Safari 核心或 Swift 編譯器'); process.exit(); }
const args = process.argv.slice(2), at = args.indexOf('--zooms'), zooms = (at < 0 ? '1,0.85' : args.splice(at, 2)[1]).split(','), html = resolve(args[0] ?? 'dist/EKdelta.html');
const target = resolve('target/webkit'), source = join(import.meta.dirname, 'host.swift'), host = join(target, 'host'); mkdirSync(target, { recursive: true });
if (!existsSync(host) || statSync(host).mtimeMs < statSync(source).mtimeMs) execFileSync('xcrun', ['swiftc', '-O', source, '-o', host], { stdio: 'inherit' });

/** 在頁面裡執行：開稿件、排版、走到要跳出列印視窗為止。 */
const measure = async (text) => {
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  files.push({ id: 'safari', name: 'safari.md', content: text }); switchFile('safari'); setTwThesisChineseVariant('compact');
  await Promise.all([...editor.querySelectorAll('img')].map((im) => im.decode().catch(() => {}))); await rest(400); clearTimeout(paperTimer); paginatePaper();
  const top = editor.getBoundingClientRect().top, sheets = document.querySelectorAll('#paper-bg .sheet'), stride = sheets[1].getBoundingClientRect().top - sheets[0].getBoundingClientRect().top, range = document.createRange();
  const blocks = [...editor.children].map((el) => {
    const starts = []; let last = null, count = 0; // 每一行從第幾個字開始、在第幾頁
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest('.katex') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    for (let n; (n = walk.nextNode());) for (let k = 0; k < n.data.length; k++) {
      if (/\s/.test(n.data[k])) continue;
      range.setStart(n, k); range.setEnd(n, k + 1); const r = range.getClientRects()[0]; count++;
      if (r && (last === null || r.left < last.left - 1 || r.top > last.top + 14)) starts.push(`${count}@${Math.floor((r.top + r.height / 2 - top) / stride)}`); if (r) last = r;
    }
    return starts.join(' ');
  });
  const add = Node.prototype.appendChild; let printed = 0; const hook = (n) => { if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = () => { printed = n.contentDocument.querySelectorAll('.vpdf-page').length; }; };
  Node.prototype.appendChild = function (n) { const r = add.call(this, n); hook(n); return r; }; const watch = setInterval(() => document.querySelectorAll('iframe').forEach(hook), 1);
  await exportPDFVector(); for (let k = 0; k < 200 && !printed; k++) await rest(20); clearInterval(watch); Node.prototype.appendChild = add;
  return JSON.stringify({ pages: sheets.length, printed, blocks, error: window.__lastPdfError?.message });
};
const text = synthetic(60), script = join(target, 'run.js'), input = join(target, 'text.md');
writeFileSync(script, `await (${ready})(); await (${loadThesisFonts})(); return await (${measure})(text);`); writeFileSync(input, text);
const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=2'], ignoreDefaultArgs: ['--hide-scrollbars'] }), page = await (await browser.newContext({ viewport: null })).newPage();
await page.goto('file://' + html); await page.evaluate(ready); await page.evaluate(loadThesisFonts); const chrome = JSON.parse(await page.evaluate(measure, text)); await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
let bad = 0;
for (const zoom of zooms) {
  const out = join(target, `out-${zoom}.json`), run = spawnSync(host, [html, script, input, out, zoom], { timeout: 60_000, encoding: 'utf8' });
  if (run.status !== 0) { bad++; console.log(`✖ Safari 核心（縮放 ${zoom}）沒有跑完：${run.stdout.slice(0, 300)}`); continue; }
  const safari = JSON.parse(readFileSync(out, 'utf8')), differ = chrome.blocks.map((x, i) => (x === safari.blocks[i] ? -1 : i)).filter((i) => i >= 0), /* 太鬆的行重新分配時，兩種挪法幾乎一樣好，偶爾會選到差一個字的；行數與每一行在第幾頁仍必須相同，而且只能是極少數 */
    shape = (t = '') => t.replace(/\d+@/g, ''), nudged = differ.every((i) => shape(chrome.blocks[i]) === shape(safari.blocks[i])) && differ.length <= 3, same = (!differ.length || nudged) && safari.pages === chrome.pages && safari.printed === chrome.printed && chrome.printed === chrome.pages;
  if (!same) bad++;
  console.log(`${same ? '✔' : '✖'} Safari 核心（縮放 ${zoom}）：${safari.pages} 頁、列印 ${safari.printed} 頁，Chrome ${chrome.pages} 頁、列印 ${chrome.printed} 頁；${chrome.blocks.length} 段裡換行差一個字的 ${differ.length} 段${safari.error ? '　' + safari.error : ''}${differ.slice(0, 2).map((i) => `\n  第 ${i} 段 Chrome「${chrome.blocks[i].slice(0, 90)}」Safari「${safari.blocks[i]?.slice(0, 90)}」`).join('')}`);
}
process.exit(bad ? 1 : 0);
