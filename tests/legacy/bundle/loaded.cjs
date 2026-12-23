'use strict';
// Invoke from an isolated Electron test's did-finish-load handler, never from the app.
// Verifies the script V8 actually parsed, not merely a second fetch of the resource.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

module.exports = async function verifyLoaded(wc) {
  const url = new URL('/inline-scanner.js', wc.getURL()).href;
  assert.match(url, /^(ekdeta|typora):\/\/app\/inline-scanner\.js$/);
  const expected = fs.readFileSync(
    path.resolve(__dirname, '../../desktop/resources/default/inline-scanner.js'),
  );
  const meta = await wc.executeJavaScript(`(() => {
    const el = document.querySelector('script#ekdelta-inline');
    return {src: el.src, text: el.text.length, decoded: EKInlineSyntax.scan('[中😀](a)').tokens[0].label.value};
  })()`);
  assert.equal(meta.src, url);
  assert.equal(meta.text, 0);
  assert.equal(meta.decoded, '中😀');

  const parsed = [];
  const onMessage = (_, method, params) => {
    if (method === 'Debugger.scriptParsed' && params.url === url) parsed.push(params.scriptId);
  };
  wc.debugger.attach('1.3');
  wc.debugger.on('message', onMessage);
  try {
    await wc.debugger.sendCommand('Debugger.enable');
    assert.equal(parsed.length, 1);
    const { scriptSource } = await wc.debugger.sendCommand('Debugger.getScriptSource', {
      scriptId: parsed[0],
    });
    assert.deepEqual(Buffer.from(scriptSource), expected);
    console.log(
      'V8 SCRIPT',
      url,
      parsed.length,
      expected.length,
      createHash('sha256').update(expected).digest('hex'),
    );
  } finally {
    wc.debugger.removeListener('message', onMessage);
    wc.debugger.detach();
  }
};
