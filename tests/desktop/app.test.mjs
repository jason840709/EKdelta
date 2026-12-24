/* 桌面版實機測試：真的啟動 Electron，用全新的暫存資料夾，不碰使用者正在用的 EKdelta。 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

const require = createRequire(import.meta.url);
const { _electron } = require(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
const DESKTOP = resolve(import.meta.dirname, '../../desktop');
const executablePath = process.env.EKDELTA_APP || createRequire(join(DESKTOP, 'package.json'))('electron');

async function launch(dir) {
  writeFileSync(join(dir, 'onboarding.json'), '{"completed":true}'); // 不測初次導引
  const app = await _electron.launch({ executablePath, args: process.env.EKDELTA_APP ? [] : [DESKTOP], env: { ...process.env, EKDELTA_USER_DATA: dir, EKDELTA_HIDDEN: '1' } });
  // 測試中不讓原生對話框擋住；記下出現過哪些
  await app.evaluate(({ dialog }) => { globalThis.asked = []; dialog.showMessageBox = async (_w, o) => { asked.push((o ?? _w).message); return { response: globalThis.answer ?? 0, checkboxChecked: true }; }; });
  const page = await app.firstWindow();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('dialog', (d) => d.accept().catch(() => {})); // 關窗時頁面可能已經不在
  await page.waitForFunction(() => window.__EKDETA_SHELL__ && files.length >= 6 && editor.children.length > 0);
  return { app, page };
}
const withData = (work, prepare) => async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ek-app-'));
  try { prepare?.(dir); await work(dir); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
};
const closeWindow = (app) => app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
const names = (page) => page.evaluate(() => files.filter((f) => !isBuiltinFile(f)).map((f) => f.name + '=' + f.content));

describe('桌面版', { concurrency: 2 }, () => {
  test('啟動：載入內附畫面、原生選單完整、沒有錯誤', withData(async (dir) => {
    const { app, page } = await launch(dir);
    assert.equal(new URL(page.url()).protocol, 'ekdeta:');
    const menus = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
    for (const label of ['檔案', '編輯', '段落', '格式', '桌面殼']) assert.ok(menus.includes(label), `${label} 不在 ${menus}`);
    assert.deepEqual(page.errors, []);
    await app.close();
  }));

  test('數學輸入面板：第一次打開才載入 MathLive，桌面版也載得到，能打字並插入', withData(async (dir) => {
    const { app, page } = await launch(dir);
    await page.evaluate(() => newFile());
    assert.equal(await page.evaluate(() => !!customElements.get('math-field')), false);
    await page.click('.tb-btn[data-action="mi-open"]');
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await page.keyboard.type('x^2');
    await page.click('.mi-foot [data-act="insert"]');
    assert.match(await page.evaluate(() => serialize()), /\$x\^2\$/);
    assert.deepEqual(page.errors, []);
    await app.close();
  }));

  test('臺灣論文：內嵌的英文字型，畫面和列印文件都用得到', withData(async (dir) => {
    const { app, page } = await launch(dir);
    const got = await page.evaluate(async () => {
      switchFile(files.find((f) => f.builtinKind === 'twthesis').id); setTwThesisChineseVariant('compact');
      const add = Node.prototype.appendChild; let fonts = null; const names = (list) => [...list].filter((f) => /EKdelta/.test(f.family) && f.status === 'loaded').map((f) => f.family.replace(/"/g, '') + f.weight);
      const hook = (n) => { if (n.nodeName === 'IFRAME' && n.contentWindow) n.contentWindow.print = () => { fonts = names(n.contentDocument.fonts); }; };
      Node.prototype.appendChild = function (n) { const r = add.call(this, n); hook(n); return r; };
      await exportPDFVector(); for (let k = 0; k < 200 && !fonts; k++) await new Promise((r) => setTimeout(r, 25)); Node.prototype.appendChild = add;
      return { screen: names(document.fonts), print: fonts, error: window.__lastPdfError?.message };
    });
    for (const list of [got.screen, got.print]) for (const name of ['EKdelta Book400', 'EKdelta Book700']) assert.ok(list?.includes(name), `${name} 沒有載入：${JSON.stringify(got)}`);
    await app.close();
  }));

  test('在清單和含粗體的段落打完字立刻關窗：內容有存到', withData(async (dir) => {
    for (const [md, want] of [['- 甲\n- 乙', '- 甲new\n- 乙'], ['有 **粗體** 甲', '有 **粗體** 甲new']]) {
      let { app, page } = await launch(dir);
      const at = await page.evaluate(async (md) => {
        const id = 'typed' + files.length; files.push({ id, name: 'typed.md', content: md }); switchFile(id); await saveNow(); await new Promise((r) => setTimeout(r, 200));
        const w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const k = n.data.indexOf('甲'); if (k < 0) continue; const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (b.width) return [b.right - 1, b.top + b.height / 2]; }
      }, md);
      await page.mouse.click(...at); await page.waitForTimeout(150); await page.keyboard.type('new');
      const closed = app.waitForEvent('close');
      await closeWindow(app); if (process.platform === 'darwin') { await page.waitForEvent('close').catch(() => {}); await app.evaluate(({ app }) => app.quit()).catch(() => {}); }
      await closed;
      ({ app, page } = await launch(dir));
      assert.ok((await names(page)).some((n) => n.endsWith('=' + want)), JSON.stringify(await names(page)));
      await app.close();
    }
  }));

  test('打完字立刻關窗：內容有存到，下次開啟還在', withData(async (dir) => {
    let { app, page } = await launch(dir);
    await page.evaluate(() => newFile());
    await page.keyboard.type('typed right before closing');
    const closed = app.waitForEvent('close');
    await closeWindow(app); if (process.platform === 'darwin') { await page.waitForEvent('close').catch(() => {}); await app.evaluate(({ app }) => app.quit()).catch(() => {}); }
    await closed;
    ({ app, page } = await launch(dir));
    assert.deepEqual((await names(page)).map((n) => n.split('=')[1]), ['typed right before closing']);
    await app.close();
  }));

  test('存不進去時關窗：會詢問，選「回去處理」就不關', withData(async (dir) => {
    const { app, page } = await launch(dir);
    await page.evaluate(() => { newFile(); });
    await page.keyboard.type('cannot be saved');
    await page.evaluate(() => { const fail = () => { throw new DOMException('disk full', 'QuotaExceededError'); }; IDBObjectStore.prototype.put = fail; Storage.prototype.setItem = fail; });
    await closeWindow(app);
    await page.waitForTimeout(800);
    assert.deepEqual(await app.evaluate(() => asked.filter((m) => m.includes('沒有存好'))), ['還有內容沒有存好']);
    assert.match(await page.evaluate(() => serialize()), /cannot be saved/);
    await app.evaluate(() => { globalThis.answer = 1; }); await app.close();
  }));

  test('從 1.3.2 升級：舊的 HTML 版本庫不再被載入，也不會被刪掉', withData(async (dir) => {
    const { app, page } = await launch(dir);
    assert.equal(await page.evaluate(() => typeof window.oldPage), 'undefined');
    assert.ok(existsSync(join(dir, 'html', '1.3.2.html')));
    await app.close();
  }, (dir) => {
    mkdirSync(join(dir, 'html')); writeFileSync(join(dir, 'html', '1.3.2.html'), '<script>window.oldPage=1</script>');
    writeFileSync(join(dir, 'html', 'current.json'), '{"file":"1.3.2.html"}');
  }));

  /* 引擎包約 236 MB，不進版本庫。設定 EKDELTA_ENGINE=引擎資料夾 才跑。 */
  test('國際論文：進入模式後自動編譯，右邊出現 PDF', { skip: !process.env.EKDELTA_ENGINE && '沒有設定 EKDELTA_ENGINE' }, withData(async (dir) => {
    const { app, page } = await launch(dir);
    await page.evaluate(() => { const f = files.find((x) => x.builtinKind === 'revtex'); files.push({ id: 'j', name: 'j.md', content: f.content }); switchFile('j'); __CP171__.enterIntlMode(); });
    const start = Date.now();
    const result = await page.waitForFunction(() => { const last = __CP171__.need('orch').getLast?.(); return last?.compile && { ok: last.compile.ok, bytes: last.compile.pdf?.length ?? last.compile.pdf?.byteLength ?? 0 }; }, null, { timeout: 90000 }).then((h) => h.jsonValue());
    assert.equal(result.ok, true);
    assert.ok(result.bytes > 20000, `PDF 只有 ${result.bytes} bytes`);
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((c) => c.width > 300 && c.getClientRects().length), null, { timeout: 20000 });
    console.log(`首次編譯 ${((Date.now() - start) / 1000).toFixed(1)} 秒，PDF ${result.bytes} bytes`);
    assert.deepEqual(page.errors, []);
    await app.close();
  }, (dir) => symlinkSync(process.env.EKDELTA_ENGINE, join(dir, 'engine'))));
});
