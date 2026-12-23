'use strict';
// Run after build.py. The old scanner is read only from the versioned 1.3.2 tag.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const bundlePath = path.join(root, 'target/renderer/inline-scanner.js');
const bundle = fs.readFileSync(bundlePath, 'utf8');
const previous = execFileSync('git', ['show', 'v1.3.2-legacy:legacy-1.3.2/src/shared/inline-scanner.js'], {
  cwd: root,
  encoding: 'utf8',
});

function browser(script) {
  const context = vm.createContext({});
  vm.runInContext(script, context, { timeout: 2000 });
  const descriptor = Object.getOwnPropertyDescriptor(context, 'EKInlineSyntax');
  assert(descriptor && descriptor.configurable && !descriptor.enumerable && !descriptor.writable);
  assert.deepEqual(Object.getOwnPropertyNames(context), ['EKInlineSyntax']);
  assert(Object.isFrozen(context.EKInlineSyntax));
  return context.EKInlineSyntax;
}

const old = browser(previous);
const web = browser(bundle);
const common = require('../../src/shared/inline-scanner.js');
assert.equal(common, require(bundlePath));
assert.equal(globalThis.EKInlineSyntax, undefined);
const html = fs.readFileSync(path.join(root, 'EKdelta_v1.3.2.html'), 'utf8');
const tag = '<script id="ekdelta-inline">' + bundle + '</script>';
assert.equal(html.split(tag).length, 2);
const manifest = JSON.parse(html.match(/<script id="cp171-manifest"[^>]*>([^<]+)<\/script>/)[1]);
assert.deepEqual(
  manifest.modules.slice(0, 3).map((entry) => entry.file),
  ['src/scripts/00.js', 'target/renderer/inline-scanner.js', 'src/scripts/01.js'],
);
assert.equal(
  manifest.modules[1].sha256,
  require('node:crypto').createHash('sha256').update(bundle).digest('hex'),
);

const inputs = [
  '',
  '[中😀](<a 2.png> "圖")',
  '[![a](b.png)](c)',
  '[a `b`](u_(1))',
  '` 中文😀\r\nabc `',
  '\\[q\\] ＄$[math](url)$',
  '$$x$$ [[1,2]] [a](b c)',
  '<a href="x">[literal](url)</a> &copy; &#x1F600;',
  '\\`x`',
  '<!-- note -->',
];
let seed = 191;
const pieces = [
  'x',
  '文😀',
  '[',
  ']',
  '(',
  ')',
  '!',
  '<b>',
  '</b>',
  '`',
  '``',
  '\\',
  '$',
  ' ',
  '\r',
  '\n',
  '&copy;',
  '[a](b)',
];
for (let i = 0; i < 200; i++) {
  inputs.push(
    Array.from({ length: (i % 21) + 1 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return pieces[seed % pieces.length];
    }).join(''),
  );
}
function result(api, text, policy) {
  const plan = api.scan(text, policy);
  const spans = api.codeSpans(text, policy.code).map((info) => ({
    ...info,
    raw: Array.from({ length: info.text.length + 1 }, (_, i) => info.toRaw(i)),
    visible: Array.from({ length: text.length + 1 }, (_, i) => info.toVisible(i)),
  }));
  const fields = { label: text, destination: text, title: text };
  return JSON.stringify([
    plan,
    spans,
    api.decodeEntities(text),
    api.encodeLink(fields),
    api.encodeImage(fields),
  ]);
}
const policies = [
  {},
  { math: { dollar: true, legacy: true, display: true }, code: { lineEndings: 'space' } },
  { spaceDestination: true, code: { literalBody: true } },
  { links: false, protectedRanges: [{ start: 0, end: 1, barrier: true }] },
];
for (const api of [web, common]) {
  assert.deepEqual(Object.keys(api), Object.keys(old));
  assert.equal(api.version, old.version);
  assert.equal(api.codeSpanInfo, api.markdownCodeSpanInfo);
  assert.equal(api.codeSpans, api.markdownCodeSpans);
  const small = api.create({ limits: { maxSourceUnits: 3 } });
  assert.throws(
    () => small.codeSpanInfo('long'),
    (err) => err instanceof api.LimitError && err.code === 'input-limit',
  );
  for (const text of inputs) {
    for (const policy of policies) {
      assert.equal(result(api, text, policy), result(old, text, policy), JSON.stringify({ text, policy }));
    }
  }
}
console.log('v1.3.2 → browser + CommonJS: %d cases matched', inputs.length * policies.length * 2);
