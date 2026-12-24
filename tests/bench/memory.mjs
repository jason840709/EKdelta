/* 打開大檔案要用多少記憶體。超過上限就算失敗，避免之後不知不覺變回會拖垮電腦的程度。
     node tests/bench/memory.mjs                          目前的成品開 100 萬字（npm run test:memory）
     node tests/bench/memory.mjs --chars 30,100,300       單位是萬字；300 萬字約要一分鐘
     node tests/bench/memory.mjs 舊=甲.html 新=乙.html      比較版本，不檢查上限
   量的是畫面程序的實際占用（含被系統壓縮、換出的部分），和「活動監視器」的「記憶體」欄相同。
   用 macOS 內建的 footprint 指令，所以只能在 Mac 上量。 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { notes } from './corpus.mjs';
import { ready } from './page.mjs';

if (process.platform !== 'darwin') { console.log('只能在 macOS 上量，略過'); process.exit(); }
/** 每一種長度的上限（MB）。2026-12 量到 223、371、662；2.0.2 是 331、744、1574，1.3.2 是 528、1444、3690 以上。 */
const LIMIT = { 30: 330, 100: 520, 300: 900 };
const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), at = args.indexOf('--chars'), sizes = (at < 0 ? '100' : args.splice(at, 2)[1]).split(',').map(Number);
const variants = (args.length ? args : ['目前=dist/EKdelta.html']).map((a) => { const i = a.indexOf('='); return [a.slice(0, i), 'file://' + resolve(a.slice(i + 1))]; });

function footprint(pid) {
  const text = execFileSync('/usr/bin/footprint', ['-p', String(pid)], { encoding: 'utf8' }), unit = { GB: 1024, MB: 1, KB: 1 / 1024 };
  const read = (label) => { const m = new RegExp(`${label}: ([\\d.]+) (GB|MB|KB)`).exec(text); return m ? Math.round(m[1] * unit[m[2]]) : NaN; };
  return { now: read('phys_footprint'), peak: read('phys_footprint_peak') };
}
for (const [name, url] of variants) for (const size of sizes) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true }), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url); await page.evaluate(ready);
  const began = Date.now();
  // 開好之後等遠處的段落都量完、再安靜四秒：最後停在多少才算數
  const opening = page.evaluate(async (text) => {
    files.push({ id: 'big', name: 'big.md', content: text }); switchFile('big');
    for (let quiet = 0; quiet < 4;) { await new Promise((r) => setTimeout(r, 1000)); quiet = window.__EKD_OFFSCREEN__?.pending ? 0 : quiet + 1; }
    return true;
  }, notes(size * 10_000)).catch(() => false);
  const finished = await Promise.race([opening, new Promise((r) => setTimeout(() => r(false), 110_000))]);
  const cdp = await browser.newBrowserCDPSession(), { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const used = processInfo.filter((p) => p.type === 'renderer').map((p) => footprint(p.id)).sort((a, b) => b.now - a.now)[0] ?? { now: NaN, peak: NaN };
  const over = !args.length && (!finished || !(used.peak <= LIMIT[size]));
  console.log(`${name}　${size} 萬字　${used.now} MB，最高 ${used.peak} MB${args.length ? '' : `（上限 ${LIMIT[size]}）`}　${((Date.now() - began) / 1000).toFixed(0)} 秒${finished ? '' : '　沒有開完'}${over ? '　超過上限' : ''}`);
  if (over) process.exitCode = 1;
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 4000))]);
}
process.exit();
