'use strict';
// Real store + protocol, fake only Electron registration and private userData.
// No build, browser or socket required. No scripts from these fixtures run.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const src = path.resolve(__dirname, '../../../desktop/src');
const scanner = 'inline-scanner.js';
const script = 'globalThis.EKInlineSyntax = {version: 2};';
const digest = s => crypto.createHash('sha256').update(s).digest('base64');
const tag = s => '<script id="ekdelta-inline" src="./inline-scanner.js" integrity="sha256-' +
  digest(s) + '"></script>';
const page = body => '<!doctype html><html><body id="menubar"><script>const APP_VERSION = "1.3.2";</script>' +
  body + '<!--' + ' '.repeat(210 * 1024) + '--></body></html>';
const bundled = page(tag(script));
const oldScript = script.replace('2', '1');
const old = page(tag(oldScript));

function fixture(scheme) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'version-pair-'));
  const user = path.join(tmp, 'profile');
  const versions = path.join(user, 'html');
  const factory = path.join(tmp, 'resources/default');
  const current = path.join(versions, 'current.json');
  const input = path.join(tmp, 'import.html');
  fs.mkdirSync(factory, { recursive: true });
  fs.mkdirSync(versions, { recursive: true });
  fs.writeFileSync(path.join(factory, 'app.html'), bundled);
  fs.writeFileSync(path.join(factory, scanner), script);
  fs.writeFileSync(path.join(versions, scanner), oldScript);
  function boot(io = fs) {
    let handler;
    const electron = {
      app: { getPath(key) { assert.equal(key, 'userData'); return user; } },
      protocol: { handle(name, fn) { assert.equal(name, scheme); handler = fn; } }
    };
    function load(name, extra = {}) {
      const filename = path.join(src, name + '.js');
      const deps = { fs: io, electron, ...extra };
      const real = createRequire(filename);
      const mod = { exports: {} };
      vm.compileFunction(fs.readFileSync(filename, 'utf8'), ['module', 'require', '__dirname'],
        { filename })(mod, id => Object.hasOwn(deps, id) ? deps[id] : real(id), path.join(tmp, 'src'));
      return mod.exports;
    }
    const store = load('store');
    const proto = load('protocol', { './store': store });
    proto.setScheme(scheme);
    store.seedDefaultHtml();
    proto.install();
    assert.equal(proto.indexUrl(), scheme + '://app/app.html');
    const get = (rel = '/app.html', method = 'GET') =>
      handler({ url: scheme + '://app' + rel, method, destination: rel.endsWith('.js') ? 'script' : 'document' });
    return { store, get };
  }
  return { tmp, user, versions, factory, current, input, boot };
}

async function staleProfile(f, missing, scheme) {
  const name = '1.3.2.html';
  const original = JSON.stringify({ file: name, importedAt: 'old' });
  fs.writeFileSync(f.current, original);
  fs.writeFileSync(path.join(f.versions, name), old);
  if (missing) fs.unlinkSync(path.join(f.factory, scanner));
  const { store, get } = f.boot();
  const served = await get().text();
  const js = get('/' + scanner);
  const body = await js.text();
  console.log(scheme, missing ? 'missing' : 'changed', 'old HTML:', served === old,
    'scanner:', js.status, 'old SRI matches:', digest(body) === digest(oldScript),
    'versions:', store.listVersions().length);
  assert.equal(fs.readFileSync(f.current, 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(f.versions, name), 'utf8'), old);
  assert.equal(store.getCurrentName(), name);
  assert(!served.includes('<script'), 'must show recovery before serving stale executable HTML');
  assert.match(served, /HTML 版本/);
  assert.match(served, missing ? /缺少/ : /不符/);
  assert.notEqual(body, oldScript);
  assert.equal(store.listVersions().length, missing ? 1 : 2);
}

(async () => {
  const failures = [];
  for (const scheme of ['ekdeta', 'typora']) {
    for (const missing of [false, true]) {
      const f = fixture(scheme);
      try { await staleProfile(f, missing, scheme); }
      catch (e) { failures.push(e); }
      finally { fs.rmSync(f.tmp, { recursive: true, force: true }); }
    }
  }
  for (const e of failures) console.error(e.message);
  assert.equal(failures.length, 0, 'stale profile failures');
})();
