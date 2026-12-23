'use strict';
/* Actual 04 capture listener + actual 03 history dispatcher. Minimal DOM and
   native-command boundary doubles model the observed valid/closed PE behavior.
   Native undo itself is verified by the separate real Chrome diagnostics. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const src=path.resolve(__dirname,'../src/scripts'),s4=fs.readFileSync(path.join(src,'04.js'),'utf8'),s3=fs.readFileSync(path.join(src,'03.js'),'utf8');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
function node(parent=null,id='',cls='',action=''){
 const n={parentElement:parent,id,className:cls,dataset:{action}};
 const matches=(el,token)=>{const id=token.match(/#([\w-]+)/)?.[1],classes=[...token.matchAll(/\.([\w-]+)/g)].map(x=>x[1]),a=token.match(/\[data-action="([^"]+)"\]/)?.[1];return (!id||el.id===id)&&classes.every(c=>el.className.split(/\s+/).includes(c))&&(!a||el.dataset.action===a);};
 const matchesSelector=(el,selector)=>{const parts=selector.trim().split(/\s+/);if(!matches(el,parts.pop()))return false;let p=el.parentElement;while(parts.length){const t=parts.pop();while(p&&!matches(p,t))p=p.parentElement;if(!p)return false;p=p.parentElement;}return true;};
 n.closest=selector=>{for(let p=n;p;p=p.parentElement)if(selector.split(',').some(s=>matchesSelector(p,s)))return p;return null;};
 n.contains=q=>{for(let p=q;p;p=p.parentElement)if(p===n)return true;return false;};return n;
}
function fixture({valid=true,index=3,action='undo',region='toolbar',nested=true,overflow=false}={}){
 const body=node(),bar=node(body,'ty-toolbar'),pop=node(bar,'','tb-overflow-pop'),panel=node(body,'pe-panel'),imgBar=node(body,'img-bar'),editor=node(body,'editor');
 const parent=region==='toolbar'?(overflow?pop:bar):region==='panel'?panel:region==='image'?imgBar:region==='editor'?editor:body;
 const btn=node(parent,'','tb-btn',action),target=nested?node(btn,'','svg-path'):btn,ta={value:action==='redo'?'Beta':'BetaQ',focus(){c.document.activeElement=ta;}};
 const events=[];const c=vm.createContext({peIndex:index,paperEditContextValid:()=>valid,editor,settings:{srcmode:false},srcview:{},
  finishPaperEdit:commit=>{events.push({kind:'close',commit});c.peIndex=-1;},$:selector=>selector==='#pe-text'?ta:null,
  tbUpdateHistory(){},cmdUndo:()=>events.push({kind:'app-undo'}),cmdRedo:()=>events.push({kind:'app-redo'}),
  document:{activeElement:ta,addEventListener:(type,fn)=>{assert.equal(type,'mousedown');c.listener=fn;},execCommand:command=>{events.push({kind:'native',command,index:c.peIndex});if(c.peIndex===3&&valid)ta.value=command==='undo'?'Beta':'BetaQ';return true;}}});
 vm.runInContext(cut(s4,'/* 點面板外(且不在編輯區內)→ 提交關閉','/* CP39:論文模式')+cut(s3,'function tbRunHistory','function tbUpdateActive'),c);
 return {c,ta,events,target,run(history){c.event={target};vm.runInContext('listener(event)',c);if(history){c.kind=action;vm.runInContext('tbRunHistory(kind)',c);}return {peIndex:c.peIndex,value:ta.value,events};}};
}
const cases=[];function check(id,fn){try{fn();cases.push({id,pass:true});}catch(e){cases.push({id,pass:false,error:e.message});}}
check('toolbar undo child retains the valid PE until the native dispatcher runs',()=>{
 const f=fixture();assert.deepEqual(f.run(true),{peIndex:3,value:'Beta',events:[{kind:'native',command:'undo',index:3}]});
});
check('overflow redo child uses the same native PE ownership',()=>{
 const f=fixture({action:'redo',overflow:true});assert.deepEqual(f.run(true),{peIndex:3,value:'BetaQ',events:[{kind:'native',command:'redo',index:3}]});
});
check('stale PE history target retains the existing outside close behavior',()=>{
 const f=fixture({valid:false});assert.deepEqual(f.run(false),{peIndex:-1,value:'BetaQ',events:[{kind:'close',commit:true}]});
});
check('other formatting buttons retain the existing outside commit policy',()=>{
 const f=fixture({action:'bold'});assert.deepEqual(f.run(false),{peIndex:-1,value:'BetaQ',events:[{kind:'close',commit:true}]});
});
check('an unrelated button named undo outside the toolbar does not bypass close',()=>{
 const f=fixture({region:'foreign'});assert.equal(f.run(false).peIndex,-1);assert.equal(f.events[0].kind,'close');
});
for(const region of ['panel','image','editor'])check(region+' existing route remains open',()=>{
 const f=fixture({region});assert.equal(f.run(false).peIndex,3);assert.deepEqual(f.events,[]);
});
check('without PE no outside listener action is added',()=>{
 const f=fixture({index:-1});assert.deepEqual(f.run(false),{peIndex:-1,value:'BetaQ',events:[]});
});
const out={suite:'paper-history-mousedown',sourceSha256:crypto.createHash('sha256').update(s4).digest('hex'),checks:cases.length,passed:cases.filter(c=>c.pass).length,failed:cases.filter(c=>!c.pass).length,cases};
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));process.exitCode=out.failed?1:0;
