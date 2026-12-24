/* 列印與匯出對照：兩個成品用同樣的稿件、版型與縮放，走真正的列印指令，在要跳出列印視窗的那一刻把列印文件整份攔下來逐字比對；
   一併比對提示訊息、診斷報告、列印結束與失敗後畫面有沒有還原，以及匯出的 HTML／LaTeX／Markdown／備份。
   其中兩份再交給 Chrome 真的印成 PDF，比對檔案內容。
     node tests/parity/print.mjs 舊.html 新.html [--only 關鍵字] [--exact]
   預設略過不影響列印的差別：內部編號（data-ll-*）、空的 style 屬性、屬性的先後、選取、尋找的底色和畫面外段落的樣式（列印文件裡都沒有這些東西）、樣式表各條的先後，以及診斷報告裡的版本號。--exact 連這些也要相同。 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { notes, thesisBody } from '../bench/corpus.mjs';
import { loadThesisFonts, ready } from '../bench/page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), at = args.indexOf('--only'), only = at < 0 ? '' : args.splice(at, 2)[1];
const exact = args.includes('--exact') && !!args.splice(args.indexOf('--exact'), 1);
const [before, after] = args;

const svg = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8ac"/></svg>`);
const table = (rows, cols = 3) => ['| ' + Array.from({ length: cols }, (_, c) => '欄位 ' + c).join(' | ') + ' |', '|' + ' --- |'.repeat(cols), ...Array.from({ length: rows }, (_, r) => '| ' + Array.from({ length: cols }, (_, c) => `第 ${r} 列 $x_${c}$`).join(' | ') + ' |')].join('\n');
const long = (n) => '量測**局部電子態密度**時，樣品 $dI/dV$ 表面必須先退火，*背景*以二次多項式扣除 `config.ini`。The tip was held at 4.2 K & cooled <slowly>. '.repeat(n);
/* 圖片（正常、跨頁、找不到）、跨好幾頁的表格、公式、程式碼、清單、跨頁長段落，都要落在頁面的不同位置 */
const special = (k = 0) => ['# 特殊內容 ' + k, long(3 + k), '## 長表格', table(70), '**表 1.1：** 很長的表', long(2), '## 大圖', `![高圖](${svg(500, 1800)})`, '**圖 1.1：** 很高的圖', long(4 + k), `![寬圖](${svg(1600, 500)})`, '**圖 1.2：** 寬圖',
  '![不存在的圖](missing/圖.png)', '### 公式 $E_{\\mathrm{F}}$', '$$\n\\int_0^\\infty e^{-x^2}\\,dx=\\frac{\\sqrt{\\pi}}{2}\n$$', '$$\n\\begin{aligned}a&=b+c\\\\ d&=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}\\end{aligned}\n$$', long(40),
  '```python\n' + Array.from({ length: 80 }, (_, i) => `value_${i} = compute(${i} < 3 && "x")`).join('\n') + '\n```', '> ' + long(9), '- 第一項 ' + long(2) + '\n- 第二項\n  - 子項 ' + long(1), '1. 甲\n2. 乙', table(6, 11), '<details><summary>摺疊</summary>內容</details>', long(2)].join('\n\n');
const DOCS = {
  中文模板: { kind: 'twthesis' }, 英文模板: { kind: 'twthesisEn' }, 兩百頁: { kind: 'twthesis', body: () => thesisBody() },
  特殊: { kind: 'twthesis', body: () => special(0) + '\n\n' + special(1) }, 英文特殊: { kind: 'twthesisEn', body: () => special(1) },
  筆記: { text: () => notes(20_000) + '\n\n' + special(2) }, 長筆記: { text: () => notes(50_000) }, 期刊: { kind: 'revtex' },
};
const VARIANTS = { 電子版1: ['twthesis', 'compact'], 電子版2: ['twthesis', 'book'], 紙本版: ['twthesis', 'print'], 英文電子版: ['twthesis-en', false], 英文紙本版: ['twthesis-en', true], 論文模式: ['paper'], 筆記模式: ['markdown'], 期刊模式: ['revtex'] };
/* [稿件, 版型, 頁面縮放, { 設定, 介面語言, 結果 }] */
const CASES = [
  ['中文模板', '電子版1', 100], ['特殊', '電子版2', 80, { pdf: true }], ['特殊', '紙本版', 125, { others: true }], ['特殊', '電子版1', 100, { settings: { paperNum: false, paperFillPages: false } }],
  ['英文模板', '英文電子版', 125, { lang: 'en' }], ['英文特殊', '英文紙本版', 80, { pdf: true }], ['特殊', '論文模式', 100], ['筆記', '筆記模式', 100], ['長筆記', '筆記模式', 100, { pdf: true }], ['兩百頁', '電子版2', 100],
  ['期刊', '期刊模式', 100], ['特殊', '電子版2', 100, { fail: '圖片沒有大小' }], ['中文模板', '紙本版', 100, { fail: '列印文件缺一段' }],
];

const install = () => {
  const said = []; new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) said.push(n.textContent); }).observe(document.querySelector('#toast'), { childList: true });
  const own = location.href.replace(/[#?].*$/, '');
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r))));
  /* 時刻、流水號與檔案路徑每次都不同，其餘逐字比 */
  const report = () => JSON.stringify(window.__lastPdfDiagnostic, (key, value) => (['id', 'at', 'createdAt', 'stack', 'diagnosticId', 'build', 'appVersion'].includes(key) ? undefined : typeof value === 'string' ? value.replaceAll(own, 'SELF') : value), 1);
  const settle = async () => { for (let last = '', same = 0; same < 3;) { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 10))); const now = editor.innerHTML.length + '|' + editor.childElementCount; same = now === last ? same + 1 : 0; last = now; } };
  /* 筆記畫面外的段落平時用估計的高度，什麼時候量準要看電腦忙不忙；對照時一律當場排好 */
  const exactHeights = document.createElement('style'); exactHeights.textContent = 'body #editor>.block{content-visibility:visible!important}'; document.head.append(exactHeights);
  window.Probe = {
    async open(doc, [mode, option], zoom, { settings: extra, lang }) {
      if (lang) setLang(lang);
      files.push({ id: 'p', name: '稿件 <1>.md', content: doc }); Object.assign(settings, extra || {});
      if (mode === 'twthesis') { settings.twthesisPrint = option === 'print'; if (option !== 'print') settings.twthesisDigitalStyle = option; }
      if (mode === 'twthesis-en') settings.twthesisEnPrint = option;
      settings.viewZoom = zoom; if (mode === 'revtex') setTheme('revtex'); else __CP170B_THEME_MODE__.setMode(mode); switchFile('p');
      await document.fonts.ready; await new Promise((r) => setTimeout(r, 350)); await Promise.all([...editor.querySelectorAll('img')].map((im) => im.decode().catch(() => {}))); await settle();
      /* 排版平時延後 220 毫秒，電腦忙的時候可能還沒輪到；先明確排到穩定，兩邊才是從同一個畫面開始列印 */
      if (document.body.classList.contains('papermode')) for (let k = 0; k < 2; k++) { clearTimeout(paperTimer); paginatePaper(); await settle(); }
      said.length = 0;
    },
    screen() {
      window.__EKD_OFFSCREEN__?.resumeAll?.();   // 遠處段落的內容先放回來再比
      const top = editor.getBoundingClientRect().top, bg = document.querySelector('#paper-bg'), layer = document.querySelector('#pgth-bg');
      return { 畫面座標: [...editor.children].map((el, i) => { const r = el.getBoundingClientRect(); return `${i}@${r.top - top},${r.height}`; }).join(' '), 畫面內容: editor.innerHTML, 編輯區: editor.getAttribute('style'), 紙張: bg.innerHTML + bg.getAttribute('style'), 續頁表頭: layer.innerHTML + layer.getAttribute('style'),
        狀態: JSON.stringify({ printLayout, busy: !!window.__cp177PdfExportBusy, frame: !!vectorPrintFrame, blocks: typeof window.__cp177PdfPageBlocks, iframes: document.querySelectorAll('iframe').length, transform: document.querySelector('#view-scale').style.transform, scroll: scroller.scrollHeight }) };
    },
    /** 走真正的指令，做到要跳出列印視窗為止；列印視窗換成攔截。 */
    async print(fail) {
      const add = Node.prototype.appendChild; let caught = null;
      const hook = (n) => { if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = function () { const d = n.contentDocument; caught = { 列印文件: d.documentElement.outerHTML, 文件型別: d.compatMode + (d.doctype ? d.doctype.name : ''), 圖片: [...d.images].map((im) => `${im.complete}${im.naturalWidth}x${im.naturalHeight}`).join(' '), 字型: [...d.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}${f.weight}${f.style}`).sort(), 外框: n.getAttribute('style'), 附加樣式: [...d.adoptedStyleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join('\n'), 焦點: String(document.activeElement === n) }; }; };
      /* 列印文件寫好、等字型的時候抽掉第 3 頁的一段：逐頁預檢必須擋下來 */
      const cut = (d) => { let block; const fonts = Object.getOwnPropertyDescriptor(Document.prototype, 'fonts').get; Object.defineProperty(d, 'fonts', { get() { if (!block) (block = d.querySelectorAll('.vpdf-page')[2]?.querySelector('#editor > .block'))?.remove(); return fonts.call(this); } }); };
      Node.prototype.appendChild = function (n) { const r = add.call(this, n); hook(n); if (n.nodeName === 'IFRAME' && fail === '列印文件缺一段') cut(n.contentDocument); return r; };
      if (fail === '圖片沒有大小') { const s = document.createElement('style'); s.textContent = '#editor img{width:0!important}'; document.head.append(s); }
      try {
        const watch = setInterval(() => document.querySelectorAll('iframe').forEach(hook), 1), ok = await exportPDFVector(); clearInterval(watch); await frames();
        const mode = { 回傳: String(ok), 提示: said.join('｜'), 診斷: report(), 錯誤: JSON.stringify({ ...window.__lastPdfError, at: 0, diagnosticId: 0 }), 目錄連結: JSON.stringify(window.__lastPdfNavLinks ?? null) + JSON.stringify(window.__lastPdfNavValidation ?? null), 對話視窗: (document.querySelector('#modal')?.innerText ?? '').replace(/pdfdiag-\S+/g, '') };
        const during = Probe.screen(); if (vectorPrintFrame) vectorPrintFrame.contentWindow.dispatchEvent(new Event('afterprint')); await settle();
        return { ...caught, ...mode, ...Object.fromEntries(Object.entries(during).map(([k, v]) => ['列印中的' + k, v])), ...Probe.screen() };
      } finally { Node.prototype.appendChild = add; }
    },
    /** 另外兩條共用同一套頁面複製的路：分批列印的第 2 到 12 頁，以及相容點陣輸出每一頁的內容與墨跡數字。 */
    async others() {
      const E = window.__CP178_BATCH_ENGINE__; await E.open({}); const batch = await E.prepare(2, 12, {}), html = vectorPrintFrame.contentDocument.documentElement.outerHTML; E.close(); await settle();
      printLayout = true; clearTimeout(paperTimer); paginatePaper(); const pages = [...document.querySelector('#paper-bg').children].map((_, n) => JSON.stringify(buildPdfPageBundle(n, []))).join('\n'); printLayout = false; paginatePaper(); await settle();
      return { 列印文件: html, 分批結果: JSON.stringify({ ...batch, htmlLength: 0 }), 點陣頁面: pages.replace(/\\"/g, '"'), ...Probe.screen() };
    },
    /** 每一種匯出的檔名、類型與內容。 */
    async exports() {
      const out = {}, make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click; let blob, name;
      URL.createObjectURL = (b) => { blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () { name = this.download; };
      const take = async (key, work) => { blob = name = null; await work(); out[key] = name + '\n' + blob?.type + '\n' + (blob ? await blob.text() : ''); };
      const { texBooktabs, texListings } = settings;
      try {
        await take('匯出 HTML', exportHTML); await take('匯出 LaTeX', exportTex); await take('匯出 Markdown', exportMD); await take('匯出備份', exportBackup); await take('匯出 HTML（內嵌圖片）', async () => { const work = exportHTMLEmbedded(); while (!blob) { await new Promise((r) => setTimeout(r, 2)); document.querySelector('#pim-skip')?.click(); } await work; });
        Object.assign(settings, { texBooktabs: !texBooktabs, texListings: !texListings }); await take('匯出 LaTeX（另一組選項）', exportTex);
      } finally { Object.assign(settings, { texBooktabs, texListings }); URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
      return out;
    },
  };
};

setTimeout(() => { console.log('✖ 超過四分鐘還沒做完'); process.exit(1); }, 240000).unref();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = []; let compared = 0, printed = 0;
const around = (x, y) => { x = String(x); y = String(y); let i = 0; while (i < x.length && x[i] === y[i]) i++; return `第 ${i} 字  舊「${x.slice(Math.max(0, i - 90), i + 60)}」  新「${y.slice(Math.max(0, i - 90), i + 60)}」`; };
const rules = (html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').split('\n')).map((l) => l.trim()).filter((l) => l && !/^@font-face|::highlight\(|::selection|#editor \.mjx\{text-align:left\}|\[data-isolated\]|\.offscreen|\[data-measuring\]|text-autospace:/.test(l)).sort().join('\n');
const bare = (html) => html.replace(/ data-ll-[a-z-]+="[^"]*"| style=""/g, '').replace(/<([a-z0-9]+)((?:\s+[^\s=>"]+="[^"]*")+)\s*>/g, (_, tag, all) => `<${tag} ${all.match(/[^\s=>"]+="[^"]*"/g).sort().join(' ')}>`);
const plain = (all) => { if (exact) return all; const out = {}; for (const [k, v] of Object.entries(all)) { if (typeof v !== 'string') out[k] = v; else if (k === '列印文件') { out[k] = bare(v.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')); out.列印樣式 = rules(v); } else out[k] = k === '診斷' ? v.replace(/"htmlLength": \d+|"(?:build|appVersion)": "[^"]*"/g, '') : bare(v); } return out; };
const compare = (name, x, y) => { x = plain(x); y = plain(y); compared++; if (x.字型 && y.字型) { const lack = x.字型.filter((f) => !y.字型.includes(f)); x.字型 = ''; y.字型 = lack.join(' '); } // 用到的每一個都要載入；多載入的不影響印出來的樣子
  const bad = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]); if (bad.length) failures.push(`${name}：${bad.join('、')} 不同\n    ${bad.slice(0, 3).map((k) => k + '：' + around(x[k], y[k])).join('\n    ')}`); };
const start = async (html) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
  page.on('dialog', (d) => d.accept().catch(() => {})); page.on('pageerror', (e) => failures.push('頁面錯誤：' + e.message.slice(0, 200)));
  await page.goto('file://' + resolve(html)); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(loadThesisFonts); await page.evaluate(install);
  return page;
};
/** 把攔下來的列印文件（連同程式另外掛上、不在內容裡的樣式）交給 Chrome 真的印一次，去掉建立時間後比對整個檔案。 */
const pdf = async (html, extra) => { const page = await (await browser.newContext()).newPage(); await page.setContent(html); await page.evaluate((css) => { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [s]; }, extra); await page.evaluate(() => document.fonts.ready); const file = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1'); await page.context().close(); return { 頁數: (file.match(/\/Type \/Page\b/g) ?? []).length, PDF: file.replace(/\/(Creation|Mod)Date \([^)]*\)/g, '') }; };

const title = ([doc, variant, zoom, more = {}]) => [doc, variant, zoom, more.fail ?? '', more.lang ?? '', more.settings ? JSON.stringify(more.settings) : ''].filter(Boolean).join(' ');
const wanted = CASES.filter((c) => title(c).includes(only)), open = () => Promise.all([start(before), start(after)]);
let upcoming = open();   // 做這一項時先把下一項的兩個頁面開好
for (const [at, item] of wanted.entries()) {
  const [doc, variant, zoom, more = {}] = item, name = title(item), began = Date.now(), pages = await upcoming, spec = DOCS[doc]; if (at + 1 < wanted.length) upcoming = open();
  const text = await pages[0].evaluate((s) => { if (s.text) return s.text; const t = files.find((f) => f.builtinKind === s.kind).content; return s.body ? t.replace(/\n# (?:總結|Conclusion)/, (m) => '\n' + s.body + '\n' + m) : t; }, { kind: spec.kind, text: spec.text?.(), body: spec.body?.() });
  const both = (work, arg) => Promise.all(pages.map((p) => p.evaluate(work, arg)));
  await both(([a, b, c, d]) => Probe.open(a, b, c, d), [text, VARIANTS[variant], zoom, more]);
  if (!more.fail) { const [x, y] = await both(() => Probe.exports()); compare(name + ' 匯出', x, y); }
  const [x, y] = await both((fail) => Probe.print(fail), more.fail), extra = [x, y].map((r) => { const css = r.附加樣式 ?? ''; delete r.附加樣式; return css; }); compare(name, x, y);
  if (!!x.列印文件 === !!more.fail) failures.push(`${name}：基準${more.fail ? '應該失敗卻印出來了' : '沒有印出來'}`);
  if (more.others) compare(name + ' 分批與點陣', ...(await both(() => Probe.others())));
  if (more.pdf && x.列印文件 && y.列印文件) { const files = await Promise.all([pdf(x.列印文件, extra[0]), pdf(y.列印文件, extra[1])]); if (process.env.VERBOSE) console.log('附加樣式', extra); compare(name + ' PDF', ...files); printed += files[0].頁數; }
  if (process.env.VERBOSE) console.log(name, `${Date.now() - began} 毫秒`, x.提示, Object.entries(x).map(([k, v]) => k + String(v).length).join(' '));
  await Promise.race([Promise.all(pages.map((p) => p.context().close())), new Promise((r) => setTimeout(r, 4000))]);
}
for (const f of failures) console.log('✖ ' + f);
console.log(`列印與匯出對照：比對 ${compared} 組，其中印成 PDF ${printed} 頁，不同 ${failures.length}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
process.exit(failures.length ? 1 : 0);
