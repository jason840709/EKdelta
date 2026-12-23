// Optional headless test-only fixture. Never shipped or required by the app.
// Use only with a new isolated profile and a disposable staged resource tree.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const sha = b => require('node:crypto').createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, ms = 50000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(100);
  }
  throw Error('wait timed out: ' + fn);
}

const custom = [
  '```revtex-frontmatter', 'title: Ripple waves', 'author: Jae',
  'affiliation: River laboratory', 'bibliography: pond', '```', '',
  '```revtex-abstract', 'Surface wave transport.', '```', '',
  '# Results', '', 'Observed velocity $v=2$ [@water].', '',
  '![Panel of water](ripple.png)', ''
].join('\n');
const bib = '@article{water,author={Ira Pond},title={Still waters},journal={Lakes},year={2026},volume={1},pages={42}}';
function attach(colour, book, silent) {
  // The same #pdf-imgdir input and change event as a folder choice.
  const dt = new DataTransfer();
  if (colour) {
    const png = Uint8Array.from(atob(colour), ch => ch.charCodeAt(0));
    dt.items.add(new File([png], 'ripple.png', { type:'image/png', lastModified:1 }));
  }
  if (book) dt.items.add(new File([book], 'pond.bib', { lastModified:1 }));
  if (silent) {
    // External file replacement without any UI event or metadata change.
    for (const file of dt.files) pdfImgFiles.set(file.name,file);
    return;
  }
  const input = document.querySelector('#pdf-imgdir');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles:true }));
}

function drop(md,name = 'Ripple.md') {
  const dt = new DataTransfer();
  dt.items.add(new File([md], name, { type:'text/markdown' }));
  document.dispatchEvent(new DragEvent('drop', { dataTransfer:dt, bubbles:true, cancelable:true }));
}

async function exercise(wc) {
  const evaluate = s => wc.executeJavaScript(s, true);
  const apply = (fn, ...args) => evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const state = () => evaluate("__CP171__.need('orch').state()");
  const info = () => evaluate(`(()=>{
    const K=window.__CP171__, O=K.need('orch'), r=O.getLast();
    return { state:O.state(), note:document.querySelector('#cp171-rp-note')?.textContent,
      log:r?.compile?.log?.slice(-1500), events:K.logs().slice(-5).map(x=>x.msg) };
  })()`);
  const compile = async expected => {
    await evaluate("document.querySelector('#cp171-rp-compile').click()");
    await waitFor(async () => ['FRESH','ERROR'].includes(await state()));
    if (await state() !== expected) console.error(await info());
    assert.equal(await state(),expected);
  };
  const downloads = [];
  wc.session.on('will-download', (_e,item) => {
    const name = path.join(process.env.HOME,'download-' + downloads.length + '.pdf');
    item.setSavePath(name);
    downloads.push({name});
    const record = downloads.at(-1);
    item.once('done', (_,state) => { record.state = state; });
  });
  const download = async (colour, ref, selector) => {
    const i = downloads.length;
    const preview = await evaluate("document.querySelector('.ekd-pv-page').__ekdPage.page._transport.getData().then(bytes=>Array.from(bytes))");
    const {pixels,bytes} = await evaluate(`(()=>{
      const canvas=document.querySelector('.ekd-pv-page canvas');
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      let red=0, blue=0;
      for(let i=0; i<data.length; i+=4) {
        if(data[i]>200&&data[i+1]<40&&data[i+2]<40) red++;
        if(data[i+2]>200&&data[i+1]<40&&data[i]<40) blue++;
      }
      const bytes=__CP171__.need('orch').getLastGood().compile.pdf;
      document.querySelector('${selector || (i ? '#cp171-rp-pdf' : '.ekd-pv-dl')}').click();
      return {pixels:{red,blue},bytes:Array.from(bytes)};
    })()`);
    assert(pixels[colour] > 100,JSON.stringify(pixels));
    await waitFor(() => downloads[i]?.state, 5000);
    assert.equal(downloads[i].state, 'completed');
    const pdf = fs.readFileSync(downloads[i].name);
    assert.equal(sha(Buffer.from(bytes)),sha(pdf));
    assert(pdf.equals(Buffer.from(preview)), 'Downloaded file differs from PDF.js');
    assert.equal(pixels[colour === 'red' ? 'blue' : 'red'],0);
    const text = require('node:child_process').execFileSync('/usr/bin/pdftotext',['-','-'],{input:pdf, encoding:'utf8'});
    assert.match(text,/Ripple waves/);
    assert(text.includes(ref),text);
    assert(!text.includes('[?]'));
    console.log('canvas + download', pixels, pdf.length, sha(pdf));
  };
  const [blue, red] = ['iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAABx0lEQVR4AQG8AUP+AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/3KGPcTaCAUsAAAAASUVORK5CYII=','iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAABx0lEQVR4AQG8AUP+AP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAAAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAP8AAAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAD/AAAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA/wAA+5CPcVxLUZgAAAAASUVORK5CYII='];
  assert.equal(blue.length, red.length);
  await waitFor(() => evaluate('!!window.__EKDETA_SHELL__'));
  assert.equal(await evaluate('typeof window.ekdeltaJournal?.compile'),'function');
  await apply(drop,custom);
  await waitFor(() => evaluate("activeFile()?.name === 'Ripple.md'"));
  await apply(attach,blue,bib);
  await evaluate("__CP171__.setFlag('autoCompile',false); __CP171__.enterIntlMode()");
  await waitFor(() => evaluate("!!document.querySelector('#cp171-rp-compile')"));
  await compile('FRESH');
  await download('blue','Pond, Lakes');
  console.log('ready',(await info()).note);
  await apply(attach,red,bib.replace('Lakes','River'),true);
  await evaluate("document.querySelector('.ekd-pv-dl').click()");
  await waitFor(async () => (await state()) === 'DIRTY', 5000);
  assert.equal(downloads.length,1);
  await compile('FRESH');
  await download('red','Pond, River');
  await apply(attach,null,bib);
  await compile('ERROR');
  assert.match((await info()).log,/ripple\.png/);
  await apply(attach,blue,null);
  await compile('ERROR');
  assert.match((await info()).log,/pond\.bib/);
  await apply(attach,red,bib);
  const cls = path.resolve('resources/journal/linux-x64/tex/revtex4-2.cls');
  assert(cls.startsWith(path.resolve(process.env.JOURNAL_TEST_DIR) + path.sep));
  assert(!fs.existsSync(cls+'.test'));
  fs.renameSync(cls, cls+'.test');
  try {
    await compile('ERROR');
    assert.match((await info()).log,/revtex4-2\.cls/);
  } finally { fs.renameSync(cls+'.test',cls); }
  await evaluate("document.querySelector('#cp171-rp-compile').click()");
  await waitFor(async () => (await state()) === 'COMPILING');
  await waitFor(() => fs.readdirSync(process.env.TMPDIR).some(s => s.startsWith('ekdelta-journal-')),5000);
  await evaluate("document.querySelector('#cp171-rp-compile').click()");
  await sleep(800);
  assert.equal(await state(),'IDLE');
  assert(await evaluate("!__CP171__.need('orch').getLastGood() && document.querySelector('.ekd-pv-dl').disabled"));
  assert.equal(downloads.length,2);
  console.log('PASS: missing image, bibliography, class, stale download, cancellation');
  await evaluate("document.querySelector('#cp171-rp-auto').click()");
  await waitFor(async () => (await state()) === 'FRESH');
  assert.equal(downloads.length,2);
  assert(await evaluate("document.querySelector('.ekd-pv-page canvas').width>0"));
  console.log('PASS: auto-compile after cancellation', (await info()).note);
  await require('./imports.cjs')({apply,evaluate,waitFor,state,info,downloads,sha,attach,red,blue,bib,
    custom,drop,compile,download,sleep});
}

if (process.versions.electron && process.type === 'browser' && process.env.JOURNAL_TEST_DIR) {
  const ext = require('node:module')._extensions;
  const load = ext['.js'];
  ext['.js'] = function(m,f) {
    if (!f.endsWith('/desktop/src/main.js')) return load(m,f);
    ext['.js'] = load;
    const el = require('electron');
    const { app, BrowserWindow } = el;
    console.log('Electron under test',process.versions.electron);
    if (process.env.JOURNAL_TEST_OFFSCREEN === '1') {
      console.log('Offscreen fixture: single-instance lock stubbed, offscreen BrowserWindow');
      app.requestSingleInstanceLock = () => true;
      const facade = Object.create(el);
      Object.defineProperty(facade,'BrowserWindow',{ value:class extends BrowserWindow {
        constructor(opts) { super({...opts,webPreferences:{...opts.webPreferences,offscreen:true}}); }
      } });
      const req = m.require;
      m.require = function(name) { return name === 'electron' ? facade : req.call(this,name); };
    }
    app.once('browser-window-created', (_e,w) => {
      w.webContents.on('preload-error', (_,name,err) => console.error(name,err));
      w.webContents.once('did-finish-load', async () => {
        try { await exercise(w.webContents); app.exit(0); }
        catch (e) { console.error(e); app.exit(2); }
      });
    });
    return load(m,f);
  };
}
