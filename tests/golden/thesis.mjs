/* 用真正交出去的論文當標準：同一份 Markdown，現在印出來要和當年交給學校的 PDF 一樣。
     node tests/golden/thesis.mjs [成品.html] [--ratio 1.8] [--keep]
   稿件是私人的，只放在電腦上的一個資料夾，不進版本庫，也不能放進成品。用 EKDELTA_THESIS 指定位置；
   沒有指定或找不到就跳過，不算失敗。資料夾裡要有：
     稿件.md、image/                 原稿與圖片
     交給學校的_定稿v3.pdf            標準
     對照.json                        { variant, sheets, differ: { 頁碼: 原因 }, missing: { 找不到原檔的圖: [寬, 高] }, drawn: [圖裡有字的頁] }
   differ 是已經知道、而且決定保留的差別（新版修正了舊版的錯誤）。多一頁、少一頁都算失敗。
   先關掉「整理太鬆的行」逐行比；再照使用者看到的樣子印一次，這時換行會不同，但每一頁的文字必須和前一次相同。
   比的是每一頁每一行的文字，以及目錄印出來的頁碼（就在那幾頁的文字裡）；圖片換成同樣大小的色塊，版面不變而快很多。 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ready } from '../bench/page.mjs';
import { withoutEvenLines } from '../parity/intended.mjs';

const root = resolve(import.meta.dirname, '../..'), folder = process.env.EKDELTA_THESIS || join(root, '沒有指定');
if (!existsSync(join(folder, '對照.json'))) { console.log('跳過：這台電腦沒有參考稿件'); process.exit(); }
const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), at = args.indexOf('--ratio'), ratio = at < 0 ? 1 : +args.splice(at, 2)[1], keep = args.includes('--keep');
const html = resolve(args.find((a) => !a.startsWith('--')) ?? join(root, 'dist/EKdelta.html')), plan = JSON.parse(readFileSync(join(folder, '對照.json'), 'utf8'));
const limit = setTimeout(() => { console.log('✖ 超過時間'); process.exit(3); }, 120_000);

/** 圖片的大小：直接讀檔頭。 */
function size(file) {
  const b = readFileSync(file);
  if (b[0] === 0x89) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0xff) for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  const tag = b.toString('utf8').match(/<svg[^>]*>/s)[0]; // 向量圖用 pt 寫的要換算
  return ['width', 'height'].map((k) => { const [, n, unit] = tag.match(new RegExp(`\\s${k}="([\\d.]+)(px|pt)?"`)); return n * (unit === 'pt' ? 4 / 3 : 1); });
}
const block = (src) => {
  const name = basename(decodeURIComponent(src.trim())), file = join(folder, 'image', name), [w, h] = existsSync(file) ? size(file) : plan.missing[name] ?? [];
  if (!w) throw new Error('找不到圖片，也沒有記它的大小：' + name);
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#8ac"/></svg>`);
};
const text = readFileSync(join(folder, '稿件.md'), 'utf8')
  .replace(/(!\[[^\]]*\]\()((?:[^()\s]|\([^()]*\)| (?!"))+)(\)|\s+")/g, (_, a, src, b) => a + block(src) + b)
  .replace(/(<img[^>]*?src=")([^"]+)(")/g, (_, a, src, b) => a + block(src) + b)
  .replace(/^(圖片:\s*)(\S.*)$/gm, (_, a, src) => a + block(src));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=' + ratio], ignoreDefaultArgs: ['--hide-scrollbars'] });
async function print(html) {
const page = await (await browser.newContext({ viewport: null })).newPage(); page.setDefaultTimeout(100_000);
page.on('dialog', (d) => d.accept().catch(() => {}));
await page.goto(pathToFileURL(html).href); await page.evaluate(ready);
const printed = await page.evaluate(async ([text, variant]) => { // 和使用者一樣：開檔、換版型、立刻列印
  files.push({ id: 'golden', name: '稿件.md', content: text }); switchFile('golden'); setTwThesisChineseVariant(variant);
  const add = Node.prototype.appendChild; let caught = null;
  const hook = (n) => { if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = () => { caught = '<!doctype html>' + n.contentDocument.documentElement.outerHTML; }; };
  Node.prototype.appendChild = function (n) { const r = add.call(this, n); hook(n); return r; };
  const watch = setInterval(() => document.querySelectorAll('iframe').forEach(hook), 1);
  await exportPDFVector(); for (let k = 0; k < 200 && !caught; k++) await new Promise((r) => setTimeout(r, 20)); clearInterval(watch); Node.prototype.appendChild = add;
  return caught ? { html: caught, sheets: document.querySelector('#paper-bg').children.length } : { error: window.__lastPdfError?.message };
}, [text, plan.variant]);
if (printed.error) { console.log('✖ 沒有印出來：' + printed.error); process.exit(1); }
const paper = await (await browser.newContext()).newPage(); await paper.setContent(printed.html);
await paper.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((im) => im.decode().catch(() => {}))); });
const pdf = await paper.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 100_000 });
await page.close(); await paper.close();
return { pdf, sheets: printed.sheets };
}
mkdirSync(join(root, 'target'), { recursive: true }); const plainHTML = join(root, 'target/golden-plain.html'); writeFileSync(plainHTML, withoutEvenLines(readFileSync(html, 'utf8')));
const { pdf, sheets } = await print(plainHTML), real = await print(html);
if (keep) writeFileSync(join(root, 'target/golden.pdf'), real.pdf);

/** 每一頁由上到下的各行文字，不含空白。同一行的字基線相差不到 3pt。 */
const reader = await (await browser.newContext()).newPage(); reader.setDefaultTimeout(100_000);
const serve = { 'pdf.mjs': ['text/javascript', readFileSync(join(root, 'src/vendor/pdfjs/pdf.min.mjs'))], 'worker.mjs': ['text/javascript', readFileSync(join(root, 'src/vendor/pdfjs/pdf.worker.min.mjs'))], 'now.pdf': ['application/pdf', pdf], 'real.pdf': ['application/pdf', real.pdf], 'then.pdf': ['application/pdf', readFileSync(join(folder, '交給學校的_定稿v3.pdf'))], '': ['text/html', '<!doctype html>'] };
await reader.route('https://golden.test/**', (r) => { const [contentType, body] = serve[new URL(r.request().url()).pathname.slice(1)]; return r.fulfill({ contentType, body }); });   // 全部在本機，沒有連到外面
await reader.goto('https://golden.test/');
const lines = (name) => reader.evaluate(async (name) => {
  const pdfjs = await import('https://golden.test/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = 'https://golden.test/worker.mjs';
  const doc = await pdfjs.getDocument({ url: 'https://golden.test/' + name, verbosity: 0 }).promise, pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent(), rows = [];
    for (const { str, transform: [, , , , x, y] } of items) { if (!str.trim()) continue; let row = rows.find((r) => Math.abs(r.y - y) < 3); if (!row) rows.push(row = { y, parts: [] }); row.parts.push([x, str]); }
    pages.push(rows.sort((a, b) => b.y - a.y).map((r) => r.parts.sort((a, b) => a[0] - b[0]).map((p) => p[1]).join('').normalize('NFKC').replace(/\s/g, '')));
  }
  return pages;
}, name);
const [now, then, seen] = await Promise.all([lines('now.pdf'), lines('then.pdf'), lines('real.pdf')]);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
/* 比的時候不分大小寫（舊版的小型大寫存成大寫字母，新版存成原來的字母），也不管同一行裡公式和文字取出來的先後。 */
const same = (a, b) => a !== undefined && b !== undefined && [...a.toLowerCase()].sort().join('') === [...b.toLowerCase()].sort().join('');
for (const p of plan.drawn) { const mine = [...now[p - 1]]; then[p - 1] = then[p - 1].filter((l) => same(l, mine[0]) && mine.shift()); }   // 圖裡面的字：這裡圖片換成色塊，只比圖以外的
const differ = []; for (let i = 0; i < Math.max(now.length, then.length); i++) { const a = then[i] ?? [], b = now[i] ?? []; if (a.length !== b.length || a.some((l, k) => !same(l, b[k]))) differ.push(i + 1); }
const known = Object.keys(plan.differ).map(Number), fresh = differ.filter((p) => !known.includes(p)), gone = known.filter((p) => !differ.includes(p));
let bad = 0; const fail = (what) => { bad++; console.log('✖ ' + what); };
if (now.length !== plan.sheets || sheets !== plan.sheets) fail(`頁數：印出 ${now.length}、畫面 ${sheets}，標準 ${plan.sheets}`);
for (const p of fresh.slice(0, 5)) { const a = then[p - 1] ?? [], b = now[p - 1] ?? [], k = a.findIndex((l, i) => !same(l, b[i])); fail(`第 ${p} 頁不同，第 ${k + 1} 行：標準「${a[k]?.slice(0, 40)}」，現在「${b[k]?.slice(0, 40)}」`); }
if (fresh.length > 5) fail(`另外還有 ${fresh.length - 5} 頁不同：${fresh.slice(5)}`);
if (gone.length) fail(`預期不同的第 ${gone} 頁變成相同了，請更新對照.json`);
/* 換行調整後，跨頁的那一段可能有幾個字從前一頁的末行移到下一頁的首行，所以不同的頁要連著前後頁一起看。 */
const whole = (list) => [...list.flat().join('').toLowerCase()].sort().join(''), moved = now.map((rows, i) => (whole([rows]) === whole([seen[i] ?? []]) ? 0 : i + 1)).filter(Boolean), changed = now.filter((rows, i) => rows.join('\n') !== seen[i]?.join('\n')).length;
const lost = moved.filter((p) => ![p - 2, p - 1].some((from) => from >= 0 && whole(now.slice(from, from + 2)) === whole(seen.slice(from, from + 2))));
if (seen.length !== now.length || lost.length) fail(`整理太鬆的行之後，內容換了頁：${seen.length} 頁，第 ${lost} 頁`);
console.log(`整理太鬆的行：${changed} 頁的換行有調整，${moved.length ? `第 ${moved.join('、')} 頁有跨頁的段落移動幾個字` : '每一頁的內容不變'}`);
console.log(`論文對照（螢幕 ${ratio} 倍）：${now.length} 頁，每一行都相同 ${now.length - differ.length} 頁；不同的 ${differ.length} 頁：${differ.map((p) => `${p} ${plan.differ[p] ?? '？'}`).join('、')}`);
clearTimeout(limit); process.exit(bad ? 1 : 0);
