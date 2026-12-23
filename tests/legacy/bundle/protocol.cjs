'use strict';
// Exercise the renderer request path without a user profile or a GUI.
// Stub only the Electron registration point and profile locations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'desktop/src/protocol.js');
const factory = path.join(root, 'desktop/resources/default');
const js = fs.readFileSync(path.join(factory, 'inline-scanner.js'));
const page = fs.readFileSync(path.join(factory, 'app.html'), 'utf8');
const hash = createHash('sha256').update(js).digest('base64');
assert(
  page.includes(`<script id="ekdelta-inline" src="./inline-scanner.js" integrity="sha256-${hash}"></script>`),
);
assert(!page.includes(js.toString()));
assert(require('../../desktop/package.json').build.files.includes('resources/default/inline-scanner.js'));
const localRequire = createRequire(source);
const app = { exports: {} };
let profile = 'absent-profile';
let handler;
function dependencies(id) {
  if (id === 'electron')
    return {
      protocol: {
        handle: (_, fn) => {
          handler = fn;
        },
      },
    };
  if (id === './store')
    return {
      currentHtmlPath: () => path.join(root, 'target', profile, '1.3.2.html'),
    };
  return localRequire(id);
}
const load = vm.compileFunction(fs.readFileSync(source, 'utf8'), ['module', 'require', '__dirname'], {
  filename: source,
});
load(app, dependencies, path.dirname(source));
async function verify(scheme) {
  const protocol = app.exports;
  protocol.setScheme(scheme);
  protocol.install();
  const base = protocol.indexUrl();
  const url = new URL('./inline-scanner.js', base).href;
  const response = handler({ url, method: 'GET' });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/javascript/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), js);
  const head = handler({ url, method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('content-length'), String(js.length));
  for (const bad of [
    '//other/inline-scanner.js',
    './not-the-scanner.js',
    './src/main.js',
    './inline-scanner.js.map',
  ]) {
    const denied = handler({ url: new URL(bad, base).href, method: 'GET' });
    assert.equal(denied.status, 404);
  }
  // Simulate a missing packaged resource with a same-name script in the profile.
  profile = 'renderer';
  assert(fs.existsSync(path.join(root, 'target', profile, 'inline-scanner.js')));
  const absent = { exports: {} };
  load(absent, dependencies, path.join(root, 'target', 'absent-factory', 'src'));
  absent.exports.setScheme(scheme);
  absent.exports.install();
  assert.equal(handler({ url, method: 'GET' }).status, 404);
  profile = 'absent-profile';
  console.log(scheme, 'fixed resource, headers, exact bytes, host and path controls passed');
}
verify('ekdeta')
  .then(() => verify('typora'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
