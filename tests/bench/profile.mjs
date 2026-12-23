/* 看某一項慢在哪裡：node tests/bench/profile.mjs note 離開原始碼模式 [成品.html] [--before 要先做的項目,…]
   列出最花時間的函式（自己／含呼叫），以及瀏覽器排版、樣式計算各佔多少。 */
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { journalBody, notes, thesisBody } from './corpus.mjs';
import { GROUPS } from './scenarios.mjs';
import { helpers, ready } from './page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), at = args.indexOf('--before'), before = at < 0 ? null : args.splice(at, 2)[1].split(',');
const [groupKey, wanted, html = 'dist/EKdelta.html'] = args, group = GROUPS[groupKey];
const index = group.items.findIndex(([name]) => name === wanted);
if (index < 0) { console.log('有這些項目：' + group.items.map(([n]) => n).join('、')); process.exit(1); }
const first = before ? group.items.filter(([n]) => before.includes(n)) : group.items.slice(0, index);

const lock = process.env.EKDELTA_BENCH_LOCK || resolve(import.meta.dirname, '../../target/bench.lock'); mkdirSync(resolve(lock, '..'), { recursive: true });
for (;;) { try { mkdirSync(lock); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 600000) rmSync(lock, { recursive: true }); } catch {} await new Promise((r) => setTimeout(r, 700)); } }
process.on('exit', () => rmSync(lock, { recursive: true, force: true })); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), cdp = await page.context().newCDPSession(page);
page.on('dialog', (d) => d.accept().catch(() => {}));
await cdp.send('Performance.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
let mark = 0;
await page.exposeFunction('benchBusy', async (step) => { const m = (await metrics()).TaskDuration * 1000; if (step === 'start') { mark = m; return 0; } return m - mark; });
await page.goto('file://' + resolve(html), { waitUntil: 'commit' }); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(helpers); await page.waitForTimeout(500);
const data = { notes100: notes(100_000), notes300: notes(300_000), notes1000: notes(1_000_000), thesis: thesisBody(), journal: journalBody() };
await page.evaluate(`(${group.prepare})(${JSON.stringify(data)})`); await page.evaluate((d) => { window.benchData = d; }, data);
for (const [, work] of first) await page.evaluate(`(${work})(benchData)`).catch(() => {});
await page.waitForTimeout(600);
const from = await metrics(); await cdp.send('Profiler.start');
const ms = await page.evaluate(`(${group.items[index][1]})(benchData)`);
const { profile } = await cdp.send('Profiler.stop'), to = await metrics();
const nodes = new Map(profile.nodes.map((n) => [n.id, { ...n, self: 0 }]));
profile.samples.forEach((id, i) => { nodes.get(id).self += (profile.timeDeltas[i] ?? 0) / 1000; });
const self = new Map(), total = new Map();
const label = (n) => `${n.callFrame.functionName || '(匿名)'}${n.callFrame.url ? ':' + (n.callFrame.lineNumber + 1) : ''}`;
const walk = (id, stack) => { const n = nodes.get(id), name = label(n); self.set(name, (self.get(name) ?? 0) + n.self); let sum = n.self; const fresh = !stack.has(name); if (fresh) stack.add(name); for (const c of n.children ?? []) sum += walk(c, stack); if (fresh) { stack.delete(name); total.set(name, (total.get(name) ?? 0) + sum); } return sum; };
walk(profile.nodes[0].id, new Set());
const top = (m, n) => [...m].filter(([k]) => !/^\((root|program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(7)}  ${k}`).join('\n');
console.log(`${group.title}／${wanted}：${ms.toFixed(1)} 毫秒`);
console.log(`瀏覽器排版 ${((to.LayoutDuration - from.LayoutDuration) * 1000).toFixed(0)} 毫秒（${to.LayoutCount - from.LayoutCount} 次），樣式計算 ${((to.RecalcStyleDuration - from.RecalcStyleDuration) * 1000).toFixed(0)} 毫秒（${to.RecalcStyleCount - from.RecalcStyleCount} 次），程式 ${((to.ScriptDuration - from.ScriptDuration) * 1000).toFixed(0)} 毫秒，全部 ${((to.TaskDuration - from.TaskDuration) * 1000).toFixed(0)} 毫秒`);
console.log('\n函式自己花的時間（強制排版會算在呼叫它的那一行）\n' + top(self, 16) + '\n\n含往下呼叫\n' + top(total, 34));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]); process.exit();
