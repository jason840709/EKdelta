/* 1.3.2 留下的測試是「從編號腳本裡剪出一段程式碼來執行」。這裡把現在的模組還原成
   那個樣子，放在 target/legacy/，再原封不動地跑那些測試，所以驗收標準沒有放寬。
   用法：node tests/legacy/run.mjs [名稱片段]     新功能的測試請寫在 tests/unit/，直接匯入模組。 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { stripTypes } from './strip-types.mjs';
import * as esbuild from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'target/legacy');
const map = JSON.parse(readFileSync(join(ROOT, 'tests/legacy/module-map.json'), 'utf8'));

/* 已展開的覆寫鏈：還原成「const 舊=F; F=function…」 */
const layers = JSON.parse(readFileSync(join(ROOT, 'tests/legacy/layers.json'), 'utf8'));
const layerOf = new Map(layers.map((l) => [l.name, l]));
const layerHere = (name, path) => layers.find((l) => l.name === name && l.module === path);
const previous = (layer) => { const chain = layers.filter((l) => l.final === layer.final); return chain[chain.indexOf(layer) - 1]; };
const spoken = (name) => { const l = layerOf.get(name); return !l || l.name === l.final ? name : l.capture?.[0] ?? l.final; };

function restore(entry) {
  const path = entry.module ?? entry;
  const body = restoreModule(path);
  if (!entry.wrapped) return body;
  const lead = body.match(/^(?:\s*\/\*[\s\S]*?\*\/)*\s*/)[0]; // 開頭的說明原本在外層函式之外
  return `${lead}(function(){\n${body.slice(lead.length)}\n})();`;
}
/* path 是 1.3.2 拆檔當時的檔名，只當作代號；裡面的宣告現在放在哪個檔案，由 INDEX 依名稱去找。 */
function restoreModule(path) {
  const { names, init: initHome, home = {} } = ORDER[path];
  const statements = names.map((name) => find(name, home[name] ?? path));
  const setters = SETTERS;
  /** 把 setX(值) 還原成 X = 值，把「介面.名稱」還原成名稱 */
  const print = (node, from = node.getStart(), to = node.end) => {
    const text = node.getSourceFile().text;
    const edits = [];
    const visit = (n) => {
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && PORTS.has(n.expression.text) && !n.questionDotToken) {
        const said = WINDOW[n.name.text] ? `window.__${WINDOW[n.name.text]}__` : spoken(n.name.text);
        const short = ts.isPropertyAssignment(n.parent) && n.parent.name.getText() === n.name.text && said === n.name.text;
        edits.push(short ? [n.parent.getStart(), n.end, said] : [n.getStart(), n.end, said]);
        return;
      }
      if (ts.isIdentifier(n) && n.text === 'cp162DEdit' && ATOMIC_READERS.has(n.getSourceFile().fileName)) { edits.push([n.getStart(), n.end, 'window.__CP162D_ATOMIC_COMPAT__?.active']); return; }
      if (ts.isIdentifier(n) && (n.text === 'EKInlineSyntax' || n.text === 'EKParagraphView') && (n.parent.initializer === n || (ts.isBinaryExpression(n.parent) && n.parent.right === n))) {
        // 1.3.2 從全域拿，所以會先確認存在；有些測試刻意不提供
        const viaWindow = ['images/insert.ts', 'markdown/paste-html.ts'].includes(n.getSourceFile().fileName);
        edits.push([n.getStart(), n.end, viaWindow ? `typeof window!=='undefined'&&window.${n.text}` : `typeof ${n.text}!=='undefined'?${n.text}:null`]); return;
      }
      if (ts.isPropertyAssignment(n) && n.name.getText() === 'repairLegacyForFile') { edits.push([n.getStart(), n.end + 1, '']); return; } // 1.3.2 是稍後才補登記的
      if (ts.isExpressionStatement(n) && n.getText().startsWith('provideJournal(')) { edits.push([n.getStart(), n.end, '']); return; }
      if (ts.isCallExpression(n) && n.getText() === 'markdownOptions()') { edits.push([n.getStart(), n.end, 'window.__CP163C_PROFILE__?.options?.()']); return; }
      if (ts.isCallExpression(n) && REGISTER.has(n.expression.getText())) { edits.push([n.getStart(), n.arguments[0].getStart(), '']); visit(n.arguments[0]); edits.push([n.arguments[0].end, n.end, '']); return; }
      if (ts.isIdentifier(n) && Object.hasOwn(WINDOW, n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) {
        const p = n.parent; // window.__X__ = 名稱 = Object.freeze(…)：拿掉中間的名稱
        if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) { edits.push([n.getStart(), p.right.getStart(), '']); return; }
        edits.push([n.getStart(), n.end, `window.__${WINDOW[n.text]}__`]); return;
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && setters.has(n.expression.text) && n.arguments.length === 1) {
        const plain = ts.isExpressionStatement(n.parent);
        edits.push([n.getStart(), n.arguments[0].getStart(), `${plain ? '' : '('}${setters.get(n.expression.text)}=`]);
        visit(n.arguments[0]);
        edits.push([n.arguments[0].end, n.end, plain ? '' : ')']);
        return;
      }
      if (ts.isIdentifier(n) && spoken(n.text) !== n.text && !(ts.isFunctionDeclaration(n.parent) && n.parent.name === n)) {
        edits.push([n.getStart(), n.end, ts.isShorthandPropertyAssignment(n.parent) ? `${n.text}:${spoken(n.text)}` : spoken(n.text)]);
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    let out = '', at = from;
    for (const [a, b, s] of edits.sort((x, y) => x[0] - y[0] || x[1] - y[1])) { out += text.slice(at, a) + s; at = b; }
    return out + text.slice(at, to);
  };
  const init = SOURCES.get(initHome)?.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'init' && s.modifiers?.length);
  const textOf = (node) => node.getSourceFile().text;
  const late = new Map(), rest = [];
  for (const s of init?.body.statements ?? []) {
    const x = ts.isExpressionStatement(s) ? s.expression : null;
    const assigned = x && ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(x.left) ? x.left.text
      : x && ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.arguments.length === 1 ? setters.get(x.expression.text) : null;
    if (assigned && !late.has(assigned) && statements.some((d) => ts.isVariableStatement(d) && d.declarationList.declarations.some((v) => v.name.getText() === assigned && !v.initializer))) late.set(assigned, print(x));
    else rest.push(s);
  }
  let out = '';
  for (const s of statements) {
    const lead = textOf(s).slice(s.getFullStart(), s.getStart());
    const layer = ts.isFunctionDeclaration(s) ? layerHere(s.name.text, path) : null;
    if (layer?.base) { out += lead + print(s).replace(/^export /, '').replace(`function ${layer.name}`, `function ${layer.final}`); continue; }
    if (layer) {
      const before = previous(layer), kind = s.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? 'async ' : '';
      const fn = `${kind}function${print(s).replace(/^export /, '').replace(/^async /, '').slice(`function ${layer.name}`.length)}`;
      if (layer.block) {
        const text = layer.block.reduce((code, [name, target]) => code.replaceAll(spoken(target), name), fn);
        out += `${lead}if(typeof ${layer.final}==='function'){${layer.block.map(([name]) => `const ${name}=${layer.final};`).join('')}${layer.final}=${text};}`;
      } else {
        const captures = (before.capture ?? []).filter((c) => !c.includes('.'));
        out += `${lead}${captures.map((c) => `const ${c}=${layer.final};\n`).join('')}${layer.final}=${fn};`;
      }
      continue;
    }
    if (ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => late.has(d.name.getText()))) {
      out += lead + s.declarationList.declarations.map((d) => (late.has(d.name.getText()) ? `const ${late.get(d.name.getText())};` : `let ${d.name.getText()};`)).join(' ');
      continue;
    }
    out += lead + print(s).replace(/^export /, '');
  }
  // 這筆登記原本緊接在切換函式後面，有測試拿它當剪裁的結尾，所以排在事件監聽之前
  const registers = (s) => s.getText().startsWith('window.__CP143_SOURCE_VIEWPORT__');
  const ordered = [...rest.filter(registers), ...rest.filter((s) => !registers(s))];
  if (path === 'markdown/containers/setup.js') { // 這裡的登記原本排在分頁包裝之前
    const first = ordered.filter((s) => s.getText().startsWith('window.__'));
    return '\n' + first.map((s) => '\n' + print(s) + '\n').join('') + out + ordered.filter((s) => !first.includes(s)).map((s) => '\n' + print(s)).join('');
  }
  return out + ordered.map((s) => '\n' + textOf(s).slice(s.getFullStart(), s.getStart()).replace(/^\n/, '') + print(s)).join('');
}
/* 每個宣告現在的位置。名稱重複（不同檔案各有一個私有的同名函式）時，original-order.json 的 home 會指明。 */
const ORDER = JSON.parse(readFileSync(join(ROOT, 'tests/legacy/original-order.json'), 'utf8'));
const PORTS = new Set(['Workbench', 'Editing', 'Markdown']);
/* 1.3.2 從 window.__某某__ 讀別的模組，現在改成匯入。還原成原本的寫法，測試的替身才接得上。 */
const WINDOW = { Journal: 'CP171', containerAst: 'CP162_CONTAINER_AST', containerEdit: 'CP162_CONTAINER_EDIT', paragraphView: 'CP191_PARAGRAPH_VIEW',
  themeMode: 'CP170B_THEME_MODE', glide: 'EKD_GLIDE', batchEngine: 'CP178_BATCH_ENGINE', revtexProject: 'CP166_REVTEX_PROJECT',
  richClipboard: 'CP162E2_NATIVE_FLAVOR_COMPAT', mdMeta: 'T8_MDMETA', texProof: 'CP169A_TEX_PROOF', interactiveCompile: 'CP169B3_INTERACTIVE' };
const ATOMIC_READERS = new Set(['document/current-text.ts', 'input/shortcuts-early.ts']);
const REGISTER = new Set(['setTexProof', 'setInteractiveCompile', 'provideJournal']);
const SETTERS = new Map(), SOURCES = new Map(), INDEX = new Map();
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.name === 'vendor' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : /\.(js|ts)$/.test(e.name) ? [join(dir, e.name)] : []);
for (const file of walk(join(ROOT, 'src'))) {
  const path = relative(join(ROOT, 'src'), file), raw = readFileSync(file, 'utf8');
  const text = path.endsWith('.ts') ? stripTypes(raw, path) : raw;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  SOURCES.set(path, source);
  for (const [, setter, name] of text.matchAll(/^export function (\w+)\((?:value|implementation) *\) *\{ ([\w$]+) = (?:value|implementation); return/gm)) SETTERS.set(setter, name);
  for (const s of source.statements) {
    let name = ts.isVariableStatement(s) ? s.declarationList.declarations[0].name : s.name;
    while (name && !ts.isIdentifier(name)) name = name.elements?.[0]?.name;
    if (name) { if (!INDEX.has(name.text)) INDEX.set(name.text, new Map()); INDEX.get(name.text).set(path, s); }
  }
}
function find(name, hint) {
  const places = INDEX.get(name);
  const found = places && (places.get(hint) ?? places.get(hint.replace(/\.js$/, '.ts')) ?? (places.size === 1 ? [...places.values()][0] : null));
  if (!found) throw new Error(`找不到 1.3.2 的 ${name}（原本在 ${hint}）${places ? '；同名的有 ' + [...places.keys()].join('、') : ''}`);
  return found;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'src/scripts'), { recursive: true });
mkdirSync(join(OUT, 'src/shared'), { recursive: true });
writeFileSync(join(OUT, 'package.json'), '{"type":"commonjs"}\n');
for (const [name, paths] of Object.entries(map)) {
  const body = paths.map(restore).join('\n');
  // 這些檔案原本整支包在一個立即執行的函式裡，私有名稱（例如 K）才不會互撞
  const wrapped = paths.length === 1 && name !== '06.js';
  writeFileSync(join(OUT, 'src/scripts', name), wrapped ? `(() => {\n'use strict';\n${body}\n})();\n` : body);
}
writeFileSync(join(OUT, 'src/scripts/00.js'), readFileSync(join(ROOT, 'src/vendor/katex.js')));
writeFileSync(join(OUT, 'src/scripts/26.js'), readFileSync(join(ROOT, 'src/vendor/mathlive.js')));
writeFileSync(join(OUT, 'src/shared/paragraph-view.js'), SOURCES.get('markdown/paragraph-view.js').text.replace('export const EKParagraphView', 'const EKParagraphView') + "if (typeof module === 'object') module.exports = EKParagraphView;\n");
const scanner = await esbuild.build({ absWorkingDir: ROOT, entryPoints: ['src/markdown/inline/legacy.mts'], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022' });
await esbuild.stop();
writeFileSync(join(OUT, 'src/shared/inline-scanner.js'), scanner.outputFiles[0].text);
mkdirSync(join(OUT, 'target/renderer'), { recursive: true });
writeFileSync(join(OUT, 'target/renderer/inline-scanner.js'), scanner.outputFiles[0].text);
for (const dir of ['docs', 'templates']) cpSync(join(ROOT, dir), join(OUT, dir), { recursive: true });
cpSync(join(ROOT, 'tests/legacy'), join(OUT, 'tests'), { recursive: true });
const HTML = join(ROOT, 'dist/EKdelta.html');
if (!existsSync(HTML)) throw new Error('請先執行 npm run build');
{ // 有幾組測試從成品 HTML 裡找特定編號的 <script>，照原本的順序與 id 排回去
  const documents = (code) => code.replace(/\bDOC_[A-Z0-9_]+\b/g, (id) => docs.get(id) ?? id);
  const docs = new Map();
  for (const dir of ['docs', 'templates']) for (const file of readdirSync(join(ROOT, dir))) {
    const raw = existsSync(join(ROOT, dir, file)) && /\.(md|json)$/.test(file) ? readFileSync(join(ROOT, dir, file), 'utf8') : null;
    if (raw !== null) docs.set('DOC_' + file.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase(), (file.endsWith('.json') ? JSON.stringify(JSON.parse(raw)) : JSON.stringify(raw.replace(/\n+$/, ''))).replaceAll('</', '<\\/'));
  }
  const tags = JSON.parse(readFileSync(join(ROOT, 'tests/legacy/script-tags.json'), 'utf8')).map(([name, id]) => {
    const path = existsSync(join(OUT, 'src/scripts', name)) ? join(OUT, 'src/scripts', name) : join(OUT, 'src/shared', name);
    return `<script${id ? ` id="${id}"` : ''}>${documents(readFileSync(path, 'utf8'))}</script>`;
  });
  const page = readFileSync(HTML, 'utf8').replace(/<script id="ekdelta-main">[\s\S]*?<\/script>/, () => tags.join('\n'));
  writeFileSync(join(OUT, 'legacy.html'), page);
}
const PAGE = join(OUT, 'legacy.html');
const jobs = [['behavior', 'tests/behavior.mjs', PAGE], ['semantic_checks', 'tests/semantic_checks.cjs', 'src/scripts'], ['papertools_checks', 'tests/papertools_checks.cjs', PAGE], ['ui_content_checks', 'tests/ui_content_checks.cjs', PAGE], ['lossless-prefix', 'tests/lossless-prefix/regression.cjs'], ['source-eol-guards', 'tests/source-eol/guards.cjs']];
const noArgs = new Set(['paper_history_mousedown_checks', 'paragraph_export_consumer_checks', 'paragraph_mouseup_checks']);
const needsOther = new Set(['code_quote_output_checks', 'compatibility_tex_checks', 'check_scripts']); // 需要舊版資料夾或本機 TeX
for (const name of readdirSync(join(ROOT, 'tests/legacy')).filter((n) => n.endsWith('_checks.cjs')).map((n) => n.slice(0, -4))) {
  if (needsOther.has(name) || jobs.some((j) => j[0] === name)) continue;
  jobs.push([name, `tests/${name}.cjs`, ...(noArgs.has(name) ? [] : ['src/scripts'])]);
}
const only = process.argv[2];
const queue = jobs.filter((j) => !only || j[0].includes(only));
let failed = 0, passed = 0;
await Promise.all(Array.from({ length: Math.max(2, cpus().length - 2) }, async () => {
  while (queue.length) {
    const [name, ...args] = queue.shift();
    const { code, out } = await new Promise((done) => {
      const child = spawn(process.execPath, args, { cwd: OUT });
      let out = '';
      child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => done({ code, out }));
    });
    if (code === 0) passed++; else { failed++; console.log(`失敗  ${name}\n${out.trim().split('\n').filter((l) => /Error|assert|failure|not found|undefined/i.test(l)).slice(0, only ? 30 : 3).join('\n').slice(0, only ? 4000 : 500)}`); }
  }
}));
console.log(`沿用 1.3.2 的測試：通過 ${passed}，失敗 ${failed}`);
process.exitCode = failed ? 1 : 0;
