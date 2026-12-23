/* 論文版面對照：兩個成品用同樣的稿件和同樣的操作分頁，逐字比對每一段的座標、推移、切開的位置、裁切、紙張、目錄頁碼、續頁表頭與列印文件。
   每隔幾步兩邊都清掉重排一次，所以「接著上次改」和「從頭重排」都對過。平常的內容若退回逐段重量也算失敗。
     node tests/parity/thesis.mjs [舊.html 新.html]               約一分鐘；不寫就是 baseline.html.gz 和 dist/EKdelta.html
       [--only 關鍵字] [--seed 1] [--seeds 5] [--steps 40]        只跑某些場景；換一批或加長隨機改動
       [--scale 2]                                               1 是模擬的兩倍螢幕（可以指定視窗大小，全部場景），2 是真的兩倍螢幕（一串隨機改動）
       [--full]                                                  全部版型、兩三百頁
   新版不論螢幕倍率都用同樣的精細度排版，1.3.2 不會，所以只在兩倍螢幕上和它比（intended.mjs）；其他倍率見 thesis-ratio.mjs。
   場景寫在 thesis-page.mjs。結束碼：0 相同，1 不同，3 超過時間。 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { notes, thesisBody } from '../bench/corpus.mjs';
import { loadThesisFonts, ready } from '../bench/page.mjs';
import { adopt, comparable } from './intended.mjs';
import { install } from './thesis-page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), take = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf('--' + name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const full = flag('full'), only = take('only', ''), firstSeed = +take('seed', 1), seeds = +take('seeds', full ? 40 : 6), steps = +take('steps', 40), scales = take('scale', '1,2').split(',').map(Number);

/* 新版多開一個小窗，看這次分頁有沒有退回逐段重量 */
mkdirSync('target', { recursive: true });
const before = args[0] ?? resolve('target/thesis-baseline.html'), after = args[1] ?? 'dist/EKdelta.html';
if (!args[0]) writeFileSync(before, adopt(gunzipSync(readFileSync(new URL('baseline.html.gz', import.meta.url))).toString()));
const peek = resolve('target/thesis-peek.html');
writeFileSync(peek, comparable(readFileSync(after, 'utf8')).replace(/(?:var|let|const) lastPagination = \{/, 'var lastPagination = window.__lastPagination = {'));

const svg = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8ac"/></svg>`);
const table = (rows, cols = 3, long = false) => ['| ' + Array.from({ length: cols }, (_, c) => '欄位 ' + c).join(' | ') + ' |', '|' + ' --- |'.repeat(cols), ...Array.from({ length: rows }, (_, r) => '| ' + Array.from({ length: cols }, (_, c) => (long && r % 7 === 3 && c === 1 ? '這一格特別長，會自動換成好幾行。'.repeat(6) : `r${r}c${c} 數值`)).join(' | ') + ' |')].join('\n');
const code = (n) => '```python\n' + Array.from({ length: n }, (_, i) => (i % 9 === 4 ? '' : `value_${i} = compute(${i})  # 第 ${i} 行` + (i % 23 === 7 ? ' 很長的註解'.repeat(20) : ''))).join('\n') + '\n```';
const long = (n, s = '量測**局部電子態密度**時，樣品 $dI/dV$ 表面必須先退火，*背景*以二次多項式扣除 `config.ini`。The tip was held at 4.2 K during the scan. ') => s.repeat(n);
/* 每一種會影響分頁的內容，前後夾不同長度的段落，讓它們落在頁面的各種位置 */
const special = (k = 0) => ['# 特殊內容 ' + k, long(3 + k), '## 長表格', table(70), long(2), table(9, 3, true), '## 大圖', `![高圖](${svg(500, 1800)})`, '**圖 1.1：** 很高的圖', long(4 + k), `![寬圖](${svg(1600, 500)})`, '**圖 1.2：** 寬圖的說明，' + '說明文字比較長。'.repeat(8), `![緊接](${svg(300, 200)})\n**圖 1.3：** 圖說緊接在圖的下一行`, '## 程式', code(190), long(1 + k), code(12), '## 引言與清單',
  '> ' + long(9), long(5), '- 第一項 ' + long(2) + '\n- 第二項\n  - 子項 ' + long(1) + '\n- 第三項', '1. 甲\n2. 乙\n3. 丙', long(40), '$$\nE=mc^2\n$$', long(2 + k), table(4, 11), '### 小節 ' + '標題很長'.repeat(14), long(1), '**表 2.1：** 表說', table(30, 4), '第一行  \n第二行（硬換行）\n第三行', '<div align="center">原始 HTML ' + '內容'.repeat(300) + '</div>', '<details><summary>摘要</summary>' + '收合內容'.repeat(200) + '</details>', '<!-- 只有註解 -->', long(6), '***', '短。', '## 連續標題', '### 之一', '### 之二', long(7)].join('\n\n');
const VARIANTS = { 電子版1: ['twthesis', 'compact'], 電子版2: ['twthesis', 'book'], 紙本版: ['twthesis', 'print'], 英文電子版: ['twthesis-en', false], 英文紙本版: ['twthesis-en', true], 論文模式: ['paper'] };
/* 放進內建模板裡的內文；模板有封面、摘要、目錄、圖目錄、附錄 */
const BODIES = { 模板: () => '', 特殊: () => special(1), 特殊四份: () => [0, 1, 2, 3].map(special).join('\n\n'), 兩百頁: () => thesisBody(), 三百頁: () => thesisBody(17), 起點: () => '起點' };
/* [稿件, 版型, 頁面縮放, 視窗寬, 其他設定] */
const LAYOUTS = full
  ? [...Object.keys(VARIANTS).flatMap((v) => [['模板', v], ['特殊四份', v]]), ['兩百頁', '電子版2'], ['兩百頁', '電子版1', 80, 1000], ['兩百頁', '紙本版', 130], ['三百頁', '電子版2'], ['三百頁', '論文模式', 130], ['筆記', '論文模式', 80], ['筆記', '電子版2', 100, 900], ['特殊四份', '電子版2', 100, 1440, { paperFillPages: false }], ['特殊四份', '紙本版', 100, 1440, { paperFillPages: false }], ['特殊四份', '電子版2', 80, 1440, { paperNum: false }], ['特殊四份', '電子版1', 130, 1440, { fzPaper: 3 }]]
  : [...Object.keys(VARIANTS).map((v, i) => ['特殊', v, [100, 80, 130][i % 3], [1440, 1000][i % 2], i % 2 ? { paperFillPages: false } : {}]), ['兩百頁', '電子版2']];

const limit = setTimeout(() => { console.log('✖ 超過時間，強制結束'); process.exit(3); }, (full ? 1800 : 170) * 1000);
const failures = [], errors = [[], []], reasons = new Map(); let compared = 0, planned = 0, browser, pages, scale;
const around = (x, y) => { x = String(x); y = String(y); let i = 0; while (i < x.length && x[i] === y[i]) i++; return `第 ${i} 字\n      「${x.slice(Math.max(0, i - 90), i + 60)}」\n      「${y.slice(Math.max(0, i - 90), i + 60)}」`; };
const compare = (name, x, y) => { compared++; const bad = Object.keys(x).filter((k) => x[k] !== y[k]); if (bad.length) failures.push(`${name}：${bad.join('、')} 不同\n    ${[...new Set([...bad.slice(0, 3), ...bad.filter((k) => k === '捲動')])].map((k) => k + '：' + around(x[k], y[k])).join('\n    ')}`); return !bad.length; };
/** 記下怎麼分頁的；expected 是這個場景本來就會退回逐段重量的原因。 */
const note = (name, reason, count, expected) => { if (!reason) { planned += count; return; } reasons.set(reason, (reasons.get(reason) || 0) + count); if (!expected?.test(reason)) failures.push(`${name}：平常的內容退回逐段重量（${reason}）`); };
const start = async (html, scale) => { // 倍率要用啟動參數，瀏覽器才會照放大後的座標排版；模擬的 deviceScaleFactor 不會
  const page = await (await browser.newContext(scale === 1 ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } : { viewport: null })).newPage();
  page.on('dialog', (d) => d.accept().catch(() => {})); page.on('pageerror', (e) => errors[html === peek ? 1 : 0].push(String(e.stack || e.message).split('\n').slice(0, 4).join(' ').slice(0, 400)));
  await page.goto('file://' + resolve(html)); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(loadThesisFonts); await page.evaluate(install);
  return page;
};
const both = (work, arg) => Promise.all(pages.map((p) => p.evaluate(work, arg)));
const act = async (work, arg) => { await both(work, arg); await both(() => Probe.rest()); };
let templates;
async function open(body, variant, zoom, width = 1440, extra) {
  if (scale === 1) await Promise.all(pages.map((p) => p.setViewportSize({ width, height: 900 })));
  const text = body === '筆記' ? notes(40_000) : body === '短稿' ? Array(40).fill('起始段落。').join('\n\n') : templates[/^英文/.test(variant) ? 'twthesisEn' : 'twthesis'].replace(/\n# (?:總結|Conclusion)/, (m) => '\n' + BODIES[body]() + '\n' + m);
  await both(([a, b, c, d]) => Probe.open(a, b, c, d), [text, VARIANTS[variant], zoom, extra]);
}
async function check(name, { scratch = false } = {}) {
  const [, info] = await both(() => Probe.paginate()); note(name, info.planned ? '' : info.reason, 1);
  const same = compare(name, ...await both(() => Probe.snapshot())); if (!same || !scratch) return same;
  await both(() => Probe.scratch()); return compare(name + '（從頭重排）', ...await both(() => Probe.snapshot()));
}
/** 跑一個同步場景；指紋不同就重來一次，停在那一步取出完整內容。 */
async function play(scene, args, [body, variant], expected) {
  const name = `${scene} ${args.join(' ')} ${variant}`; await open(body, variant);
  const [x, y] = await both(([s, a]) => Probe.play(s, a), [scene, args]); compared += y.prints.length; let odd = 0;
  for (const [reason, count] of Object.entries(y.slow)) { note(name, reason, count, expected); odd += count; } note(name, '', y.prints.length - odd);
  const bad = y.prints.findIndex((print, i) => print !== x.prints[i]); if (bad < 0) return;
  if (bad === 0) { compare(`${name} 第 0 個版面`, x.first, y.first); return; }
  await open(body, variant); const [p, q] = await both(([s, a, n]) => Probe.play(s, a, n), [scene, args, bad]);
  if (compare(`${name} 第 ${bad} 個版面（${q.log.join('、')}）`, p.now, q.now)) failures.push(`${name} 第 ${bad} 個版面的指紋不同，重跑後相同`);
}

const odd = /切開後高度差|沒有停在推算的位置|長到量不準|浮動/;
const SCENES = {
  async 版型() {
    for (const [body, variant, zoom, width, extra] of LAYOUTS) {
      const name = ['版型', body, variant, zoom ?? '', width ?? '', extra ? JSON.stringify(extra) : ''].join(' '); await open(body, variant, zoom, width, extra);
      if (!await check(name)) continue; await check(name + '（再排一次）');
      await both(() => { printLayout = true; }); await check(name + '（列印版面）'); await both(() => { printLayout = false; scroller.scrollTop = scroller.scrollHeight * 0.7; }); await check(name + '（捲到遠處）', { scratch: true });
    }
  },
  async 隨機() { const kinds = ['電子版2', '紙本版', '電子版1', '論文模式', '英文紙本版']; const brief = scale !== scales[0] && !full, from = brief ? firstSeed + 10 : firstSeed; for (let s = from; s < from + (brief ? 1 : seeds); s++) await play('隨機', [s, steps], [s % 4 ? '短稿' : '特殊', kinds[s % 5]], odd); },
  頁尾: () => play('頁尾', [], ['起點', '電子版1']),
  章節號: () => play('章節號', [], ['起點', '電子版1']),
  async 遠處() { for (const px of [60_000, 280_000]) await play('遠處', [px, firstSeed, 25], ['短稿', '論文模式'], odd); },
  浮動: () => play('浮動', [], ['起點', '電子版1'], odd),
  巢狀表格: () => play('巢狀表格', [], ['起點', '電子版1'], /巢狀表格/),
  設定: () => play('設定', [], ['特殊', '電子版2']),
  復原與換檔: () => play('復原與換檔', [], ['特殊', '電子版2']),
  async 圖片晚到() {
    const waiting = []; for (const p of pages) await p.route('https://late.test/**', (r) => { waiting.push(r); });
    const names = ['a', 'b', 'c', 'd']; await open('起點', '電子版2'); await act(([names, text]) => names.forEach((n, k) => { insertBlockAfter(Probe.find(/^起點$/), text.repeat(3 + 4 * k)); insertBlockAfter(Probe.find(/^起點$/), `![${n}](https://late.test/${n}.svg)`); }), [names, long(1)]);
    await check('圖片都還沒到'); const arrive = async (n, how) => { for (const r of waiting.filter((r) => r.request().url().includes('/' + n))) await how(r).catch(() => {}); await new Promise((r) => setTimeout(r, 120)); await both(() => Probe.rest()); };
    for (const [n, size] of [['c', [500, 400]], ['a', [300, 1900]], ['b', null], ['d', [900, 700]]]) { await arrive(n, (r) => (size ? r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}"/>` }) : r.abort())); await check(`圖片 ${n} ${size ? '載入' : '失敗'}`, { scratch: n === 'd' }); }
    await act(() => { const all = editor.querySelectorAll('img.md-img'); all[0].src = svgImage(200, 900); all[1].src = svgImage(700, 90); }); await act(() => Probe.images()); await check('圖片換來源', { scratch: true });
  },
  async 編輯框() {
    await open('特殊', '電子版2'); await check('編輯框 開始');
    for (const re of [/^量測/, /^> /, /^\| /]) { await act((re) => openPaperEdit(Probe.find(new RegExp(re)), 0), re.source); await check('編輯框 打開 ' + re); await act(() => { const box = document.querySelector('#pe-text'); box.setRangeText('打字'.repeat(70), 3, 3, 'end'); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '打字' })); }); await check('編輯框 打字 ' + re); await act(() => commitPaperEdit()); await check('編輯框 關閉 ' + re, { scratch: true }); }
  },
  async 列印() {
    await open('特殊', '紙本版', 130); await check('列印 開始'); compare('列印 向量文件', ...await both(() => Probe.print())); await check('列印 印完');
    await act(async () => { const batch = window.__CP178_BATCH_ENGINE__; await batch.open({}); let n = 0; try { await batch.prepare(1, 6, { isCancelled: () => ++n > 6 }); } catch { /* 取消 */ } await batch.close(); }); compare('列印 中途取消', ...await both(() => Probe.snapshot())); await check('列印 取消之後');
    await Promise.all(pages.map((p) => p.emulateMedia({ media: 'print' }))); await act(() => window.dispatchEvent(new Event('beforeprint'))); compare('列印 系統對話框開著', ...await both(() => Probe.snapshot()));
    await Promise.all(pages.map((p) => p.emulateMedia({ media: 'screen' }))); await act(() => window.dispatchEvent(new Event('afterprint'))); await check('列印 系統對話框關閉', { scratch: true });
  },
};

for (scale of scales) {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=' + scale] });
  pages = await Promise.all([start(before, scale), start(peek, scale)]); templates = await pages[0].evaluate(() => Object.fromEntries(files.filter((f) => f.builtinKind).map((f) => [f.builtinKind, f.content])));
  for (const [name, run] of Object.entries(SCENES)) {
    if (!name.includes(only) || (scale !== scales[0] && (full ? /版型|列印|編輯框/.test(name) : name !== '隨機'))) continue;
    const t = Date.now(), had = failures.length;
    try { await run(); } catch (e) { failures.push(`${name} 中斷：${String(e.message).slice(0, 300)}`); }
    console.log(`${failures.length > had ? '✖' : '✔'} ${name}${scales.length > 1 ? `（${scale} 倍）` : ''}　${((Date.now() - t) / 1000).toFixed(1)} 秒`);
  }
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
}
if (errors[1].length > errors[0].length) failures.push(`新版的頁面錯誤比較多（${errors[1].length} 比 ${errors[0].length}）：${[...new Set(errors[1])].slice(0, 3).join('；')}`);
else if (errors[0].length) console.log(`  兩邊都有的頁面錯誤（舊 ${errors[0].length}、新 ${errors[1].length}）：${[...new Set([...errors[0], ...errors[1]])].slice(0, 3).join('；')}`);
for (const f of failures.slice(0, 20)) console.log('✖ ' + f);
console.log(`論文版面對照：比對 ${compared} 個版面，不同 ${failures.length}；推算 ${planned} 次，退回逐段重量 ${[...reasons].map(([r, n]) => `${r.replace(/\d+|-/g, '…')} ${n} 次`).join('、') || '0 次'}`);
clearTimeout(limit);
process.exit(failures.length ? 1 : 0);
