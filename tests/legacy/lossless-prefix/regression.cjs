'use strict';
// Run from the repository: node tests/lossless-prefix/regression.cjs
// Optional first argument: another unmodified app directory for comparison.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const app = path.resolve(process.argv[2] || path.join(__dirname, '../..'));
const source = fs.readFileSync(path.join(app, 'src/scripts/01.js'), 'utf8');
const scanner = require(path.join(app, 'src/shared/inline-scanner.js'));
function section(first, last) {
  const a = source.indexOf(first);
  const b = source.indexOf(last, a + first.length);
  assert(a >= 0 && b > a, 'missing section: ' + first);
  return source.slice(a, b);
}

// Exercise the production document, source bridge and transactions, not the UI.
// Only the active file and textarea state are fixtures.
const env = vm.createContext({
  window: {}, files: [], settings: {srcmode: true}, srcview: {value: ''},
  activeId: null, EKInlineSyntax: scanner, clearTimeout
});
vm.runInContext(section('const activeFile =', '/* CP100B_UNDO_TXN_END */'), env);
vm.runInContext(section('function markdownCodeSpans(', 'function markdownDirectTokens('), env);
const api = env.window.__CP98_LOSSLESS_CORE__;
const tx = env.window.__CP100_TXN_CORE__;
const rich = '中文 **強調** [正文](note.md)';
const plan = env.markdownInlineSyntax(rich);
assert(!plan.fallback && plan.tokens.some(t => t.kind === 'link'));
assert(api.create(rich).nodes[0].inline.some(t => t.type === 'strong'));

let checks = 0;
const bom = '\uFEFF';
function bytes(actual, expected, stage) {
  assert.equal(actual, expected, stage + ': ' + Buffer.from(actual).toString('hex') +
    ' != ' + Buffer.from(expected).toString('hex'));
  checks++;
}
function cycle(header, body, view) {
  const raw = header + body;
  const file = {id: String(env.files.length), content: raw};
  env.files.push(file);
  env.activeId = file.id;
  const doc = api.create(raw);
  bytes(doc.getNormalizedText(), view, 'project file');
  doc.syncNormalized(view);
  bytes(doc.serialize(), raw, 'unchanged model');
  assert.equal(doc.revision, 0);
  function sync(text, expected) {
    env.srcview.value = text;
    bytes(api.sync(), expected, 'source flush');
    bytes(file.content, expected, 'file');
    bytes(api.activeNormalized(), text, 'editor body');
    bytes(env.losslessProjectForMount(text, 'mountDoc'), text, 'remount body');
    bytes(api.activeSource(), expected, 'remounted bytes');
    assert(env.losslessActiveDoc().validate().ok);
  }
  bytes(env.losslessProjectForMount(raw, 'mountDoc'), view, 'open');
  sync(view, raw);
  for (const prefix of ['a', bom]) {
    const edited = header + prefix + body;
    sync(prefix + view, edited);
    const change = tx.log(file.id).at(-1);
    assert(change);
    tx.apply(doc, change);
    bytes(doc.serialize(), edited, 'apply');
    tx.apply(doc, tx.invert(change));
    bytes(doc.serialize(), raw, 'undo');
    sync(view, raw);
  }
  sync(view + 'y', raw + 'y');
  bytes(api.create(file.content).getNormalizedText(), view + 'y', 'reopen');
}
cycle('', '', '');
cycle(bom, '', '');
for (let n = 0; n <= 3; n++) {
  const header = n ? bom : '';
  const lead = bom.repeat(Math.max(0, n - 1));
  for (const s of ['x', '中', 'x' + bom + '文']) cycle(header, lead + s, lead + s);
  cycle(header, lead + rich + '\r\n𠮷e\u0301\r中\n末', lead + rich + '\n𠮷e\u0301\n中\n末');
}
// Explicit ranges disambiguate identical visible newlines; a whole-string
// source flush alone cannot express which of these two deletions was intended.
for (const [a, b] of [['\r\n', '\n'], ['\n', '\r\n']]) {
  for (const start of [1, 2]) {
    const doc = api.create('A' + a + b + 'B');
    doc.replaceNormalizedRange(start, start + 1, '');
    bytes(doc.serialize(), 'A' + (start === 1 ? b : a) + 'B', 'explicit newline range');
  }
}
console.log('Lossless prefix: ' + checks + ' checks; inline scanner, document and source bridge.');
