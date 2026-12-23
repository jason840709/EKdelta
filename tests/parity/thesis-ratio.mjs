/* 同一份論文，在不同精細度的螢幕上要排出完全相同的頁（src/layout/pixel-ratio.ts）。
     node tests/parity/thesis-ratio.mjs [成品.html] [--ratios 1,1.1,1.25,1.5,1.8,3] [--chapters 60] [--md 稿件.md]
   以兩倍螢幕為準，比對每一段的位置、高度、切開的地方，以及列印文件的每一個數字。
   稿件是合成的：每章各自從新的一頁開始，等於幾十個互不影響的樣本，讓頁底落在各種剛好放得下、剛好放不下的位置。
   最後反過來檢查：故意關掉補償，一定要量得出差別，證明這份稿件真的抓得到問題。 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadThesisFonts, ready } from '../bench/page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), take = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const ratios = take('ratios', '1,1.1,1.25,1.5,1.8,3').split(',').map(Number), chapters = +take('chapters', 60), md = take('md', ''), html = resolve(args[0] ?? 'dist/EKdelta.html');

export function synthetic(count, seed = 1) {
  let state = seed; const next = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648), pick = (list) => list[Math.floor(next() * list.length)], whole = (a, b) => a + Math.floor(next() * (b - a + 1));
  const says = ['本節說明量測的方法與結果，並比較不同條件下的差異。', '樣品在低溫下維持穩定，因此可以重複量測同一個位置。', '平滑窗過寬會壓低峰值，過窄則保留較多雜訊。', '上述結果與理論預測大致相同，仍有少數點偏離。', '每一條曲線都先扣除背景，再依相同的步驟處理。', '電流與偏壓的關係在零點附近接近線性。', '參數的選擇會影響解析度，也會影響後續的擬合。'];
  const words = ['Fermi level', 'lock-in amplifier', 'spectral weight', 'Savitzky–Golay', 'signal-to-noise ratio', 'AVATAR Wave', 'topography'];
  const maths = ['$E_F$', '$\\alpha\\approx1.4$', '$\\frac{dI}{dV}$', '$\\sqrt{V^2+\\delta^2}$', '$\\sum_{n=1}^{m}h_n$', '$k_BT$', '$10^{-3}$', '$\\chi^2_{\\text{約化}}$'];
  const prose = (n) => Array.from({ length: n }, () => { const x = next(); return pick(says) + (x < 0.35 ? `其中 ${pick(maths)} 的大小由儀器決定。` : x < 0.6 ? `這稱為 ${pick(words)}，下文沿用。` : x < 0.7 ? '**結論不變**。' : x < 0.78 ? '單位為 cm<sup>−1</sup>。' : ''); }).join('');
  const out = [];
  for (let c = 1; c <= count; c++) {
    out.push(`# 測試章節 ${c}`);
    for (let k = whole(7, 13); k--;) {
      const x = next();
      if (x < 0.1) out.push(`## ${pick(['方法', '結果', '討論'])} ${pick(words)}`);
      else if (x < 0.2) out.push(`$$\n${pick(['I(V)=\\int_0^{eV}\\rho(E)\\,dE', 'h_n=\\frac{1}{2m+1}', 'E=mc^2'])}\n$$`);
      else if (x < 0.3) out.push(Array.from({ length: whole(2, 4) }, () => '- ' + prose(1)).join('\n'));
      else if (x < 0.36) out.push('| 代號 | 內容 | 依據 |\n|---|---|---|\n' + Array.from({ length: whole(2, 5) }, (_, i) => `| A${i} | ${pick(says)} | ${pick(maths)} ${pick(words)} |`).join('\n'));
      else if (x < 0.4) out.push(`![](data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${whole(300, 1500)}" height="${whole(200, 900)}"><rect width="100%" height="100%" fill="#8ac"/></svg>`)})`, `**圖 ${c}.1：** ${pick(says)}`);
      out.push(prose(whole(2, 6)));
    }
  }
  return out.join('\n\n') + '\n';
}

const text = md ? readFileSync(md, 'utf8') : synthetic(chapters);
/** 關掉補償的成品：只給反向檢查用。 */
mkdirSync('target', { recursive: true });
const plain = resolve('target/no-ratio.html'), source = readFileSync(html, 'utf8'), off = source.replace(/function ratioFill\(\) \{/, '$&\n    return 1;');
if (off === source) throw new Error('找不到 ratioFill()，反向檢查做不了：請和 src/layout/pixel-ratio.ts 一起改');
writeFileSync(plain, off);

/** 開一個真的用這個倍率排版的瀏覽器；倍率要用啟動參數，模擬的不影響排版。 */
async function measure(file, ratio) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=' + ratio], ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await (await browser.newContext({ viewport: null })).newPage(); page.setDefaultTimeout(60000);
    await page.goto('file://' + file); await page.evaluate(ready); await page.evaluate(loadThesisFonts);
    return await page.evaluate(async (text) => {
      const rest = (ms) => new Promise((r) => setTimeout(r, ms));
      files.push({ id: 'ratio', name: 'ratio.md', content: text }); switchFile('ratio'); setTwThesisChineseVariant('compact');
      await Promise.all([...editor.querySelectorAll('img')].map((im) => im.decode().catch(() => {}))); await rest(300); clearTimeout(paperTimer); paginatePaper();
      const top = editor.getBoundingClientRect().top, H = 297 * mmPx(), pages = document.querySelector('#paper-bg').children.length;
      const blocks = [...editor.children].map((el) => { // 離畫面太遠的座標不準，一段一段移近再量：和前一段的間距、自己的高度，單位是排版單位
        editor.style.top = ''; editor.style.top = -Math.round(el.getBoundingClientRect().top) + 'px'; const r = el.getBoundingClientRect(), gap = r.top - (el.previousElementSibling ?? editor).getBoundingClientRect()[el.previousElementSibling ? 'bottom' : 'top'];
        return `${Math.round(gap * 128)},${Math.round(r.height * 128)},${el.style.paddingTop},${[...el.querySelectorAll('[data-pstrut]')].map((s) => s.style.height).join('+')}`;
      }); editor.style.top = '';
      /* 屬性的先後，以及只裁在空白處的 clip-path，都不影響印出來的樣子 */
      const plain = (html) => html.replace(/clip-path: polygon\([^)]*\);?/g, '').replace(/<([a-z0-9]+)((?:\s+[^\s=>"]+="[^"]*")+)\s*>/g, (_, tag, all) => `<${tag} ${all.match(/[^\s=>"]+="[^"]*"/g).sort().join(' ')}>`);
      const add = Node.prototype.appendChild; let printed = null;
      const hook = (n) => { if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = () => { printed = n.contentDocument.body.innerHTML; }; };
      Node.prototype.appendChild = function (n) { const r = add.call(this, n); hook(n); return r; };
      const watch = setInterval(() => document.querySelectorAll('iframe').forEach(hook), 1);
      await exportPDFVector(); for (let k = 0; k < 200 && !printed; k++) await rest(20); clearInterval(watch); Node.prototype.appendChild = add;
      return { ratio: devicePixelRatio, pages, top, H, blocks, printed: (printed ?? '').split('<section class="vpdf-page"').slice(1).map(plain) };
    }, text);
  } finally { await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]); }
}
const where = (x = '', y = '') => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return x === y ? '' : `「${x.slice(Math.max(0, i - 160), i + 40)}」→「${y.slice(Math.max(0, i - 20), i + 40)}」`; };
const differ = (a, b) => ({ 段落: a.blocks.map((x, i) => (x === b.blocks[i] ? -1 : i)).filter((i) => i >= 0), 列印頁: a.printed.map((x, i) => (x === b.printed[i] ? -1 : i + 1)).filter((i) => i >= 0) });

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const limit = setTimeout(() => { console.log('✖ 超過時間'); process.exit(3); }, 170_000);
  const base = await measure(html, 2); let bad = 0;
  console.log(`基準（2 倍）：${base.pages} 頁，${base.blocks.length} 段，列印文件 ${base.printed.length} 頁`);
  if (base.printed.length !== base.pages) { bad++; console.log('✖ 列印文件的頁數和畫面不同'); }
  for (let i = 0; i < ratios.length; i += 2) await Promise.all(ratios.slice(i, i + 2).map(async (ratio) => {
    const now = await measure(html, ratio), { 段落, 列印頁 } = differ(base, now), same = !段落.length && !列印頁.length && now.pages === base.pages && now.printed.length === base.printed.length;
    if (!same) bad++;
    console.log(`${same ? '✔' : '✖'} ${ratio} 倍：${now.pages} 頁，不同的段落 ${段落.length}，不同的列印頁 ${列印頁.length}${same ? '' : `　${段落.slice(0, 3).map((k) => `第 ${k} 段 ${base.blocks[k]} → ${now.blocks[k]}`).join('；')}　頁 ${列印頁.slice(0, 5)}　${where(base.printed[列印頁[0] - 1], now.printed[列印頁[0] - 1])}`}`);
  }));
  const without = differ(base, await measure(plain, 1)), caught = without.段落.length > 0;
  if (!caught) bad++;
  console.log(`${caught ? '✔' : '✖'} 反向檢查：關掉補償，1 倍螢幕有 ${without.段落.length} 段不同${caught ? '' : '，這份稿件抓不到問題'}`);
  clearTimeout(limit); process.exit(bad ? 1 : 0);
}
