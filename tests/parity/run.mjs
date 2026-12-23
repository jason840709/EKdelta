/* 新舊對照的入口。基準是 baseline.html.gz；--accept 會把目前的成品存成新基準。
     node tests/parity/run.mjs                     317 份文件逐字比對
     node tests/parity/run.mjs operations [選項]    隨機操作對照（operations.mjs）
     node tests/parity/run.mjs thesis [選項]        論文版面對照（thesis.mjs）
     node tests/parity/run.mjs source [選項]        原始碼模式對照（source.mjs）
     node tests/parity/run.mjs print [選項]         列印與匯出對照（print.mjs）
     node tests/parity/run.mjs view [選項]          長文件的捲動位置與畫面對照（view.mjs） */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { adopt, comparable } from './intended.mjs';

const here = import.meta.dirname, built = resolve(here, '../../dist/EKdelta.html'), baseline = join(here, 'baseline.html.gz');
const others = { operations: 'operations.mjs', thesis: 'thesis.mjs', source: 'source.mjs', print: 'print.mjs', view: 'view.mjs' }, chosen = others[process.argv[2]];
if (process.argv.includes('--accept')) {
  writeFileSync(baseline, gzipSync(readFileSync(built), { level: 9 }));
  console.log('已把目前的成品存成新基準');
} else {
  const dir = mkdtempSync(join(tmpdir(), 'ek-baseline-'));
  try {
    writeFileSync(join(dir, 'baseline.html'), adopt(gunzipSync(readFileSync(baseline)).toString()));   // 刻意的改變先套進去，剩下的才是意外
    writeFileSync(join(dir, 'built.html'), comparable(readFileSync(built, 'utf8')));
    process.exitCode = spawnSync(process.execPath, [join(here, chosen || 'compare.cjs'), join(dir, 'baseline.html'), join(dir, 'built.html'), ...(chosen ? process.argv.slice(3) : [])], { stdio: 'inherit' }).status ?? 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
