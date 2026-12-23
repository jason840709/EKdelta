'use strict';
// Test-only Electron harness, adapted from ../electron.cjs. Never use a real profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (process.type === 'browser' && process.versions.electron) {
  const ext = require('module')._extensions, load = ext['.js'];
  ext['.js'] = function (m,f) {
    if (!f.endsWith('/desktop/src/main.js')) return load(m,f);
    ext['.js'] = load;
    const el = require('electron'), {app, BrowserWindow, dialog} = el;
    assert.equal(process.versions.electron,'33.4.11');
    assert.equal(process.env.EKDELTA_USER_DATA,path.join(process.env.HOME,'user'));
    assert(!fs.existsSync(process.env.EKDELTA_USER_DATA));
    console.log('TEST ONLY: offscreen 1200x800, single-instance lock stub, onboarding skipped');
    app.requestSingleInstanceLock = () => true;
    const show = dialog.showMessageBox;
    dialog.showMessageBox = (w,q) => q?.message === '歡迎使用 EKdelta Desktop' && q.buttons?.[1] === '先開始使用'
      ? Promise.resolve({response:1, checkboxChecked:false}) : show(w,q);
    const facade = Object.create(el), originalRequire = m.require;
    Object.defineProperty(facade,'BrowserWindow',{value: class extends BrowserWindow {
      constructor(opts) {
        super({...opts,width:1200,height:800,webPreferences:{...opts.webPreferences,offscreen:true}});
      }
    }});
    m.require = function (name) { return name === 'electron' ? facade : originalRequire.call(this,name); };
    app.once('browser-window-created',(_e,w)=>w.webContents.once('did-finish-load',()=>{
      test(w,el.Menu).then(()=>app.exit(0),e=>{ console.error(e); app.exit(1); });
    }));
    return load(m,f);
  };
}

// These functions run in the renderer. Measure painted boxes; never set layout or selection.
function selectionPoints(){
  const tree=document.createTreeWalker(document.querySelector('#editor'),NodeFilter.SHOW_TEXT);
  for(let n;n=tree.nextNode();){
    const at=n.data.indexOf('sch');
    if(at<0) continue;
    const range=new Range();
    range.setStart(n,at); range.setEnd(n,at+3);
    const r=range.getBoundingClientRect(), y=Math.round(r.y+r.height/2);
    if(r.width>15 && n.parentElement.contains(document.elementFromPoint(r.x+3,y)))
      return [{x:Math.ceil(r.left+1),y},{x:Math.floor(r.right-1),y}];
  }
  throw Error('No visible sch');
}
function point(sel,i){
  const el=document.querySelectorAll(sel)[i], r=el.getBoundingClientRect();
  const x=Math.round(r.left+(el.id==='cp171-split-grip'?2:r.width/2)), y=Math.round(r.top+r.height/2);
  if(!el.contains(document.elementFromPoint(x,y))) throw Error('unreachable: '+sel);
  return {x,y};
}
async function read(){
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  const $=sel=>document.querySelector(sel), rect=sel=>$(sel).getBoundingClientRect();
  const editor=rect('#editor-wrap'), pdf=rect('#cp171-right-pane'), grip=rect('#cp171-split-grip');
  const bar=$('#ty-toolbar'), host=$('.tb-items'), pop=$('.tb-overflow-pop'), row=$('.tb-row');
  const misses=[], centers=[], direct=[], extra=[], overflow=[], ys=new Set();
  for(const b of bar.querySelectorAll('button')){
    const r=b.getBoundingClientRect();
    if(!r.width) continue;
    const id=b.dataset.action || (b.matches('.cp173-color-main')?'color':'arrow');
    const box=host.contains(b)?host:pop.contains(b)?pop:row;
    (box===host?direct:box===pop?overflow:extra).push(id);
    if(box===host) ys.add(Math.round((r.top-host.getBoundingClientRect().top)/5));
    const v=box.getBoundingClientRect();
    const hit=x=>document.elementFromPoint(x,r.y+r.height/2)?.closest('button')===b;
    if(!hit(r.x+r.width/2)) centers.push(id);
    if(r.left<v.left||r.right>v.right||r.top<v.top||r.bottom>v.bottom||
       !hit(r.left+4)||!hit(r.right-4)) misses.push(id);
  }
  const source=settings.srcmode;
  let mirror=null;
  if(source){
    const t=$('#srcview'), m=$('#src-highlight'), a=t.getBoundingClientRect(), b=m.getBoundingClientRect();
    const lines=t.value.split('\n'), nums=$('#src-gutter-inner').children;
    mirror={textarea:a.width-(t.offsetWidth-t.clientWidth),width:b.width,
      dx:b.x+t.scrollLeft-a.x,dy:b.y+t.scrollTop-a.y,scroll:t.scrollTop,
      rows:lines.length,match:lines.length===m.children.length&&lines.length===nums.length&&
        lines.every((s,i)=>m.children[i].textContent===(s||'\u200b')&&
          nums[i].textContent===String(i+1)&&nums[i].offsetHeight===m.children[i].offsetHeight)};
  }
  return {kind:activeFile().builtinKind,source,zoom:settings.viewZoom,sidebar:settings.sidebar,
    size:[innerWidth,innerHeight],left:editor.width,right:pdf.width,edge:editor.left,x:pdf.left,
    stack:document.body.classList.contains('ekd-split-stack'),grip:grip.height>0,
    joined:editor.right===grip.x&&grip.x===pdf.left&&pdf.right===innerWidth,
    stacked:editor.bottom===pdf.top&&editor.left===pdf.left&&editor.right===pdf.right,
    scroller:rect('#scroller').width,mirror,host:[host.clientWidth,host.scrollWidth,host.scrollLeft],
    direct,extra,overflow,open:!pop.hidden,rows:ys.size,centers,misses,selected:getSelection().toString()};
}
async function test(w,Menu){
  const wc=w.webContents, cd=wc.debugger;
  assert.equal(wc.getURL(),'ekdeta://app/app.html');
  assert.equal(wc.getZoomFactor(),1);
  cd.attach('1.3');
  const js=(fn,...args)=>wc.executeJavaScript('('+fn+')(...'+JSON.stringify(args)+')');
  const wait=ms=>new Promise(done=>setTimeout(done,ms));
  const mouse=(type,p,down=false)=>cd.sendCommand('Input.dispatchMouseEvent',
    {type,...p,button:down||type==='mouseReleased'?'left':'none',buttons:down?1:0,clickCount:type==='mouseMoved'?0:1});
  const move=p=>mouse('mouseMoved',p);
  async function press(a,b=a){
    await move(a); await mouse('mousePressed',a,true);
    if(a!==b) await mouse('mouseMoved',b,true);
    await mouse('mouseReleased',b); await wait(350);
  }
  const click=async(sel,i=0)=>press(await js(point,sel,i));
  async function drag(x){
    const p=await js(point,'#cp171-split-grip',0);
    await press(p,{x,y:p.y});
  }
  async function menu(section,label){
    const entries=Menu.getApplicationMenu().items.find(m=>m.label===section).submenu.items;
    const item=entries.find(m=>m.label.replace(/^✓ /,'')===label);
    assert(item?.enabled,label);
    item.click(item,w); await wait(450);
  }
  const tools=('paragraph bold italic underline strike mark code link image inlineMath '+
    'quote ul ol task codeBlock mathBlock table hr clear').split(' ');
  let checks=0, cycles=0;
  let width=1200, sidebar=true, source=false, zoom=100, selected;
  async function resize(n){
    width=n; w.setContentSize(n,800); await wait(450);
  }
  async function side(){
    await click('#btn-sidebar'); sidebar=!sidebar;
  }
  async function check(tag,left,right,{stack=false,open=false,more,snapshot}={}){
    const s=snapshot||await js(read);
    console.log('CHECK',tag,s.left,s.right,s.host.join('/'),s.direct.length,s.overflow.length,
      s.mirror?JSON.stringify(s.mirror):s.selected,'miss',s.misses,'center',s.centers);
    const expected={kind:'revtex',size:[width,800],left,right,source,sidebar,zoom,stack,grip:!stack,open,
      centers:[],misses:[],extra:['undo','redo','mi-open','pt-rev'],rows:2};
    if(selected!==undefined) expected.selected=selected;
    for(const k of Object.keys(expected)) assert.deepEqual(s[k],expected[k],tag+' '+k);
    assert(stack?s.stacked:s.joined,tag+' adjacency');
    assert(s.left>=320&&s.right>=300&&(stack||s.x>=320));
    assert(s.host[0]>0);
    assert.deepEqual(s.host,[s.host[0],s.host[0],0]);
    assert.deepEqual(s.direct.slice(0,3),['paragraph','color','arrow']);
    const visible=s.direct.filter(id=>!['color','arrow','more'].includes(id));
    const hidden=tools.slice(visible.length);
    assert.deepEqual(visible,tools.slice(0,visible.length));
    assert.equal(s.direct.at(-1)==='more',!!hidden.length);
    if(more!==undefined) assert.equal(!!hidden.length,more);
    assert.deepEqual(s.overflow,open?[...hidden,'customize']:[]);
    if(source){
      assert(s.mirror.rows>1&&s.mirror.match,tag+' line / gutter');
      assert(s.mirror.width>0);
      assert.equal(s.mirror.width,s.mirror.textarea);
      assert.equal(s.mirror.dx,0);
      assert.equal(s.mirror.dy,0);
    } else assert.equal(s.scroller,left);
    checks++;
  }
  async function hover(left,right){
    await move(await js(point,'.tb-overflow-btn',0)); await wait(260);
    await check('hover',left,right,{open:true,more:true});
    await move(await js(point,'.tb-overflow-pop [data-action=clear]',0)); await wait(300);
    await check('inside',left,right,{open:true,more:true});
    await move({x:5,y:6}); await wait(300);
    await check('leave',left,right,{more:true}); cycles++;
  }
  await wait(1100);
  await click('.file-item.builtin',5);
  await menu('模式','國際期刊 REVTeX 4.2'); await wait(1100);
  await check('auto',485,463);
  await resize(1096); await check('auto stack',844,844,{stack:true});
  await resize(1097); await check('auto row',485,360);
  await resize(1200); await check('auto back',485,463);
  const initial=await js(()=>serialize());
  await press(...await js(selectionPoints)); selected='sch';
  // Collect both counterexamples on the unchanged app before failing either check.
  const extremes=[];
  for(const x of [550,380]){
    await drag(x);
    const s=await js(read);
    console.log('EDGE',x,s.left,s.right,s.host,'miss',s.misses,'center',s.centers);
    extremes.push([x,s]);
  }
  for(const [x,snapshot] of extremes) await check('drag '+x,320,628,{more:true,snapshot});
  await hover(320,628);
  for(const [x,left,right,more] of [[573,321,627,true],[650,398,550,true],[890,638,310,false],
                                    [1050,648,300,false],[550,320,628,true]]){
    await drag(x); await check('drag '+x,left,right,{more});
  }
  await menu('顯示','放大頁面'); zoom=110; await check('zoom',320,628);
  await menu('顯示','縮小頁面'); zoom=100; await check('reset',320,628);
  await resize(1097); await check('shrink',320,525);
  await resize(1096); await check('stack',844,844,{stack:true});
  await resize(1200); await check('row',320,628);
  selected=undefined;
  await side(); await check('close sidebar',573,628);
  await drag(350); await check('drag closed',351,850);
  await side(); await check('reopen sidebar',320,628);
  await hover(320,628);
  await click('#btn-src'); source=true; await check('source',320,628);
  assert.equal(await js(()=>document.querySelector('#srcview').value),initial);
  await side(); await check('source close',351,850);
  await side(); await check('source reopen',320,628);
  await resize(1096); await check('source stack',844,844,{stack:true});
  await resize(1097); await check('source row',320,525);
  await resize(1440); await check('restore user width',338,850);
  await resize(1200); await check('source shrink',320,628);
  await drag(650); await check('source drag',398,550);
  await drag(380); await check('source edge',320,628);
  const view=await js(point,'#srcview',0);
  await cd.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',...view,deltaX:0,deltaY:460});
  await wait(400);
  const scrolled=await js(read);
  assert(scrolled.mirror.scroll>0);
  await check('source scroll',320,628,{snapshot:scrolled});
  await click('#btn-src'); source=false; await check('rendered',320,628);
  assert.equal(await js(()=>serialize()),initial);
  cd.detach(); console.log('PASS split',checks,'checks',cycles,'hover cycles');
}
