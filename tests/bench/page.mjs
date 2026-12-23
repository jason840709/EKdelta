/* 在頁面裡執行的量測工具。 */
export const helpers = () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  const flush = () => { void editor.offsetHeight; void scroller.scrollHeight; };
  window.Bench = {
    rest: (ms) => new Promise((r) => setTimeout(r, ms)), settle: (ms) => Bench.rest(ms),
    async now(work) { flush(); const t = performance.now(); work(); flush(); const used = performance.now() - t; await frame(); return used; },
    async repeat(n, work) { const all = []; for (let i = 0; i < n; i++) { all.push(await Bench.now(work)); await Bench.rest(30); } return all.sort((a, b) => a - b)[Math.floor(n / 2)]; },
    async until(work) { const t = performance.now(); await work(); return performance.now() - t; },
    async idle(work, ms) { flush(); await benchBusy('start'); work(); flush(); await Bench.rest(ms); return benchBusy('stop'); },
    async capture(work) { // 走真正的匯出指令，攔下內容不落地
      const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click; URL.createObjectURL = () => 'blob:x'; HTMLAnchorElement.prototype.click = () => {};
      try { return await Bench.until(work); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
    },
    async print(work) { // 做到要跳出列印視窗為止
      const add = Node.prototype.appendChild; let done; const printed = new Promise((r) => (done = r));
      Node.prototype.appendChild = function (n) { const r = add.call(this, n); if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = () => done(); return r; };
      const watch = setInterval(() => { for (const f of document.querySelectorAll('iframe')) if (f.contentWindow) f.contentWindow.print = () => done(); }, 5);
      const t = performance.now();
      try { await Promise.race([Promise.all([work(), printed]), Bench.rest(60000)]); return performance.now() - t; } finally { clearInterval(watch); Node.prototype.appendChild = add; }
    },
    async painted(n, work) { // 從動作開始到畫面真的更新，取中間值
      const all = []; for (let i = 0; i < n; i++) { const t = performance.now(); work(i); await frame(); all.push(performance.now() - t); await Bench.rest(40); } return all.sort((a, b) => a - b)[n >> 1];
    },
    async scroll() { let worst = 0; for (const p of [0.1, 0.35, 0.6, 0.85, 0.2, 0.5]) { const t = performance.now(); scroller.scrollTop = p * scroller.scrollHeight; await frame(); flush(); worst = Math.max(worst, performance.now() - t); await Bench.rest(60); } return worst; },
  };
  window.addFiles = async (list) => { files.push(...list); renderSidebar(); await Bench.rest(50); };
  window.addFile = (id, name, content) => addFiles([{ id, name, content }]);
  window.paragraphNear = (part) => { let i = Math.floor(blocks.length * part); while (!/^(量測|取 |設定|背景|這一段|The )/.test(blocks[i])) i++; return i; };
};
export const ready = async () => { while (!(typeof switchFile === 'function' && files.length >= 6 && editor.children.length > 0)) await new Promise((r) => setTimeout(r, 4)); };
/** 先進一次論文模式，把內嵌字型全部載入，之後的比對與計時就不會夾雜字型載入的那一下。 */
export const loadThesisFonts = async () => {
  const modes = window.__CP170B_THEME_MODE__; modes.setMode('twthesis');
  await Promise.all([...document.fonts].filter((f) => /EKdelta|TW_THESIS .* Embedded/.test(f.family)).map((f) => f.load()));
  await document.fonts.ready; clearTimeout(paperTimer); paginatePaper();   // 排過一次再離開，兩邊留下的狀態才相同
  modes.setMode('markdown');
};
