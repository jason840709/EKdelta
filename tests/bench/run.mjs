/* 全功能速度比較。
     node tests/bench/run.mjs                                   只量目前的成品
     node tests/bench/run.mjs 舊=路徑.html 新=dist/EKdelta.html   交替量兩個版本
     選項：--only note,thesis   --items 開啟,復原   --rounds 3   --json 檔案
   電腦上有別的工作時數字會浮動，所以每個版本交替量，取最快的一次。
   同一時間只允許一份在量（.lock），其他的會排隊。 */
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { journalBody, notes, thesisBody } from './corpus.mjs';
import { GROUPS } from './scenarios.mjs';
import { helpers, ready } from './page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const only = option('only', '')?.split(',').filter(Boolean), rounds = +option('rounds', 2), json = option('json', ''), items = option('items', '').split(',').filter(Boolean);
const variants = (args.length ? args : ['目前=dist/EKdelta.html']).map((a) => { const i = a.indexOf('='); return { name: a.slice(0, i), url: 'file://' + resolve(a.slice(i + 1)) }; });

const lock = process.env.EKDELTA_BENCH_LOCK || resolve(import.meta.dirname, '../../target/bench.lock');
mkdirSync(resolve(lock, '..'), { recursive: true });
for (;;) { try { mkdirSync(lock); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 600000) rmSync(lock, { recursive: true }); } catch {} await new Promise((r) => setTimeout(r, 700)); } }
const unlock = () => rmSync(lock, { recursive: true, force: true });
process.on('exit', unlock); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));

const data = { notes100: notes(100_000), notes300: notes(300_000), notes1000: notes(1_000_000), thesis: thesisBody(), journal: journalBody() };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const result = {};
const note = (group, item, variant, ms) => { ((result[group] ??= {})[item] ??= {})[variant] ??= []; result[group][item][variant].push(ms); };
const picked = Object.entries(GROUPS).filter(([key]) => !only.length || only.includes(key));
for (let round = 0; round < rounds; round++) for (const [, group] of picked) for (const variant of round % 2 ? [...variants].reverse() : variants) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await cdp.send('Performance.enable');
  let mark = 0;
  await page.exposeFunction('benchBusy', async (step) => { const m = (await cdp.send('Performance.getMetrics')).metrics.find((x) => x.name === 'TaskDuration').value * 1000; if (step === 'start') { mark = m; return 0; } return m - mark; });
  const began = Date.now();
  await page.goto(variant.url, { waitUntil: 'commit' }); await page.evaluate(ready);
  if (group.items[0][1] === 'startup') { note(group.title, group.items[0][0], variant.name, Date.now() - began); await context.close(); continue; }
  await page.evaluate(() => document.fonts.ready); await page.evaluate(helpers); await page.waitForTimeout(500);
  await page.evaluate(`(${group.prepare})(${JSON.stringify(data)})`);
  await page.evaluate((d) => { window.benchData = d; }, data);
  for (const [item, work] of items.length ? group.items.filter(([name]) => items.includes(name)) : group.items) {
    try { note(group.title, item, variant.name, await page.evaluate(`(${work})(benchData)`)); } catch (e) { console.log(`量不到：${group.title}／${item}（${variant.name}）${String(e.message).split('\n')[0].slice(0, 160)}`); }
    await page.waitForTimeout(120);
  }
  await context.close();
}
const best = (list) => (list?.length ? Math.min(...list) : NaN), show = (ms) => (ms < 10 ? ms.toFixed(1) : ms.toFixed(0));
const summary = {};
for (const [group, items] of Object.entries(result)) {
  console.log(`\n${group}`);
  for (const [item, by] of Object.entries(items)) {
    const values = variants.map((v) => best(by[v.name]));
    summary[`${group}／${item}`] = Object.fromEntries(variants.map((v, i) => [v.name, values[i]]));
    console.log('  ' + item + '　' + variants.map((v, i) => `${v.name} ${show(values[i])}`).join('  →  ') + ' 毫秒' + (values.length > 1 ? `　${(values[0] / values.at(-1)).toFixed(1)} 倍` : ''));
  }
}
if (json) writeFileSync(json, JSON.stringify(summary, null, 1));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
process.exit();
