'use strict';
// Optional Linux fixture for the original npm start. See README for the
// three main-process stand-ins. Never load this in an installed application.
if (process.versions.electron && process.type === 'browser') {
  const path = require('node:path'), fs = require('node:fs');
  const {HOME, TMPDIR, EKDELTA_USER_DATA, EKDELTA_EDIT_CASE} = process.env;
  if (!HOME || HOME !== TMPDIR || EKDELTA_USER_DATA !== path.join(HOME, 'user') ||
      fs.existsSync(EKDELTA_USER_DATA) || !['bold', 'table'].includes(EKDELTA_EDIT_CASE))
    throw Error('Need an explicit case and fresh private profile');
  const entry = path.resolve(__dirname, '../../desktop/src/main.js');
  const ext = require('node:module')._extensions, original = ext['.js'];
  ext['.js'] = function(m, file) {
    if (file !== entry) return original(m, file);
    ext['.js'] = original;
    const electron = require('electron');
    const {app, BrowserWindow, dialog} = electron;
    console.log('Electron', process.versions.electron, 'Chromium', process.versions.chrome,
                'fixture: single instance, skip onboarding, offscreen');
    app.requestSingleInstanceLock = () => true;
    const oldBox = dialog.showMessageBox;
    dialog.showMessageBox = (w, opts) => opts.message === '歡迎使用 EKdelta Desktop'
      ? Promise.resolve({response:1, checkboxChecked:false}) : oldBox(w, opts);
    const facade = Object.create(electron), load = m.require;
    Object.defineProperty(facade, 'BrowserWindow', {value:class extends BrowserWindow {
      constructor(opts) {
        super({...opts, webPreferences:{...opts.webPreferences, offscreen:true}});
      }
    }});
    m.require = function(name) { return name === 'electron' ? facade : load.call(this, name); };
    app.once('browser-window-created', (_event, w) => {
      w.webContents.once('did-finish-load', () => {
        exercise(w.webContents, path.join(HOME, 'fixture.md'), EKDELTA_EDIT_CASE === 'table')
          .then(() => app.exit(0), err => { console.error(err); app.exit(2); });
      });
    });
    return original(m, file);
  };
}

async function exercise(wc, file, table) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const js = src => wc.executeJavaScript(src, true);
  const cdp = (method, p={}) => wc.debugger.sendCommand(method, p);
  const mouse = async ([x,y]) => {
    for (const type of ['mousePressed','mouseReleased'])
      await cdp('Input.dispatchMouseEvent', {x,y,type,clickCount:1,button:'left'});
  };
  const press = async (key,code,n,modifiers=0) => {
    const args = {key,code,windowsVirtualKeyCode:n,nativeVirtualKeyCode:n,modifiers};
    if (key.length === 1 && !modifiers) args.text = key;
    await cdp('Input.dispatchKeyEvent', {type:'keyDown',...args});
    delete args.text;
    await cdp('Input.dispatchKeyEvent', {type:'keyUp',...args});
  };
  const initial = table ? '| A | B |\n| --- | --- |\n| C | D |' : 'A**bc**B';
  const wanted = table ? initial.replace('C','C`') : 'xy**c**B';
  require('node:fs').writeFileSync(file, initial, {flag:'wx'});
  await sleep(1600);
  console.log('loaded', wc.getURL());
  wc.debugger.attach('1.3');
  await cdp('Page.enable');
  await cdp('DOM.enable');
  await cdp('Page.setInterceptFileChooserDialog', {enabled:true});
  wc.debugger.on('message', async (_event,method,params) => {
    if (method === 'Page.fileChooserOpened')
      await cdp('DOM.setFileInputFiles', {backendNodeId:params.backendNodeId,files:[file]});
  });
  const menus = await js('__EKDETA_SHELL__.snapshot().menus');
  const opens = i => /開啟 Markdown|Open Markdown/.test(i.label);
  const menu = menus.find(m => m.items.some(opens)), item = menu.items.find(opens);
  await js('__EKDETA_SHELL__.run('+menu.index+','+item.index+')');
  await sleep(900);
  if (await js('activeFile().content') !== initial) throw Error('open did not match');
  await js("window.obs=[];for(const type of ['beforeinput','input'])document.addEventListener(type,e=>obs.push([e.type,e.data,e.isTrusted,getSelection().toString()]),{passive:true,capture:true})");
  if (table) {
    const cell = () => js("(()=>{const b=editor.querySelector('td').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()");
    await mouse(await cell());
    await sleep(150);
    await mouse(await cell());
    await press('End','End',35);
    await press('`','Backquote',192);
  } else {
    await mouse(await js("(()=>{const r=document.createRange();r.selectNodeContents(editor.querySelector('.md-p').firstChild);const b=r.getBoundingClientRect();return [b.left+1,b.y+b.height/2]})()"));
    await press('ArrowRight','ArrowRight',39,8);
    await press('ArrowRight','ArrowRight',39,8);
    await press('x','KeyX',88);
    await press('y','KeyY',89);
  }
  await press('/','Slash',191,2);
  await press('s','KeyS',83,2);
  const check = '[activeFile().content,JSON.parse(localStorage.ekdeta).files.find(x=>x.id===activeFile().id).content,settings.srcmode?srcview.value:serialize()]';
  const inputs = await js('obs'), saved = await js(check);
  console.log('EVENTS', inputs, 'SAVED', saved);
  if (!inputs.length || !inputs.every(e => e[2]) || (!table && inputs[0][3] !== 'Ab') ||
      !saved.every(x => x === wanted) || !await js('settings.srcmode')) throw Error('wrong input/save');
  wc.debugger.detach();
  const ready = new Promise(resolve => wc.once('did-finish-load', resolve));
  wc.reload();
  await ready;
  await sleep(800);
  const reload = await js(check);
  console.log('RELOAD', reload);
  if (!reload.every(x => x === wanted)) throw Error('wrong reload');
}
