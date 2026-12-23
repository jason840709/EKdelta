'use strict';
// Headless Electron 33 regression fixture only. Never packaged or loaded by the app itself.
if (process.type === 'browser' && process.versions.electron) {
  const ext = require('module')._extensions, load = ext['.js'];
  ext['.js'] = function (m,f) {
    if (!f.endsWith('/desktop/src/main.js')) return load(m,f);
    ext['.js'] = load;
    const el = require('electron');
    const {app, BrowserWindow, dialog, Menu} = el;
    const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
    const width = Number(process.env.SHOT_WIDTH), height = width === 1200 ? 800 : 900;
    const home = process.env.HOME;
    assert([1200,1440].includes(width));
    assert.equal(process.versions.electron,'33.4.11');
    assert.equal(path.resolve(process.env.EKDELTA_USER_DATA),path.join(home,'user'));
    assert(!fs.existsSync(process.env.EKDELTA_USER_DATA));
    console.log('Headless fixture',process.versions.electron,process.versions.chrome,width,height);
    // Fresh private profile owned by one process. Do not use on a real profile.
    app.requestSingleInstanceLock = () => { console.log('TEST ONLY: no AF_UNIX; single-instance lock stub'); return true; };
    const show = dialog.showMessageBox;
    dialog.showMessageBox = (w,q) => {
      if (q?.message !== '歡迎使用 EKdelta Desktop' || q.buttons?.[1] !== '先開始使用') return show(w,q);
      console.log('TEST ONLY: onboarding -> 先開始使用');
      return Promise.resolve({response:1, checkboxChecked:false});
    };
    const facade = Object.create(el), originalRequire = m.require;
    Object.defineProperty(facade,'BrowserWindow',{value: class extends BrowserWindow {
      constructor(opts) {
        super({...opts, width, height, webPreferences:{...opts.webPreferences, offscreen:true}});
      }
    }});
    m.require = function (name) { return name === 'electron' ? facade : originalRequire.call(this,name); };
    const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
    const scenes = [
      ['welcome','歡迎使用','markdown'],
      ['manual','使用說明','markdown'],
      ['notes','開發筆記','markdown'],
      ['twthesis','臺灣中文','twthesis','臺灣論文（中文）'],
      ['twthesisEn','臺灣英文','twthesis-en','臺灣論文（英文）'],
      ['revtex','國際期刊','international','國際期刊 REVTeX 4.2']
    ];
    // Independent of TB_CATALOG, order and overflow decisions.
    const defaults = ('paragraph bold italic underline strike mark code link image inlineMath ' +
      'quote ul ol task codeBlock mathBlock table hr clear').split(' ');

    let tools = defaults;
    async function readBar() {
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const bar=document.querySelector('#ty-toolbar'), host=bar.querySelector('.tb-items');
      const pop=bar.querySelector('.tb-overflow-pop'), row=bar.querySelector('.tb-row');
      const groups=el=>[...el.querySelectorAll('button')].filter(b=>b.offsetWidth);
      const id=b=>b.dataset.action || (b.matches('.cp173-color-main')?'color':'arrow');
      const line=groups(host), rect=host.getBoundingClientRect();
      const misses=[];
      for (const b of groups(bar)) {
        const r=b.getBoundingClientRect();
        const v=(host.contains(b)?host:pop.contains(b)?pop:row).getBoundingClientRect();
        if (r.left<v.left || r.right>v.right || r.top<v.top || r.bottom>v.bottom ||
            ![r.left+4,(r.left+r.right)/2,r.right-4].every(x=>
              document.elementFromPoint(x,r.top+r.height/2)?.closest('button')===b))
          misses.push(id(b));
      }
      const ys=line.map(b=>Math.round(b.getBoundingClientRect().top-rect.top));
      const rows=new Set(ys.map(y=>Math.round(y/5))).size;
      return {kind:activeFile().builtinKind, mode:window.__CP171__.isIntlMode()?'international':settings.cp170Mode,
        size:[innerWidth,innerHeight], zoom:settings.viewZoom, sidebar:settings.sidebar, fonts:document.fonts.status,
        host:[host.clientWidth,host.scrollWidth,host.scrollLeft], misses, rows, two:bar.classList.contains('tb-two'),
        buttons:line.map(id), other:groups(row).filter(b=>!host.contains(b)).map(id),
        open:!pop.hidden, pop:groups(pop).map(id), selected:getSelection().toString()};
    }

    // Choose real visible glyphs. Never modify the range or give the toolbar a synthetic layout.
    function textRange(text) {
      const t=document.createTreeWalker(document.querySelector('#editor'), NodeFilter.SHOW_TEXT);
      for (let n;n=t.nextNode();) {
        const start=n.data.indexOf(text);
        if (start<0) continue;
        const r=new Range();
        r.setStart(n,start); r.setEnd(n,start+text.length);
        const b=r.getBoundingClientRect(), y=Math.round(b.y+b.height/2);
        if (b.width>15 && n.parentElement.contains(document.elementFromPoint(b.left+3,y)))
          return [{x:Math.ceil(b.left+1),y},{x:Math.floor(b.right-1),y}];
      }
      throw Error('No visible text: '+text);
    }
    async function capture(w) {
      const wc=w.webContents, js=s=>wc.executeJavaScript(s);
      assert.equal(wc.getURL(),'ekdeta://app/app.html');
      assert.equal(wc.getZoomFactor(),1);
      // Electron 33 sendInputEvent(mouseMove) leaves pointerType empty offscreen.
      // Use the actual renderer mouse input route for pointerType=mouse.
      const cd=wc.debugger;
      cd.attach('1.3');
      const event=(type,p,down=false)=>cd.sendCommand('Input.dispatchMouseEvent',
        {type,...p,button:down||type==='mouseReleased'?'left':'none',buttons:down?1:0,clickCount:type==='mouseMoved'?0:1});
      const move=p=>event('mouseMoved',p);
      async function escape() {
        for (const type of ['rawKeyDown','keyUp'])
          await cd.sendCommand('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await wait(320);
      }
      const point=(sel,i=0)=>js(`(()=>{
        const b=document.querySelectorAll(${JSON.stringify(sel)})[${i}], r=b.getBoundingClientRect();
        const x=Math.round(r.x+r.width/2), y=Math.round(r.y+r.height/2);
        if (!r.width || !b.contains(document.elementFromPoint(x,y))) throw Error('unreachable '+b.outerHTML.slice(0,120));
        return {x,y};
      })()`);
      async function press(a,b=a){
        await move(a); await event('mousePressed',a,true);
        if (b!==a) await event('mouseMoved',b,true);
        await event('mouseReleased',b); await wait(220);
      }
      async function menu(section,label){
        const entries=Menu.getApplicationMenu().items.find(m=>m.label===section).submenu.items;
        const item=entries.find(m=>m.label.replace(/^✓ /,'')===label);
        assert(item?.enabled,label+' / '+entries.map(m=>m.label));
        item.click(item,w); await wait(350);
      }
      const size=x=>[x,x===1200?800:900];
      const other=width===1200?1440:1200;
      let checks=0, hovers=0;
      async function inspect(stage,expected) {
        const s=await js('('+readBar+')()');
        console.log('CHECK',stage,s.kind,s.size[0],s.host.join('/'),s.rows,s.buttons.length,s.pop.length,s.selected);
        assert.deepEqual(s.misses,[],stage+' '+JSON.stringify(s));
        assert.deepEqual(s.host,[s.host[0],s.host[0],0]);
        assert.equal(s.fonts,'loaded');
        for (const key of Object.keys(expected)) assert.deepEqual(s[key],expected[key],stage+' '+key);
        const extra=['undo','redo','mi-open'];
        if (!s.mode.startsWith('twthesis')) extra.push('pt-rev');
        if (s.mode!=='international') extra.push('pt-twthesis');
        assert.deepEqual(s.other,extra);
        assert.deepEqual(s.buttons.slice(0,3),['paragraph','color','arrow']);
        assert.equal(s.rows,s.two?2:1);
        const more=s.buttons.includes('more');
        if (more) {
          assert.equal(s.rows,2);
          assert.equal(s.buttons.at(-1),'more');
        }
        const direct=s.buttons.filter(x=>!['more','color','arrow'].includes(x));
        assert.deepEqual(direct,tools.slice(0,direct.length));
        assert.equal(more,direct.length<tools.length);
        if (s.open) assert.deepEqual(s.pop,[...tools.slice(direct.length),'customize']);
        else assert.deepEqual(s.pop,[]);
        checks++;
        return more;
      }
      async function check(stage,expected,overflow){
        const more=await inspect(stage,{...expected,open:false});
        if (overflow!==undefined) assert.equal(more,overflow,stage+' overflow');
        if (!more) return;
        await move(await point('.tb-overflow-btn')); await wait(250);
        await inspect('hover',{...expected,open:true});
        await move(await point('.tb-overflow-pop [data-action=clear]')); await wait(300);
        await inspect('inside',{...expected,open:true});
        await move({x:10,y:16}); await wait(300);
        await inspect('leave',{...expected,open:false});
        hovers++;
      }
      await wait(1200);
      for (const [i,[kind,name,mode,label]] of scenes.entries()) {
        if (i) {
          await press(await point('.file-item.builtin',i));
          await wait(400);
          if (label) await menu('模式',label);
          await wait(1000);
        }
        const split=mode==='international';
        const first={kind,mode,size:size(width),sidebar:true,rows:split||width===1200?2:1,zoom:100};
        await check('initial',first,split);
        await press(await point('#btn-sidebar')); await wait(280);
        await check('closed',{...first,sidebar:false,rows:split?2:1});
        await press(await point('#btn-sidebar')); await wait(280);
        await check('restored',first,split);
        await menu('顯示','格式工具列');
        assert.equal(await js("document.querySelector('#ty-toolbar').offsetHeight"),0);
        await menu('顯示','格式工具列');
        await check('show',first,split);
        await menu('顯示','放大頁面');
        await check('zoom',{...first,zoom:110},split);
        await menu('顯示','縮小頁面');
        await check('reset',first,split);
        const selected=['Mar','本手冊','本文件','國立中','Mas','sch'][i];
        await press(...await js('('+textRange+')('+JSON.stringify(selected)+')'));
        await move(await point('.tb-items [data-action=bold]')); await wait(120);
        assert.equal(await js("document.querySelector('#ty-tbtip').innerText"),'粗體');
        await check('selection',{...first,selected},split);
        w.setContentSize(...size(other)); await wait(400);
        await check('resize',{...first,size:size(other),rows:split||other===1200?2:1,selected},split);
        w.setContentSize(...size(width)); await wait(400);
        await check('return',{...first,selected},split);
        if (!i) {
          const old=await js('serialize()'), bold=old.replace('支援 Markdown','支援 **Mar**kdown');
          assert.notEqual(bold,old);
          for (const [action,target] of [['bold',bold],['clear',old],['undo',bold],['redo',old]]) {
            await press(await point('#ty-toolbar [data-action='+action+']'));
            assert.equal(await js('serialize()'),target,action);
            if (action==='bold'||action==='clear') assert.equal(await js('getSelection().toString()'),selected);
          }
        }
        if (split) {
          const grip=()=>js("({x:document.querySelector('#cp171-split-grip').getBoundingClientRect().left+2,y:300})");
          const orig=await grip();
          for (const [x,more] of [[650,true],[890,false],[orig.x-2,true]]) {
            await press(await grip(),{x,y:300});
            assert.equal((await grip()).x,x+2);
            await check('grip'+x,{...first,selected},more);
          }
          await move(await point('.tb-overflow-btn')); await wait(250);
          await inspect('beforeEscape',{...first,selected,open:true});
          await escape();
          await inspect('escape',{...first,open:false});
          for (const reset of [false,true]) {
            await move({x:5,y:5});
            await move(await point('.tb-overflow-btn')); await wait(250);
            await press(await point('.tb-overflow-pop [data-action=customize]'));
            await press(await point(reset?'#tb-custom-reset':'[data-tb-custom=hr]'));
            tools=reset?defaults:defaults.filter(x=>x!=='hr');
            assert.deepEqual(await js('settings.toolbarItems'),tools);
            await escape();
            await check(reset?'default':'custom',first,true);
          }
        }
      }
      cd.detach();
      console.log('PASS',width,'checks',checks,'hover cycles',hovers);
    }
    app.once('browser-window-created',(_e,w)=>w.webContents.once('did-finish-load',()=>{
      capture(w).then(()=>app.exit(0),e=>{ console.error(e); app.exit(1); });
    }));
    return load(m,f);
  };
}
