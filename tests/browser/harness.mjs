/* 在真的 Chrome 裡開建置好的成品來測。每個測試用全新的空白設定檔，不碰使用者的瀏覽器資料。
   需要 Playwright 與本機 Chrome；EKDELTA_PLAYWRIGHT 可指定 playwright 套件位置。 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)(process.env.EKDELTA_PLAYWRIGHT || 'playwright');
export const PAGE = `file://${resolve(import.meta.dirname, '../../dist/EKdelta.html')}`;

const ready = async () => {
  while (!(typeof switchFile === 'function' && files.length >= 6 && editor.children.length > 0)) await new Promise((r) => setTimeout(r, 20));
  await document.fonts.ready;
};

export async function withApp(work, { before } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'ek-test-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport: { width: 1280, height: 900 } });
  try {
    const open = async (url = PAGE) => {
      const page = await context.newPage();
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      page.on('dialog', (d) => d.accept());
      await page.goto(url, { waitUntil: 'load' });
      await page.evaluate(ready);
      return page;
    };
    if (before) { // 先在同一個來源放好舊資料，再開程式
      const page = await context.newPage();
      await page.addInitScript(() => { window.stop?.(); });
      await page.goto(PAGE, { waitUntil: 'commit' }).catch(() => {});
      await page.evaluate(before.run, before.arg);
      await page.close();
    }
    const page = await open();
    const reload = async (p = page) => { await p.reload({ waitUntil: 'load' }); await p.evaluate(ready); };
    await work({ page, open, reload, context });
  } finally {
    /* Chrome 開超過半分鐘之後，連空白頁都可能要一分多鐘才關得掉。最多等兩秒，再結束用這個暫存設定檔的那一個。 */
    const closed = await Promise.race([context.close().then(() => true), new Promise((r) => setTimeout(r, 2000))]);
    if (!closed) spawnSync('pkill', ['-9', '-f', profile]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
