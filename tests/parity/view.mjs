/* 長文件的畫面對照：遠處段落暫停排版時，做同樣的動作，捲動位置、游標、每一段的位置與畫面都要和 1.3.2 相同。
     node tests/parity/view.mjs 基準.html 新版.html [--only 關鍵字]
   用真的滑鼠、鍵盤與滾輪。每一站等到兩邊都停下來才比。 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { notes } from '../bench/corpus.mjs';
import { loadThesisFonts, ready } from '../bench/page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), at = args.indexOf('--only'), only = at < 0 ? '' : args.splice(at, 2)[1], [before, after] = args;
if (!before || !after) { console.error('需要兩個 HTML 路徑'); process.exit(2); }

const TEXT = notes(60_000), PARTS = TEXT.split('\n\n');
const every = (n, from, make) => PARTS.map((p, i) => (i % n === from ? make(i) + '\n\n' + p : p)).join('\n\n');
const LIST = Array.from({ length: 150 }, (_, i) => `${i + 1}. 第 ${i} 項說明文字，` + '內容'.repeat(i % 30)).join('\n');
const BIG_LIST = [...PARTS.slice(0, 200), LIST, '中間', ...PARTS.slice(200)].join('\n\n');
const LINKS = Array(40).fill('看[很長很長的連結文字][r]與[^n]註腳，以及更多的字讓它剛好接近一整行的寬度這樣改了之後就會換行').join('\n\n');

const goto = async (page, y) => { await page.evaluate((y) => { scroller.scrollTop = y; }, y); await rest(page); };
const wheel = async (page, times, dy) => { await page.mouse.move(650, 450); for (let i = 0; i < times; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(40); } await rest(page); };
const click = async (page, i, dx = 200) => { const [x, y] = await page.evaluate(([i, dx]) => { const r = editor.children[i].getBoundingClientRect(); return [r.left + dx, r.top + 12]; }, [i, dx]); await page.mouse.click(x, y); await page.waitForTimeout(120); };
const zoomed = (z) => new Function(`settings.viewZoom = ${z}; applyTheme();`);

/* [名稱, 內容, 步驟, 其他]。note(名稱) 記下這一站 */
const scenarios = [
  ...[200, 80].map((z) => [`頁面縮放 ${z}%`, TEXT, async (page, note) => { for (const y of [28_000, 1e9, 9000, 0]) { await goto(page, y); await note(`捲到 ${y}`); } }, { setup: zoomed(z) }]),
  ['字級、寬度、主題、寬版來回', TEXT, async (page, note) => {
    await goto(page, 16_000);
    for (const [name, work] of [['大一級', () => fontZoom(1)], ['大十級', () => { for (let i = 0; i < 10; i++) fontZoom(1); }], ['還原', () => fontZoom(0)], ['blackout', () => setTheme('blackout')], ['github', () => setTheme('github')], ['寬版', () => cmdWidePage()], ['取消寬版', () => cmdWidePage()], ['收側邊欄', () => cmdSidebar()]]) { await page.evaluate(work); await rest(page, 350); await note(name); }
    for (const width of [860, 1200]) { await page.setViewportSize({ width, height: 800 }); await rest(page); await note(`寬 ${width}`); }
  }],
  ['改完字級馬上點大綱', TEXT, async (page, note) => {
    await page.evaluate(() => switchTab('outline')); await rest(page);
    await page.evaluate(() => { fontZoom(1); fontZoom(1); [...document.querySelectorAll('.outline-item')].at(-4).click(); }); await rest(page, 1200); await note('跳到');
  }],
  ['刪到 400 段以下再改寬度', notes(22_000), async (page, note) => {
    await page.evaluate(() => { activate(2, 0); while (blocks.length > 390) removeBlockAt(8); }); await rest(page); await note('刪完');
    await page.setViewportSize({ width: 800, height: 800 }); await rest(page); for (const y of [3000, 14_000]) { await goto(page, y); await note(`捲到 ${y}`); }
  }],
  ['視窗忽然變高', TEXT, async (page, note) => { await page.setViewportSize({ width: 1700, height: 1500 }); await rest(page); await note('變高'); await wheel(page, 1, 900); await note('滾一次'); }, { viewport: { width: 1700, height: 400 } }],
  ['圖片慢慢載入', '', async (page, note) => {
    await page.route('http://img.test/**', async (route) => { const [, i, h] = /(\d+)-(\d+)/.exec(route.request().url()); await page.waitForTimeout(200 + (+i * 37) % 1500); await route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="${h}"><rect width="100%" height="100%" fill="#8ac"/></svg>` }).catch(() => {}); });
    await open(page, every(9, 4, (i) => `![圖 ${i}](http://img.test/${i}-${200 + (i % 5) * 120})`)); await page.waitForTimeout(400); await goto(page, 1e9); await page.waitForTimeout(1800);
    await rest(page); await note('底'); for (let i = 0; i < 4; i++) { await wheel(page, 4, -600); await note(`往上 ${i}`); }
  }],
  ['目錄與參照定義在別處改變', ['[toc]', ...PARTS.slice(0, 60), '[toc]', LINKS, ...PARTS.slice(60), '[r]: https://example.com', '[^n]: 註腳'].join('\n\n'), async (page, note) => {
    await goto(page, 1e9); await page.evaluate(async () => { cmdSrcMode(); await new Promise((r) => setTimeout(r, 100)); const text = srcview.value.replace('[r]: https://example.com', '## 新標題\n\n'.repeat(20)); srcview.focus(); srcview.setRangeText(text, 0, srcview.value.length, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 200)); cmdSrcMode(); });
    await rest(page, 600); await note('回來'); for (const y of [3000, 0, 9000]) { await goto(page, y); await note(`捲到 ${y}`); }
  }],
  ['在遠處的長清單裡打字', BIG_LIST, async (page, note) => {
    await page.evaluate(() => { const i = blocks.findIndex((b) => b.includes('第 2 項')); activate(i, blocks[i].length); }); await page.waitForTimeout(100); await page.keyboard.press('Enter'); await page.waitForTimeout(80); await page.keyboard.type('新的', { delay: 40 }); await rest(page); await note('打字');
    await page.evaluate(() => deactivate(true)); await rest(page); await goto(page, 30_000); await note('離開'); await page.evaluate(() => { document.querySelector('#fb-input').value = '第 120 項'; openFind(); }); await page.waitForTimeout(80); await page.keyboard.press('Enter'); await rest(page, 1200); await note('尋找');
  }],
  ...[['刪掉', (page) => page.keyboard.press('Backspace')], ['直接打字', (page) => page.keyboard.type('甲乙丙', { delay: 60 })], ['貼上', (page) => page.evaluate(() => { const data = new DataTransfer(); data.setData('text/plain', '第一\n\n第二'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })]].map(([name, work]) => [`選取跨過很多畫面後${name}`, TEXT, async (page, note) => {
    /* 起點與終點都用沒有格式的段落：其他情形 1.3.2 會刪錯地方，由 tests/browser/selection.test.mjs 檢查 */
    const plain = (from) => page.evaluate((from) => { const top = from ? 200 : 0, i = blocks.findIndex((b, i) => i > from && b.length > 20 && !/[*`$~=\[\]<|#>\\-]|^\d/.test(b) && !b.includes('\n') && editor.children[i].getBoundingClientRect().top > top); const r = editor.children[i].getBoundingClientRect(); return [i, r.left + 200, r.top + 12]; }, from);
    const [first, x0, y0] = await plain(0); await page.mouse.click(x0, y0); await page.waitForTimeout(120); await goto(page, 30_000); const [, x, y] = await plain(first + 200); await page.keyboard.down('Shift'); await page.mouse.click(x, y); await page.keyboard.up('Shift'); await rest(page); await note('選取');
    await work(page); await rest(page); await note(name); await page.keyboard.type('接著打', { delay: 60 }); await rest(page); await note('接著打'); await page.keyboard.press('Meta+z'); await rest(page); await note('復原');
  }]),
];

const install = () => {
  /* 跨過很多段的選取只比兩端：中間遠處的段落可能沒有內容在畫面上（src/editor/hollow.ts），複製時從原稿取 */
  const selected = () => { const s = getSelection(), at = (n) => [...editor.children].findIndex((e) => e.contains(n)); return s.rangeCount && !s.isCollapsed ? (Math.abs(at(s.anchorNode) - at(s.focusNode)) > 60 ? '很長，見游標' : s.toString()) : ''; };
  window.View = {
    boxes: () => { const v = scroller.getBoundingClientRect(); return [...editor.children].map((el, i) => { const r = el.getBoundingClientRect(); return r.height && r.bottom > v.top && r.top < v.bottom ? `${i}@${(r.top - v.top).toFixed(1)},${r.height.toFixed(1)}` : 0; }).filter(Boolean).join(' '); },
    caret: () => { const s = getSelection(); if (!s.rangeCount) return ''; const spot = (n, o) => { const b = [...editor.children].findIndex((e) => e.contains(n)); if (b < 0) return n.nodeName; const r = document.createRange(); r.setStart(editor.children[b], 0); r.setEnd(n, o); return b + ':' + r.toString().length; }; return spot(s.anchorNode, s.anchorOffset) + '→' + spot(s.focusNode, s.focusOffset); },
    snapshot: () => ({ 原文: serialize(), 編輯中: activeIndex, 游標: View.caret(), 選取: selected(), 捲動: `${scroller.scrollTop}/${scroller.scrollHeight}`, 位置: View.boxes() }),
  };
};
const open = (page, text) => page.evaluate((md) => { files.push({ id: 'view', name: 'view.md', content: md }); switchFile('view'); }, text);
/** 位置不再變，遠處的尺寸也都量準了 */
async function rest(page, first = 250) {
  await page.waitForTimeout(first);
  await page.evaluate(async () => { for (let last = '', same = 0, n = 0; same < 6; n++) { if (n > 200) throw new Error('一直停不下來，或遠處的段落量不完'); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 40))); const left = settings.srcmode ? 0 : window.__EKD_OFFSCREEN__?.pending || 0, now = [scroller.scrollTop, scroller.scrollHeight, editor.childElementCount, document.querySelectorAll('.offscreen').length].join(); same = now === last && !left ? same + 1 : 0; last = now; } });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
async function play(html, [, text, steps, { setup, viewport = { width: 1200, height: 800 } } = {}]) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 }), page = await context.newPage(), stops = []; let error = '';
  page.on('pageerror', (e) => { error ||= e.message; }); page.on('dialog', (d) => d.accept().catch(() => {}));
  try {
    await page.goto('file://' + resolve(html)); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(loadThesisFonts); await page.evaluate(install);
    await page.addStyleTag({ content: '*{caret-color:transparent!important;transition:none!important;animation:none!important}#toast,#titlebar,#sidebar,#statusbar{visibility:hidden!important}' });
    if (setup) await page.evaluate(setup);
    if (text) { await open(page, text); await rest(page); }
    await steps(page, async (name) => stops.push({ name, ...await page.evaluate(() => View.snapshot()), 畫面: (await page.screenshot()).toString('base64') }));
  } catch (e) { error ||= String(e.message).split('\n')[0]; }
  await context.close(); return { stops, error };
}
const around = (x, y) => { x = String(x); y = String(y); let i = 0; while (i < x.length && x[i] === y[i]) i++; return `舊「${x.slice(Math.max(0, i - 20), i + 60)}」 新「${y.slice(Math.max(0, i - 20), i + 60)}」`; };
/** 捲動位置只能是整數，內容位置是小數：上方高度分幾次改變時，取整的結果會整個畫面一起差 1 像素。其餘仍然都要相同。 */
function nudged(a, b) {
  if (!b || a.畫面 === b.畫面 || ['原文', '編輯中', '游標', '選取'].some((k) => a[k] !== b[k])) return false;
  const [x, y] = [a, b].map((s) => new Map(s.位置.split(' ').filter(Boolean).map((p) => { const [i, r] = p.split('@'); return [i, r.split(',').map(Number)]; }))), [p, q] = [a, b].map((s) => s.捲動.split('/').map(Number));
  const shifts = [...x].filter(([i]) => y.has(i)).map(([i, r]) => [y.get(i)[0] - r[0], y.get(i)[1] - r[1]]);
  return p[1] === q[1] && Math.abs(p[0] - q[0]) <= 1 && shifts.length >= Math.max(x.size, y.size) - 1 && shifts.every(([top, tall]) => Math.abs(top) <= 1.05 && Math.abs(tall) < 0.15 && Math.abs(top - shifts[0][0]) < 0.15);
}
function compare(a, b) {
  if (a.error !== b.error) return `錯誤 舊「${a.error}」 新「${b.error}」`;
  for (let i = 0; i < a.stops.length; i++) { if (nudged(a.stops[i], b.stops[i])) continue; const bad = Object.keys(a.stops[i]).filter((k) => a.stops[i][k] !== b.stops[i]?.[k]); if (bad.length) return `到「${a.stops[i].name}」時不同：` + bad.map((k) => (k === '畫面' ? k : k + ' ' + around(a.stops[i][k], b.stops[i]?.[k]))).join('；'); }
  return '';
}
let failed = 0, stations = 0, shaky = 0;
for (const scenario of scenarios.filter(([name]) => name.includes(only))) {
  let problem = '';
  for (let round = 0; round < 3; round++) { // 電腦忙的時候事件先後會不同：三次都不同才算數
    const [a, b] = await Promise.all([play(before, scenario), play(after, scenario)]);
    problem = compare(a, b); if (!problem) { stations += a.stops.length; if (round) shaky++; break; }
  }
  if (problem) { failed++; console.log(`✖ ${scenario[0]}：${problem}`); }
}
console.log(`長文件畫面對照：${stations} 站，不同 ${failed}${shaky ? `（另有 ${shaky} 項重跑後相同）` : ''}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
process.exit(failed ? 1 : 0);
