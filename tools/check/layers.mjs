/* 分層檢查，三條規則，違反任何一條就失敗：
     1. 只能用較低層的東西（LAYERS 由低到高）。
     2. 檔案之間不能互相繞圈依賴。
     3. 不能從 window.__某某__ 讀別的模組，要用就 import。
   下層真的需要上層做事時，寫在介面裡（core/services、markdown/engine.ts），
   由 app/wiring.js 在啟動時接上。 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), SRC = join(ROOT, 'src');
export const LAYERS = [
  ['基礎', ['core']],
  ['引擎', ['markdown', 'document', 'storage']],
  ['畫面底座', ['layout', 'widgets']],
  ['編輯器', ['editor', 'tables', 'images', 'source', 'thesis']],
  ['功能', ['commands', 'math-input', 'input', 'export', 'pdf', 'journal', 'documents']],
  ['主視窗', ['ui']],
  ['組裝', ['app', 'compat']],
];
const rank = new Map(LAYERS.flatMap(([, folders]) => folders).map((folder, i) => [folder, i]));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.name === 'vendor' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : /\.(js|ts|mts)$/.test(e.name) ? [join(dir, e.name)] : []);
const name = (path) => relative(SRC, path);
const folder = (path) => (name(path).includes('/') ? name(path).split('/')[0] : 'app');

const graph = new Map(), problems = [];
for (const file of walk(SRC)) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true);
  const own = folder(file);
  if (!rank.has(own)) problems.push(`資料夾 ${own} 還沒有指定層級，請在 tools/check/layers.mjs 補上`);
  const uses = [];
  for (const s of source.statements) {
    if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier?.text.startsWith('.')) continue;
    const target = resolve(dirname(file), s.moduleSpecifier.text);
    if (!target.startsWith(SRC) || !/\.(js|ts|mts)$/.test(target)) continue;
    uses.push(target);
    if (rank.get(folder(target)) > rank.get(own)) problems.push(`往上依賴：${name(file)} 用了上層的 ${name(target)}`);
  }
  graph.set(file, uses);
  const visit = (n) => {
    if (ts.isPropertyAccessExpression(n) && n.expression.getText() === 'window' && /^__\w+__$/.test(n.name.text)) {
      const p = n.parent, registers = ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      if (!registers) problems.push(`從 window 讀別的模組：${name(file)}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.getText()}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
}
const done = new Set();
const follow = (file, path) => {
  if (done.has(file)) return;
  if (path.includes(file)) { problems.push('互相繞圈：' + [...path.slice(path.indexOf(file)), file].map(name).join(' → ')); return; }
  for (const next of graph.get(file) ?? []) follow(next, [...path, file]);
  done.add(file);
};
for (const file of graph.keys()) follow(file, []);

if (problems.length) console.log([...new Set(problems)].slice(0, 60).join('\n'));
console.log(`分層檢查：${graph.size} 個檔案，問題 ${new Set(problems).size} 個`);
process.exitCode = problems.length ? 1 : 0;
