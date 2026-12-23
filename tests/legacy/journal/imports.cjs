// Desktop only. The fixture supplies a FileList or an OPFS handle, not the
// selected file's bytes to the compiler. Do not use the user's filesystem.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const buttons = ['#cp171-rp-pdf','.ekd-pv-dl'];

async function openOPFS(){
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('journal-test', {create:true});
  const pick = window.showDirectoryPicker;
  try {
    window.showDirectoryPicker = async () => dir;
    if (!await pickImgDir() || imgDirHandle !== dir) throw Error('OPFS picker failed');
  } finally { window.showDirectoryPicker = pick; }
}

// Recreate 核02-03. A: red/Lakes -> blue/Lakes after reading red.
// B: red/River before click -> blue/River -> blue/Lakes; red/Lakes never
// coexists while the user waits. Preserve the bytes returned by every read.
async function interleave(dir, red, blue, bib, selector, before){
  const O = window.__CP171__.need('orch');
  const read = Blob.prototype.arrayBuffer;
  const image = 'ripple.png', book = 'pond.bib';
  const png = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const trace = [];
  async function put(name,data){
    const next = new File([data],name,{lastModified:1});
    if (!dir) {
      pdfImgFiles.set(name,next);
    } else {
      const h = await imgDirHandle.getFileHandle(name,{create:true});
      const w = await h.createWritable();
      await w.write(next); await w.close();
      const got = new Uint8Array(await read.call(await h.getFile()));
      const want = new Uint8Array(await read.call(next));
      if (got.length !== want.length || !got.every((x,i) => x === want[i])) throw Error('write mismatch');
    }
    trace.push('write:' + name);
  }
  if (!selector) {
    await put(image,png(red)); await put(book,bib);
    return;
  }
  let moved = false, failure = '';
  try {
    if (before) await put(book,bib.replace('Lakes','River'));
    Blob.prototype.arrayBuffer = async function(){
      const b = await read.call(this);
      if (this.name) trace.push('read:' + this.name);
      if (!moved && this.name === image) {
        moved = true;
        try {
          await put(image,png(blue));
          if (before) await put(book,bib);
        } catch (e) { failure = e.message; throw e; }
      }
      return b;
    };
    trace.push(O.state());
    document.querySelector(selector).click();
    await new Promise(r => setTimeout(r,500));
    if (failure) throw Error(failure);
    // A guarded source can be rejected before either read.
    trace.push(O.state());
    return { trace, fresh:!!O.getLastGood(), disabled:
      document.querySelector('#cp171-rp-pdf').disabled && document.querySelector('.ekd-pv-dl').disabled };
  } finally { Blob.prototype.arrayBuffer = read; }
}

async function regressions({apply,evaluate,waitFor,state,info,downloads,sha,attach,red,blue,bib}) {
  const start = downloads.length;
  // Disable auto-compile and pause the normal 400 ms poll so no unrelated
  // reads trigger the interleaving. Drive both original buttons directly.
  await evaluate("document.querySelector('#cp171-rp-auto').click(); __CP171__.need('orch').stop()");
  const failures = [];
  try {
    for (const dir of [false,true]) {
      if (dir) await apply(openOPFS);
      for (const selector of buttons) for (const before of [false,true]) {
        if (dir) await apply(interleave,true,red,blue,bib);
        else await apply(attach,red,bib);
        await evaluate("document.querySelector('#cp171-rp-compile').click()");
        await waitFor(async () => ['FRESH','ERROR'].includes(await state()));
        const setup = await info();
        const idx = downloads.length;
        const t = await apply(interleave,dir,red,blue,bib,selector,before);
        if (downloads[idx]) await waitFor(() => downloads[idx].state,5000);
        const saved = downloads[idx];
        const tag = [dir?'OPFS':'File',selector,before?'B':'A'].join(' ');
        console.log(tag,t.trace.join(' '),saved?.state || 'none',
          saved?.state === 'completed' ? sha(fs.readFileSync(saved.name)) : '');
        if (idx !== downloads.length || t.fresh || !t.disabled ||
            (dir ? setup.state !== 'ERROR' || !/選擇 PDF 圖片資料夾/.test(setup.log)
                 : setup.state !== 'FRESH' || t.trace.at(-1) !== 'DIRTY' || (!before && !t.trace.includes('write:ripple.png'))))
          failures.push({tag,t,setup});
      }
    }
  } finally { await evaluate("__CP171__.need('orch').start()"); }
  assert.equal(downloads.length,start,'An obsolete red/Lakes file was downloaded');
  assert.deepEqual(failures,[]);
  console.log('PASS: both controls, both interleavings; OPFS refused before compilation');
}

module.exports = async function run(fixture){
  await regressions(fixture);
  await recover(fixture);
};

async function recover({apply,evaluate,waitFor,state,info,downloads,attach,red,blue,bib,
                        custom,drop,compile,download,sleep}){
  const initial = downloads.length;
  const river = bib.replace('Lakes','River');
  const stop = () => evaluate("__CP171__.need('orch').stop()");
  const resume = () => evaluate("__CP171__.need('orch').start()");
  const blocked = async (selector,expected='DIRTY') => {
    const count = downloads.length;
    await evaluate("document.querySelector('" + selector + "').click()");
    await waitFor(async () => await state() === expected,5000);
    await sleep(250);
    assert.equal(downloads.length,count);
    assert(await evaluate("!__CP171__.need('orch').getLastGood() && document.querySelector('.ekd-pv-dl').disabled && document.querySelector('#cp171-rp-pdf').disabled"));
  };

  // Directory is still linked and contains red/River. A new explicit FileList
  // selects blue/Lakes; neither component may come from the directory.
  await apply(attach,blue,bib);
  await compile('FRESH');
  assert.match((await info()).note,/固定匯入版|Imported files/);
  await download('blue','Pond, Lakes',buttons[0]);
  await apply(attach,red,null,true);
  await blocked(buttons[1]);
  await compile('FRESH');
  await download('red','Pond, Lakes',buttons[1]);
  await apply(attach,null,river,true);
  await blocked(buttons[0]);
  await compile('FRESH');
  await download('red','Pond, River',buttons[0]);
  await apply(attach,blue,bib,true);
  await blocked(buttons[1]);
  await compile('FRESH');
  await download('blue','Pond, Lakes',buttons[1]);
  assert.equal(downloads.length,initial+4);
  console.log('PASS: explicit import over OPFS, image then book then both reversed');

  await stop();
  try {
    // Change one File after the image or the book has been read during the
    // import itself. A retired import must never reach IPC.
    for (const name of ['ripple.png','pond.bib']) {
      await apply(attach,blue,bib);
      const crossed = await apply(async (trigger,river) => {
        const K = __CP171__, read = Blob.prototype.arrayBuffer;
        let starts = 0, replaced = false;
        const unsubscribe = K.on('engine:start',() => ++starts);
        try {
          Blob.prototype.arrayBuffer = async function(){
            const data = await read.call(this);
            if (!replaced && this.name === trigger) {
              replaced = true;
              pdfImgFiles.set('pond.bib',new File([river],'pond.bib',{lastModified:1}));
            }
            return data;
          };
          await K.need('orch').compile();
          return {starts,replaced};
        } finally { unsubscribe(); Blob.prototype.arrayBuffer = read; }
      },name,river);
      assert.deepEqual(crossed,{starts:0,replaced:true});
      assert.match((await info()).log,/附件已變更/);
      await blocked(buttons[0],'ERROR');
    }
    console.log('PASS: replacements during import do not start the engine');
    await apply(attach,blue,bib);
    await compile('FRESH');

    // Reject a read failure even though the File object still has its old name and size.
    await evaluate(`window.realRead = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = async function(){
        if (this.name === 'pond.bib') throw new DOMException('fixture','NotReadableError');
        return realRead.call(this);
      }; true`);
    try {
      await blocked(buttons[0]);
      await compile('ERROR');
      assert.match((await info()).log,/pond\.bib/);
    } finally { await evaluate("Blob.prototype.arrayBuffer=realRead; delete window.realRead"); }
    await compile('FRESH');

    // Switch the map after the async byte check says yes but before the
    // scheduler can resume. Same entries, same File objects, different owner.
    await evaluate(`(() => {
      const e = __CP171__.need('engine'), verify = e.assetsCurrent;
      e.assetsCurrent = async r => {
        e.assetsCurrent = verify;
        const ok = await verify(r);
        if (ok) pdfImgFiles = new Map(pdfImgFiles);
        return ok;
      };
    })()`);
    await blocked(buttons[1]);
    await compile('ERROR');
    assert.match((await info()).log,/選擇 PDF 圖片資料夾/);
    console.log('PASS: read failure and late map replacement');

    // Hold a real successful result at the scheduler boundary. Release it
    // only after the next job has published and downloaded a different PDF.
    await apply(attach,blue,bib);
    await evaluate(`(() => {
      const K = __CP171__, e = K.need('engine'), run = e.compileMarkdown;
      window.late = {published:0};
      late.unsubscribe = K.on('orch:result', r => { if (r.ok) ++late.published; });
      e.compileMarkdown = async (...args) => {
        e.compileMarkdown = run;
        const result = await run(...args);
        if (!result?.compile?.ok) throw Error('expected real success');
        late.size = result.compile.pdf.length;
        await new Promise(done => {late.release = done;});
        return result;
      };
      late.request = K.need('orch').compile();
    })()`);
    await waitFor(() => evaluate('!!late.release'));
    assert.equal(await state(),'COMPILING');
    await evaluate("document.querySelector('#cp171-rp-compile').click()");
    await blocked(buttons[0],'IDLE');
    await apply(attach,red,river);
    await compile('FRESH');
    await download('red','Pond, River',buttons[1]);
    const late = await evaluate(`(async () => {
      late.release(); await late.request;
      late.unsubscribe();
      return [late.published, late.size, __CP171__.need('orch').getLastGood().compile.pdf.length];
    })()`);
    assert.equal(late[0],1);
    assert.notEqual(late[1],late[2]);
    await download('red','Pond, River',buttons[0]);
    assert.equal(downloads.length,initial+6);
    console.log('PASS: delayed cancelled success; current PDF before and after release',late);

    // Loss of a single File identity during publication must not produce a
    // new FRESH result. The bytes and metadata are unchanged.
    await evaluate(`(() => {
      const e = __CP171__.need('engine'), verify = e.assetsCurrent;
      e.assetsCurrent = async r => {
        e.assetsCurrent = verify;
        const ok = await verify(r);
        const f = pdfImgFiles.get('pond.bib');
        if (ok) pdfImgFiles.set(f.name,new File([f],f.name,{lastModified:f.lastModified}));
        return ok;
      };
    })()`);
    await compile('ERROR');
    assert.match((await info()).log,/附件已變更/);
    await blocked(buttons[1],'ERROR');
    console.log('PASS: identity-only change immediately before publication');
  } finally { await resume(); }

  const embedded = custom.replace('bibliography: pond\n','')
    .replace('ripple.png','data:image/png;base64,' + blue)
    + ['', '```revtex-bibliography', 'water: I. Pond, Inland Waters (2026).', '```', ''].join('\n');
  await apply(drop,embedded,'Embedded.md');
  await waitFor(() => evaluate("activeFile()?.name === 'Embedded.md'"));
  await evaluate("if (!__CP171__.active()) __CP171__.enterIntlMode()");
  await waitFor(() => evaluate("!!document.querySelector('#cp171-rp-compile')"));
  await compile('FRESH');
  await download('blue','Inland Waters',buttons[0]);
  await download('blue','Inland Waters',buttons[1]);
  assert.equal(downloads.length,initial+8);
  console.log('PASS: embedded image and inline bibliography, both controls');
}
