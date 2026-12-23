// Deterministic reordering at the IPC boundary; the engine, emitter, parser and
// scheduler are the real ones. The PDF canvas is tested separately in Electron.
'use strict';
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {loadSharedInline} = require('../shared_inline_loader.cjs');
const src = path.resolve(__dirname, '../../src/scripts');
const pending = [], shown = [], results = [];
let body = 'First', count = 0;
const no = () => {};
const ctx = vm.createContext({
  console, TextEncoder, Uint8Array, setInterval:no, clearInterval:no,
  setTimeout, clearTimeout, URL, activeId:'original', composing:false,
  settings:{ cp171:{ enabled:true, autoCompile:false, splitOpen:true } },
  losslessActiveNormalized:() => body,
  window:{ addEventListener:no, ekdeltaJournal:{
    compile: () => new Promise(done => pending.push(done)), cancel:() => ++count
  }}
});
loadSharedInline(src,ctx);
for (const f of ['15','17','18','19','21'])
  vm.runInContext(fs.readFileSync(path.join(src,f+'.js'),'utf8'),ctx,{filename:f+'.js'});
const K = ctx.window.__CP171__;
K.register('split',{ showJournal: async r => { shown.push(r.md); return true; } });
K.on('orch:result', r => results.push(r.md));
const O = K.need('orch'), E = K.need('engine');
const next = () => new Promise(r=>setImmediate(r));
const success = () => pending.shift()({ok:true,pdf:new Uint8Array([1])});
async function start() {
  const done = O.compile();
  await next();
  assert.equal(O.state(),'COMPILING');
  assert(E.busy());
  return {done};
}
async function suite() {
  const first = await start();
  E.cancel();
  body='Second';
  const second = await start();
  success(); await first.done;
  assert(E.busy()); assert.equal(O.state(),'COMPILING');
  assert.deepEqual(results,[]);
  success(); await second.done;
  assert.deepEqual(shown,['Second']);
  assert.deepEqual(results,['Second']);
  assert(await O.confirmed());
  ctx.activeId='same text, another file';
  assert.equal(await O.confirmed(),null);
  const third = await start();
  body='Changed while running';
  success(); await third.done;
  assert.equal(O.getLastGood(),null);
  assert.deepEqual(shown,['Second']);
  const fourth = await start();
  ctx.settings.revtexJournal='pra';
  success(); await fourth.done;
  assert.equal(O.getLastGood(),null);
  const fifth = await start();
  K.setFlag('splitOpen',false);
  success(); await fifth.done;
  assert.equal(O.getLastGood(),null);
  assert.deepEqual(results,['Second']);
  assert.deepEqual(shown,['Second']);
  assert.equal(count,2);
  console.log('PASS: late completion, replacement ownership, file switch, edits, profile change, closing panel');
}
// No real directory or chooser in this test. Model an observed link/unlink
// pair without a second import. Ending at the initial handles is not permission
// to resurrect the old FileList, even when no download was attempted in between.
async function folderRoundtrip() {
  const {File} = require('node:buffer');
  const file = new File(['fixture'],'chart.png');
  const picker = new EventTarget();
  picker.files = [file];
  let jobs = 0;
  const ctx = vm.createContext({
    console, TextEncoder, Uint8Array, setInterval:no, clearInterval:no,
    setTimeout, clearTimeout, URL, activeId:'source', composing:false, File,
    settings:{ cp171:{enabled:true, autoCompile:false, splitOpen:true} },
    losslessActiveNormalized:() => '![Chart](chart.png)',
    pdfImgFiles:new Map([[file.name,file]]), dirHandle:null,
    window:{ addEventListener:no, ekdeltaJournal:{
      compile:async () => { ++jobs; return {ok:true,pdf:new Uint8Array([1])}; }, cancel:no
    }}
  });
  loadSharedInline(src,ctx);
  for (const f of ['15','17','18','19','21']) {
    if (f === '19') ctx.document = {
      addEventListener:no, getElementById:id => id === 'pdf-imgdir' ? picker : null
    };
    vm.runInContext(fs.readFileSync(path.join(src,f+'.js'),'utf8'),ctx,{filename:f+'.js'});
  }
  const K = ctx.window.__CP171__, O = K.need('orch');
  K.register('split',{ showJournal:async () => true });
  picker.dispatchEvent(new Event('change'));
  await O.compile();
  assert.equal(O.state(),'FRESH');
  ctx.dirHandle = {}; O.touch();
  assert.equal(O.state(),'DIRTY');
  ctx.dirHandle = null; O.touch();
  await O.compile();
  assert.equal(O.state(),'ERROR','Unlinking resurrected an earlier FileList');
  assert.equal(jobs,1);
  picker.dispatchEvent(new Event('change'));
  await O.compile();
  assert.equal(O.state(),'FRESH');
  assert.equal(jobs,2);
  console.log('PASS: link/unlink requires a new explicit import');
}
suite().then(folderRoundtrip).catch(e=>{console.error(e);process.exitCode=1;});
