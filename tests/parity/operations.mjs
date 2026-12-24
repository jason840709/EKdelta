/* 操作對照：同一串隨機操作在兩個成品各做一遍，每一步都比對原文、畫面結構、游標、版面位置，隔幾步再逐像素比畫面。
     node tests/parity/operations.mjs 基準.html 新版.html [--seeds 8] [--steps 40] [--seed 只跑某一個]
   EKDELTA_PLAYWRIGHT 可指定 playwright 位置。失敗時會印出種子與步驟，照同樣的種子就能重現。 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { notes, thesisBody } from '../bench/corpus.mjs';
import { loadThesisFonts, ready } from '../bench/page.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const args = process.argv.slice(2), option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : +args.splice(i, 2)[1]; };
const seeds = option('seeds', 8), steps = option('steps', 40), oneSeed = option('seed', 0);
const [before, after] = args;
if (!before || !after) { console.error('需要兩個 HTML 路徑'); process.exit(2); }

/* 文件種類：短的混合稿、長的混合稿（會啟用遠處段落暫停排版）、論文、巢狀清單與特殊語法 */
const tricky = ['# 標題一', '', '1. 甲', '2. 乙', '   - 乙之一', '   - 乙之二', '', '     續行', '3. 丙', '', '> 引言一', '> 引言二', '>', '> - 引言裡的清單', '', '- [ ] 待辦', '- [x] 完成', '', '參照[連結][ref]與註腳[^1]。', '', '[ref]: https://example.com "說明"', '[^1]: 註腳內容 **粗**', '', '| a | b |', '| --- | :-: |', '| 1 | `x|y` |', '', '```js', 'let a = 1;', '```', '', '行內 $a_1$、**粗體**、*斜體*、~~刪除~~、==標記==。', '', '$$', 'x^2', '$$', '', '第一行  ', '第二行（硬換行）', '', '<div align="center">HTML</div>', '', '結尾'].join('\n');
const documents = [
  { name: '混合短稿', text: () => notes(4000) }, { name: '巢狀與特殊語法', text: () => tricky }, { name: '長稿', text: () => notes(60_000) },
  { name: '臺灣論文', text: () => thesisBody(1).slice(0, 9000), mode: 'twthesis' }, { name: '特殊語法重複', text: () => Array(6).fill(tricky).join('\n\n') },
];

/* 頁面裡的工具：決定下一步、取快照 */
const install = () => {
  let state = 1;
  const into = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (o) { return into.call(this, o && typeof o === 'object' ? { ...o, behavior: 'auto' } : o); };
  const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
  const sorted = (html) => html.replace(/<([a-z][a-z0-9-]*)((?: [\w:-]+(?:="[^"]*")?){2,})>/g, (_, tag, attrs) => `<${tag} ${attrs.match(/[\w:-]+(?:="[^"]*")?/g).sort().join(' ')}>`); // 屬性的先後沒有意義
  const thesis = () => document.body.classList.contains('twthesis-thesis');   // 標題後第一段的標記只有論文用得到，一般模式的長文件不標
  const clean = (html) => sorted((thesis() ? html : html.replace(/ twthesis-heading-first/g, '')).replace(/--offscreen-(?:height|before|after): ?-?[\d.e-]+px;? ?/g, '').replace(/ ?\boffscreen\b/g, '').replace(/caret-color: transparent !important; ?/g, '').replace(/ (?:style|class)=""/g, '').replace(/data-ll-[a-z-]+="[^"]*"/g, '').replace(/cp162n\d+/g, 'N').replace(/data-cp191-paragraph="[^"]*"/g, '').replace(/\s+/g, ' '));
  /* 遠處段落的內容可能先拿掉了（src/editor/hollow.ts），比的是放回來的樣子 */
  const spare = document.createElement('template');
  const whole = () => { const html = window.__EKD_OFFSCREEN__?.htmlOf; return html ? [...editor.children].map((el) => { if (el.firstChild) return el.outerHTML; spare.innerHTML = html(el); return el.cloneNode(false).outerHTML.replace(/<\/div>$/, '') + spare.innerHTML + '</div>'; }).join('') : editor.innerHTML; };
  const caret = () => { const s = getSelection(); if (!s.rangeCount || !editor.contains(s.anchorNode)) return document.activeElement?.id || ''; const block = [...editor.children].findIndex((b) => b.contains(s.anchorNode)); if (block < 0) return 'editor'; const r = document.createRange(); r.selectNodeContents(editor.children[block]); r.setEnd(s.anchorNode, s.anchorOffset); return block + ':' + r.toString().length + (s.isCollapsed ? '' : '~' + s.toString().length); };
  const boxes = () => { const view = scroller.getBoundingClientRect(); return [...editor.children].map((el, i) => { const r = el.getBoundingClientRect(); return r.height && r.bottom > view.top && r.top < view.bottom ? `${i}@${Math.round(r.top)},${Math.round(r.height)}` : ''; }).filter(Boolean).join(' '); };
  window.Probe = {
    leave() { if (tableEdit) exitTableEdit(); commitMathEdit(); deactivate(true); if (!document.body.classList.contains('papermode')) getSelection().removeAllRanges(); },
    seed(n) { state = n; },
    snapshot: () => ({ 原文: serialize(), 區塊: blocks.join('\u0001'), 編輯中: activeIndex + '|' + !!tableEdit + '|' + !!mathEditEl + '|' + (typeof peIndex === 'number' ? peIndex : ''), 游標: caret(), 畫面: clean(whole()), 復原深度: undoStack.length - (undoStack.at(-1)?.md === serialize()) + '/' + redoStack.length, 頁: document.querySelectorAll('#paper-bg .sheet').length, 版面: boxes(), 模式: [...document.body.classList].filter((c) => !/dirty/.test(c)).sort().join(' '), 尋找: document.querySelector('#fb-count')?.textContent, 狀態: document.querySelector('#block-info')?.textContent }),
    async settle() { // 清單投影、分頁都是延後做的；連續幾次相同才算停
      const paper = document.body.classList.contains('papermode'); await new Promise((r) => setTimeout(r, paper ? 260 : 20));
      for (let last = '', same = 0, n = 0; same < 4 && n < 60; n++) { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 12))); const now = editor.innerHTML.length + '|' + caret() + '|' + !!mathEditEl + '|' + activeIndex + '|' + editor.childElementCount + '|' + Math.round(scroller.scrollTop) + '|' + editor.querySelectorAll('.cp162-container-root').length; same = now === last ? same + 1 : 0; last = now; }
    },
    next(paper) { // 只依目前內容與亂數決定，兩邊內容相同就會選到同一步
      const visible = blocks.map((b, i) => i).filter((i) => { const el = editor.children[i]; return el && el.offsetParent !== null; });
      const pick = visible[random(visible.length)] ?? 0, raw = blocks[pick] ?? '', off = random(raw.length + 1);
      const table = blocks.findIndex((b, i) => i >= random(blocks.length) && /^\|.*\|\n\|/.test(b));
      if (paper) return [['開編輯框', pick, off], ['開編輯框', pick, off], ['框內打字', '新增文字'], ['框內打字', '加長'.repeat(20)], ['關編輯框'], ['復原'], ['重做'], ['重新分頁'], ['捲動', pick]][random(9)];
      const step = [['點選', pick, off], ['點選', pick, off], ['點選', pick, off], ['打字', ['字', 'a', '**粗**', ' ', '- ', '# '][random(6)]], ['打字', '連續輸入幾個字'], ['按鍵', 'Enter'], ['按鍵', 'Enter'], ['按鍵', 'Backspace'], ['按鍵', 'Backspace'], ['按鍵', 'Delete'], ['按鍵', ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][random(4)]], ['按鍵', 'Shift+Enter'], ['按鍵', random(2) ? 'Tab' : 'Shift+Tab'],
        ['復原'], ['復原'], ['重做'], ['收起'], ['表格', table, random(2)], ['離開表格'], ['貼上', ['純文字貼上', '兩段\n\n文字', '- 一\n- 二\n  - 三', '| x | y |\n| --- | --- |\n| 1 | 2 |'][random(4)]], ['取代', ['的', 'a', '量測'][random(3)], '改'], ['尋找下一個', ['一', '的', '樣品'][random(3)]], ['原始碼來回'], ['原始碼修改', random(1000) / 1000], ['捲動', pick], ['主題', ['github', 'night', 'moss'][random(3)]], ['粗體', pick, Math.min(off, 3), Math.min(raw.length, off + 4)], ['存檔'], ['換檔再回來'], ['全選刪除一段', pick]][random(30)];
      /* 沒有任何段落在編輯時就打字，字會落在哪裡看的是瀏覽器事件的先後，1.3.2 自己重跑也不一樣，沒有標準可以比 */
      if (step[0] === '打字' && activeIndex < 0 && !tableEdit && !mathEditEl) return ['點選', pick, off];
      /* 選著字按 Enter，1.3.2 只換行、選到的字還在；由 tests/browser/edits/ 檢查 */
      return /Enter/.test(step[1]) && !getSelection().isCollapsed ? ['點選', pick, off] : step;
    },
    run: {
      點選(i, off) { if (tableEdit) exitTableEdit(); commitMathEdit(); activate(i, off); }, 收起() { commitMathEdit(); deactivate(true); }, 
      /* 復原之後游標回到改動的地方是刻意的改變（intended.mjs 第 16 條），比的是內容，所以先收起編輯 */
      復原() { cmdUndo(); Probe.leave(); }, 重做() { cmdRedo(); Probe.leave(); },
      表格(i, r) { if (i >= 0) { deactivate(true); enterTableEdit(i, { r, c: 0 }); } }, 離開表格() { exitTableEdit(); },
      貼上(text) { const t = new DataTransfer(); t.setData('text/plain', text); (document.activeElement && editor.contains(document.activeElement) ? document.activeElement : editor).dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); },
      取代(q, by) { document.querySelector('#fb-input').value = q; document.querySelector('#fb-rep').value = by; openFind(true); replaceAll(); closeFind(); },
      尋找下一個(q) { document.querySelector('#fb-input').value = q; openFind(); gotoHit(1); closeFind(); },
      async 原始碼來回() { cmdSrcMode(); await new Promise((r) => setTimeout(r, 60)); cmdSrcMode(); },
      async 原始碼修改(part) { cmdSrcMode(); const at = Math.floor(srcview.value.length * part); srcview.setRangeText('（原始碼插入）', at, at, 'end'); srcview.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '（原始碼插入）' })); await new Promise((r) => setTimeout(r, 60)); cmdSrcMode(); },
      /* 捲到某一段，而不是某個比例：遠處段落的高度可以是估計值，看得到的部分必須一樣 */
      async 捲動(i) { for (let n = 0; n < 4; n++) { const el = editor.children[i]; if (!el) return; scroller.scrollTop += Math.round(el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 60); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } }, 主題(name) { setTheme(name); },
      async 粗體(i, a, b) { commitMathEdit(); if (tableEdit) exitTableEdit(); activate(i, a); await Probe.settle(); if (activeIndex < 0) return; try { setCaretRange(editor.children[activeIndex], a, b); } catch {} await Probe.settle(); try { cmdBold(); } catch {} },
      async 存檔() { await saveNow(true); }, async 換檔再回來() { const id = activeId; switchFile(files[0].id); await new Promise((r) => setTimeout(r, 40)); switchFile(id); },
      /* 先捲到看得到：刪掉畫面上方的段落時，新版讓看著的內容留在原位，1.3.2 會跟著往上移 */
      async 全選刪除一段(i) { commitMathEdit(); if (tableEdit) exitTableEdit(); await Probe.run.捲動(i); activate(i, 0); await Probe.settle(); if (activeIndex < 0) return; try { setCaretRange(editor.children[activeIndex], 0, blocks[activeIndex].length); } catch {} await Probe.settle(); document.execCommand('delete'); },
      開編輯框(i, off) { openPaperEdit(i, off); }, 關編輯框() { commitPaperEdit(); }, 重新分頁() { clearTimeout(paperTimer); paginatePaper(); },
      框內打字(text) { const box = document.querySelector('#pe-text'); if (typeof peIndex === 'number' && peIndex >= 0 && box) { box.setRangeText(text, Math.min(2, box.value.length), Math.min(2, box.value.length), 'end'); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); } },
    },
  };
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
async function start(html, doc, seed) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 }), page = await context.newPage();
  page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.goto('file://' + resolve(html)); await page.evaluate(ready); await page.evaluate(() => document.fonts.ready); await page.evaluate(loadThesisFonts); await page.evaluate(install);
  await page.addStyleTag({ content: '*{caret-color:transparent!important;transition:none!important;animation:none!important;scroll-behavior:auto!important}#toast,#save-state{visibility:hidden!important}#app-ver{display:none!important}.tb-paragraph-label{visibility:hidden!important}' });   // 換檔後的段落類型，1.3.2 會停在換檔前的
  await page.evaluate(async ([doc, seed]) => { files.push({ id: 'op', name: 'op.md', content: doc.text }); if (doc.mode) __CP170B_THEME_MODE__.setMode(doc.mode); switchFile('op'); Probe.seed(seed * 7919 + 13); await new Promise((r) => setTimeout(r, 400)); await Probe.settle(); }, [{ text: doc.text(), mode: doc.mode }, seed]);
  return page;
}
async function act(page, [kind, ...rest]) {
  if (kind === '打字') await page.keyboard.type(rest[0], { delay: 45 }); // 接近真人的速度；瞬間連打時，字落在哪一段看的是事件先後，同一版重跑也會不同
  else if (kind === '按鍵') await page.keyboard.press(rest[0]);
  else await page.evaluate(([k, a]) => Probe.run[k](...a), [kind, rest]);
  await page.evaluate(() => Probe.settle());
}
const ignored = (process.env.EKDELTA_IGNORE || '').split(',');
const differs = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k] && !ignored.includes(k) && !(k === '版面' && nudged(a[k], b[k])));
/* 捲動位置只能是整數，內容位置是小數：整個畫面一起差 1 像素以內是取整的結果，每一段之間的距離仍然必須相同。 */
const nudged = (x, y) => {
  const read = (s) => new Map(s.split(' ').map((p) => p.split('@')).map(([i, r]) => [i, r.split(',').map(Number)])), a = read(x), b = read(y), shifts = [];
  for (const [i, [top, height]] of a) if (b.has(i)) { if (Math.abs(b.get(i)[1] - height) > 1) return false; shifts.push(b.get(i)[0] - top); }
  return shifts.length >= Math.max(a.size, b.size) - 1 && shifts.every((d) => Math.abs(d) <= 1);
};
const around = (x, y) => { x = String(x); y = String(y); let i = 0; while (i < x.length && x[i] === y[i]) i++; return `第 ${i} 字  舊「${x.slice(Math.max(0, i - 40), i + 80)}」  新「${y.slice(Math.max(0, i - 40), i + 80)}」`; };
let compared = 0, pictures = 0, nudges = 0; const failures = [], errors = [];
/* 瀏覽器事件的先後偶爾會不同：失敗就用同一個種子從頭重跑，三次都不同才算數；只要有一次相同就列為「不穩定」。 */
let shaky = 0;
async function trial(seed) {
  let problem = '';
  for (let n = 0; n < 3; n++) { problem = await once(seed); if (!problem) { if (n) shaky++; return; } }
  failures.push(problem);
}
async function once(seed) {
  const doc = documents[seed % documents.length], history = []; let a, b;
  try {
    [a, b] = await Promise.all([start(before, doc, seed), start(after, doc, seed)]);
    for (let step = 0; step <= steps; step++) {
      let [x, y] = await Promise.all([a, b].map((p) => p.evaluate(() => Probe.snapshot())));
      for (let again = 0; again < 4 && differs(x, y).length; again++) { await a.waitForTimeout(250); [x, y] = await Promise.all([a, b].map((p) => p.evaluate(() => Probe.snapshot()))); }
      compared++;
      const bad = differs(x, y);
      if (bad.length) { return `種子 ${seed}（${doc.name}）第 ${step} 步後 ${bad.join('、')} 不同\n    經過：${history.slice(-6).map((h) => JSON.stringify(h)).join(' ')}\n    ${bad.slice(0, 2).map((k) => k + '：' + around(x[k], y[k])).join('\n    ')}`; }
      if (x.版面 !== y.版面) { nudges++; await Promise.all([a, b].map((p) => p.evaluate(() => { scroller.scrollTop = Math.round(scroller.scrollTop / 40) * 40; }))); await Promise.all([a, b].map((p) => p.evaluate(() => Probe.settle()))); }
      else if (step % 8 === 7) { // 逐像素
        let same = false;
        for (let n = 0; n < 15 && !same; n++) { const [p, q] = await Promise.all([a.screenshot(), b.screenshot()]); same = p.equals(q); if (!same) await a.waitForTimeout(300); }   // 電腦忙的時候，提示淡出這類動畫會比較慢停
        pictures++;
        if (!same && process.env.EKDELTA_SHOTS) for (const [name, page] of [['舊', a], ['新', b]]) await page.screenshot({ path: `${process.env.EKDELTA_SHOTS}/${seed}-${step}-${name}.png` });
        if (!same) { return `種子 ${seed}（${doc.name}）第 ${step} 步後畫面像素不同　經過：${history.slice(-6).map((h) => JSON.stringify(h)).join(' ')}`; }
      }
      if (step === steps) break;
      const [plan, other] = await Promise.all([a, b].map((p) => p.evaluate((paper) => Probe.next(paper), !!doc.mode)));
      if (JSON.stringify(plan) !== JSON.stringify(other)) { return `種子 ${seed} 第 ${step} 步選到不同操作 ${JSON.stringify(plan)} ${JSON.stringify(other)}`; }
      history.push(plan); await Promise.all([act(a, plan), act(b, plan)]);
    }
  } catch (e) { return `種子 ${seed}（${doc.name}）中斷：${String(e.message).split('\n')[0]}　經過：${history.slice(-4).map((h) => JSON.stringify(h)).join(' ')}`; } finally {
    if (b?.errors.length > a?.errors.length) errors.push(`種子 ${seed} 新版多了錯誤：${b.errors.slice(0, 3).join('；')}`);
    await Promise.race([Promise.all([a?.context().close(), b?.context().close()]), new Promise((r) => setTimeout(r, 4000))]);
  }
}
const queue = oneSeed ? [oneSeed] : Array.from({ length: seeds }, (_, i) => i + 1);
await Promise.all(Array.from({ length: +(process.env.EKDELTA_WORKERS || 2) }, async () => { while (queue.length) await trial(queue.shift()); }));
for (const f of [...failures, ...errors]) console.log('✖ ' + f);
console.log(`操作對照：${oneSeed ? 1 : seeds} 串操作，比對 ${compared} 個狀態、${pictures} 張畫面，不同 ${failures.length + errors.length}${nudges ? `；捲動取整差 1 像素以內 ${nudges} 次` : ''}${shaky ? `（另有 ${shaky} 串重跑後相同）` : ''}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
process.exit(failures.length + errors.length ? 1 : 0);
