/* thesis.mjs 注入頁面的工具。scenes 裡每個場景是一串改動，每 yield 一次就分頁並記下整份版面的指紋；
   全部同步執行，一分鐘能比幾千個版面。指紋不同時，照同樣的種子重跑到那一步，取出完整內容來比。 */
export const install = () => {
  let state = 1;
  const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
  const pick = (list) => list[random(list.length)], times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const svg = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`);
  const find = (re, from = 0) => blocks.findIndex((b, i) => i >= from && re.test(b));
  const set = (i, text) => { blocks[i] = text; rerender(i); };
  const tables = () => [...editor.querySelectorAll('table.md-table')];
  /* 屬性的先後取決於瀏覽器何時把內嵌樣式寫回屬性，沒有意義，排序後再比 */
  const ids = (html) => html.replace(/data-ll-[a-z-]+="[^"]*"/g, '').replace(/cp162n\d+/g, 'N').replace(/data-cp191-paragraph="[^"]*"/g, '').replace(/ (?:style|class)=""/g, '')
    .replace(/<([a-z0-9]+)((?:\s+[^\s=>"]+="[^"]*")+)\s*>/g, (_, tag, all) => `<${tag} ${all.match(/[^\s=>"]+="[^"]*"/g).sort().join(' ')}>`);
  const hash = (o) => { let a = 5381, b = 52711; const t = JSON.stringify(o); for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31 + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

  const words = ['量測局部電子態密度時，', '樣品 $dI/dV$ 表面', '**必須先退火**，', 'The tip was held at 4.2 K ', '`config.ini` ', '背景以二次多項式扣除。', '$\\frac{a}{b}$ ', '*斜體字* ', '[連結](https://a.b) ', 'supercalifragilisticexpialidocious '];
  const prose = (n) => times(n, () => pick(words)).join('');
  const grid = (n, c) => ['| ' + times(c, (k) => '欄' + k).join(' | ') + ' |', '|' + ' --- |'.repeat(c), ...times(n, () => '| ' + times(c, () => prose(1 + random(random(5) ? 2 : 14))).join(' | ') + ' |')].join('\n');
  const kinds = [ // 各種會影響分頁的內容
    () => prose(1 + random(12)), () => prose(10 + random(60)), () => prose(60 + random(120)), () => '# ' + prose(1 + random(8)), () => '## ' + prose(1 + random(14)), () => '### ' + prose(1 + random(20)),
    () => grid(1 + random(12), 1 + random(5)), () => grid(20 + random(50), 2 + random(9)), () => '> ' + prose(1 + random(50)), () => '> ' + prose(1 + random(9)) + '\n>\n> ' + prose(random(60)), () => '- ' + prose(3) + '\n- ' + prose(random(40)) + '\n  - ' + prose(5),
    () => '```\n' + times(1 + random(80), () => prose(random(6))).join('\n') + '\n```', () => '$$\nE=mc^2\n$$', () => '', () => '<!-- 註解 -->', () => '***', () => `![圖](${svg(100, 60)})`, () => '**圖 1.1：** ' + prose(random(20)), () => '**表 1.1：** ' + prose(3), () => '**關鍵字：** 甲、乙',
    () => '<details' + (random(2) ? ' open' : '') + '><summary>摘要</summary>' + prose(random(60)) + '</details>', () => '<span style="float:left;width:150px;height:' + (40 + random(90)) + 'px">浮</span>' + prose(20 + random(20)),
    () => '<span style="display:block;margin-top:-' + random(50) + 'px;margin-bottom:' + random(60) + 'px">' + prose(8) + '</span>', () => '<center>' + prose(random(50)) + '</center>', () => grid(3 + random(40), 2 + random(4)).replace(/^/gm, '> '), () => prose(4) + '  \n' + prose(9) + '  \n' + prose(20),
  ];
  const changes = [ // 每一種只改一處；重複的項目是為了讓改內容比改設定常見
    ...times(7, () => (i) => set(i, pick(kinds)())), ...times(3, () => (i) => insertBlockAfter(i, pick(kinds)())), ...times(3, () => (i) => { if (blocks.length > 25) removeBlockAt(i); }),
    ...times(3, () => (i) => set(i, blocks[i].length > 40 ? blocks[i].slice(0, 20 + random(blocks[i].length - 20)) : blocks[i] + prose(3))),
    () => { settings.paperFillPages = !settings.paperFillPages; }, () => { settings.fzPaper = random(7) - 3; applyFontZoom(); }, () => { printLayout = !printLayout; }, () => { scroller.scrollTop = random(1000) / 1000 * scroller.scrollHeight; },
    () => { const d = pick([...editor.querySelectorAll('details')]); if (d) d.open = !d.open; }, () => { const t = pick(tables()); if (t) twApply(t, [...t.rows[0].cells].map(() => 40 + random(200))); }, () => { const t = pick(tables()); if (t) { t.dataset.tpage = pick(['single', 'keep', 'auto']); t.dataset.tlayout = '1'; } },
    () => { const im = pick([...editor.querySelectorAll('img.md-img')]); if (im) im.setAttribute('width', String(30 + random(900))); }, (i) => { editor.children[i].classList.toggle('active'); }, () => { if (blocks.length > 40) for (let k = 0; k < 8; k++) removeBlockAt(random(blocks.length)); },
    () => { settings.paperNum = !settings.paperNum; document.body.classList.toggle('papernum', settings.paperNum); }, () => insertBlockAfter(0, '# 新章'), (i) => { const h = find(/^#/, i); if (h >= 0) set(h, '#'.repeat(1 + random(3)) + ' ' + prose(1 + random(18))); }, (i) => set(i, blocks[i]),
    () => { const t = pick(tables()); if (t && t.rows.length > 4) { const r = 1 + random(t.rows.length - 3), n = 2 + random(Math.min(5, t.rows.length - r - 1)); if (t.rows[r].cells.length > 1) { t.rows[r].cells[0].rowSpan = n; for (let k = 1; k < n; k++) t.rows[r + k].cells[0]?.remove(); } } }, // 合併儲存格
    () => { const at = tableEdit ? -1 : find(/^\|/, random(blocks.length)); if (tableEdit) exitTableEdit(); else if (at >= 0) enterTableEdit(at, { r: 1, c: 0 }); },
  ];
  /** 一段一段往下推再收回來，讓 around 剛好經過頁尾的每一個位置。 */
  function* slide(around) {
    const at = find(/^起點$/), n = 21, above = 13; around.forEach((b, k) => insertBlockAfter(at + k, b)); for (let k = 0; k < above; k++) insertBlockAfter(at, '墊');
    for (let k = 0; k < n; k++) { insertBlockAfter(at, '推'); yield '加 ' + k; }
    for (let k = 0; k < n; k++) { removeBlockAt(at + 1); yield '減 ' + k; }
    for (let k = 0; k < above + around.length; k++) removeBlockAt(at + 1);
  }
  const scenes = {
    *隨機(seed, steps) {
      state = seed * 7919 + 1;
      for (let n = 0; n < steps; n++) { const i = random(blocks.length), k = random(changes.length); if (tableEdit && (k < 16 || k === 25 || k === 27)) exitTableEdit(); /* 和 App 一樣，增刪段落前先離開表格 */ changes[k](Math.min(i, blocks.length - 1)); yield k + ':' + i; }
      if (tableEdit) exitTableEdit(); printLayout = false; settings.paperFillPages = settings.paperNum = true; settings.fzPaper = 0; document.body.classList.add('papernum'); applyFontZoom(); yield '還原設定';
    },
    *頁尾() {
      const text = '量測時樣品表面必須先退火。', head = '標題文字很長會換好幾行而且剛好被頁尾切開'.repeat(9);
      for (const around of [['***', text, text], ['短。', '***', '***', '## 節', text], ['**關鍵字：** 甲、乙、丙', text], ['> 引言', '> ' + text.repeat(12), text], ['# 章', '***', '# 又一章', text], ['### ' + head, text.repeat(30)], ['$$\nE=mc^2\n$$', '***', '```\nx = 1\n```']]) yield* slide(around);
    },
    *章節號() { // 前面增刪一章，後面的標題沒有變動，編號卻變寬變窄
      const at = find(/^起點$/), head = (w) => '### ' + w + '標題文字很長會換好幾行而且剛好被頁尾切開'.repeat(9), body = ['# 目標章', '## 目標節', ...times(6, () => '一行。'), ...['i', 'a', 'M', 'Mi', 'MM'].flatMap((w) => [head(w), '量測時樣品表面必須先退火。'.repeat(60)])];
      body.forEach((b, k) => insertBlockAfter(at + k, b));
      for (let k = 0; k < 12; k++) { insertBlockAfter(at - 1, '# 前面多一章'); yield '加一章'; } for (let k = 0; k < 12; k++) { removeBlockAt(at); yield '減一章'; }
      body.forEach(() => removeBlockAt(at + 1));
    },
    *遠處(px, seed, steps) { // 前面有一段長到超過準確範圍，後面照樣要對
      insertBlockAfter(0, '遠'); editor.children[1].style.height = px + 'px'; yield '很長的一段';
      state = seed * 7919 + 1; for (let n = 0; n < steps; n++) { const i = 3 + random(blocks.length - 3), k = random(14); changes[k](i); yield k + ':' + i; }
      removeBlockAt(1); yield '拿掉';
    },
    *浮動() { // 浮動的東西會伸進下一段，改它就改了下一段的行數，下一段本身沒有變
      const at = find(/^起點$/), float = (h, side = 'left') => `<span style="float:${side};width:220px;height:${h}px">浮</span>短。`, text = '量測時樣品表面必須先退火。';
      for (const after of [[text.repeat(9)], [text, grid(9, 3)]]) {
        [float(300), ...after].forEach((b, k) => insertBlockAfter(at + k, b)); for (let k = 0; k < 11; k++) insertBlockAfter(at, '墊');
        for (let k = 0; k < 14; k++) { const i = at + 12 + k; insertBlockAfter(at, '推'); yield '推 ' + k; for (const h of [40, 160, 420]) { set(i + 1, float(h, k % 2 ? 'left' : 'right')); yield `浮動高 ${h}`; } }
        for (let k = 0; k < 11 + 14 + 1 + after.length; k++) removeBlockAt(at + 1);
      }
    },
    *巢狀表格() { // 推算不處理，要退回逐段重量
      const at = find(/^起點$/); insertBlockAfter(at, grid(60, 3)); yield '表格'; const inner = editor.children[at + 1];
      for (const r of [1, 40]) { inner.querySelector('table').rows[r].cells[0].innerHTML = '<table class="md-table"><tbody><tr><td>內</td></tr><tr><td>層</td></tr></tbody></table>'; yield '第 ' + r + ' 列放一個表格'; }
      insertBlockAfter(at, '推'); yield '往下推'; rerender(at + 2); yield '拿掉裡面的表格';
    },
    *設定() {
      for (const [name, work] of Object.entries({
        填滿關: () => { settings.paperFillPages = false; }, 字級: () => fontZoom(1), 填滿開: () => { settings.paperFillPages = true; }, 字級還原: () => fontZoom(0), 縮排: () => { settings.thesisIndentZh = 'none'; applyThesisIndentSettings(); }, 縮排還原: () => { settings.thesisIndentZh = 'two-em'; applyThesisIndentSettings(); },
        編號關: () => { settings.paperNum = false; applyTheme(); }, 編號開: () => { settings.paperNum = true; applyTheme(); }, 夜間: () => { settings.dark = true; applyTheme(); }, 日間: () => { settings.dark = false; applyTheme(); }, 介面英文: () => setLang('en'), 介面中文: () => setLang('zh'), 樣式變數: () => editor.style.setProperty('--fz-pd', '1.3pt'), 變數還原: () => applyFontZoom(),
        紙本: () => setTwThesisChineseVariant('print'), 電子版1: () => setTwThesisChineseVariant('compact'), 電子版2: () => setTwThesisChineseVariant('book'), 論文模式: () => setTheme('paper'), 英文論文: () => setTheme('twthesis-en'), 中文論文: () => setTheme('twthesis'), 離開再回來: () => { setTheme('github'); set(blocks.length - 1, '離開時改的'); setTheme('twthesis'); }, 封面標誌: () => { settings.twthesisLogoScale = 140; applyTheme(); }, 標誌還原: () => { settings.twthesisLogoScale = 100; applyTheme(); },
      })) { work(); yield name; }
    },
    *復原與換檔() {
      undoStack.length = redoStack.length = 0; const id = activeId;
      for (let n = 0; n < 8; n++) { pushUndo(); const i = 1 + random(blocks.length - 1); [() => set(i, prose(70)), () => removeBlockAt(i), () => insertBlockAfter(i, '# 新的一章')][n % 3](); onEdited(); yield '改 ' + n; }
      for (let n = 0; n < 8; n++) { cmdUndo(); yield '復原 ' + n; } for (let n = 0; n < 8; n++) cmdRedo(); yield '連續重做'; for (let n = 0; n < 6; n++) cmdUndo(); cmdRedo(); yield '連續復原';
      const other = 'q' + files.length; files.push({ id: other, name: 'q.md', content: ['# 另一份', prose(80), grid(30, 3), '***', prose(60)].join('\n\n') }); switchFile(other); yield '換到別份'; switchFile(id); yield '換回來';
      while (blocks.length > 1) removeBlockAt(blocks.length - 1); yield '刪到一段'; set(0, ''); yield '空文件'; set(0, '長'.repeat(9000)); yield '一段很長';
    },
  };
  window.svgImage = svg;
  window.Probe = {
    find, set,
    async open(doc, [mode, option], zoom = 100, extra = {}) {
      Object.assign(settings, { paperFillPages: true, paperNum: true, fzPaper: 0, viewZoom: zoom }, extra); printLayout = false;
      if (mode === 'twthesis') { settings.twthesisPrint = option === 'print'; if (option !== 'print') settings.twthesisDigitalStyle = option; }
      if (mode === 'twthesis-en') settings.twthesisEnPrint = !!option;
      const id = 'p' + files.length; files.push({ id, name: id + '.md', content: doc }); __CP170B_THEME_MODE__.setMode(mode); applyFontZoom(); switchFile(id);
      await document.fonts.ready; await Probe.images(); await Probe.rest(); undoStack.length = redoStack.length = 0;
    },
    images: () => Promise.race([Promise.all([...editor.querySelectorAll('img')].map((im) => im.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 400))]),
    async rest() { for (let last = '', same = 0; same < 3;) { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 10))); const now = editor.innerHTML.length + '|' + editor.childElementCount; same = now === last ? same + 1 : 0; last = now; } },
    paginate() { clearTimeout(paperTimer); paginatePaper(); return window.__lastPagination ? { ...window.__lastPagination } : null; },
    /** 清掉重排。先捲到最上面：舊版在捲動中清掉再排，瀏覽器會在分頁途中自己移動捲軸，舊版排出來的本來就是錯的。 */
    scratch() { const at = scroller.scrollTop; scroller.scrollTop = 0; clearPaper(); const info = Probe.paginate(); scroller.scrollTop = at; return info; },
    snapshot() {
      const top = editor.getBoundingClientRect().top, bg = document.querySelector('#paper-bg'), layer = document.querySelector('#pgth-bg'), box = (el) => { const r = el.getBoundingClientRect(); return el.getClientRects().length ? `${r.top - top},${r.height}` : '隱藏'; };
      return {
        座標: [...editor.children].map((el, i) => `${i}@${box(el)}`).join(' '), 撐條: [...editor.querySelectorAll('[data-pstrut],[data-ppush]')].map((el) => `${el.tagName}${el.getAttribute('style')}@${box(el)}`).join(' '),
        內容: ids(editor.innerHTML), 編輯區: editor.getAttribute('style'), 紙張: bg.innerHTML, 紙張位置: bg.getAttribute('style'), 續頁表頭: layer.innerHTML + layer.getAttribute('style'),
        目錄: [...editor.querySelectorAll('.twthesis-toc-row')].map((r) => r.textContent).join('|'), 頁數: bg.children.length, 捲動: scroller.scrollTop + '/' + scroller.scrollHeight,
      };
    },
    /** 跑一個場景，每 6 步另外清掉重排一次。stop：做到第幾個版面就交出完整內容。 */
    play(name, args, stop = -1) {
      const prints = [], log = [], slow = {}; let now, first;
      const take = (what, info) => { now = Probe.snapshot(); first ??= now; log.push(what); if (info && !info.planned) slow[info.reason] = (slow[info.reason] || 0) + 1; return prints.push(hash(now)) > stop && stop >= 0; };
      for (const what of scenes[name](...args)) if (take(what, Probe.paginate()) || (log.length % 7 === 6 && take('從頭重排', Probe.scratch()))) return { now, log: log.slice(-6) };
      return { prints, log, slow, first };
    },
    /** 走真正的匯出，攔下列印視窗，取出列印文件；最後照使用者關掉列印視窗的樣子收尾。 */
    async print() {
      const add = Node.prototype.appendChild; let html = '沒有列印', boxes = '', frame = null, done; const printed = new Promise((r) => (done = r));
      Node.prototype.appendChild = function (n) { const r = add.call(this, n); if (n.nodeName === 'IFRAME') frame = n; return r; };
      const watch = setInterval(() => { if (frame?.contentWindow) frame.contentWindow.print = () => { const body = frame.contentDocument.body; html = ids(body.innerHTML); frame.contentDocument.adoptedStyleSheets = []; /* 只在螢幕上有效的那條「先不排內文」不會影響列印 */ boxes = [...body.querySelectorAll('*')].map((el) => { const r = el.getBoundingClientRect(); return `${el.tagName}${Math.round(r.left * 64)},${Math.round(r.top * 64)},${Math.round(r.width * 64)},${Math.round(r.height * 64)}`; }).join(' '); done(); }; }, 1);
      try { await Promise.race([Promise.all([exportPDFVector(), printed]), new Promise((r) => setTimeout(r, 15000))]); } finally { clearInterval(watch); Node.prototype.appendChild = add; }
      const during = Probe.snapshot(); frame?.contentWindow?.dispatchEvent(new Event('afterprint')); await Probe.rest();
      return { 列印文件: html, 列印座標: boxes, ...during };
    },
  };
};
