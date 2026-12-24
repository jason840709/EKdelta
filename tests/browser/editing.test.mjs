/* 同一批情境也可以用離線 Qt WebEngine 逐一執行。每個檔案匯出一個在頁面內獨立執行的函式。 */
import { test } from 'node:test';
import { readdirSync } from 'node:fs';
import { withApp } from './harness.mjs';

const dir = new URL('./edits/', import.meta.url);
for (const file of readdirSync(dir).filter(f => f.endsWith('.mjs')).sort()) {
  const run = (await import(new URL(file, dir))).default;
  test(file, () => withApp(({page}) => page.evaluate(run)));
}
