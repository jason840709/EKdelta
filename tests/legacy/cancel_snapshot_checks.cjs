'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),s1=fs.readFileSync(path.join(root,'src/scripts/01.js'),'utf8'),s2=fs.readFileSync(path.join(root,'src/scripts/02.js'),'utf8');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
const helper=s2.includes('function syncCancelledLocalInput')?'function syncCancelledLocalInput':'function commitMathEdit(cancel)';
const source=cut(s1,'function pendingLocalEditSource','/* 從 DOM 讀回原始文字')+cut(s2,helper,'function caretAfterMath');
const raw='A '+String.fromCharCode(96)+'old'+String.fromCharCode(96)+' B',changed=raw.replace('old','oldZ');
let checks=0,failures=[];
function eq(got,want,label){checks++;try{assert.deepEqual(got,want,label);}catch(e){failures.push({label,got,want});}}
function fixture({kind='plain',saved=true,canonical=raw,valid=true,snapshot}={}){
 const block={isConnected:true},host={isConnected:true,textContent:kind==='plain'?'oldZ':String.fromCharCode(96)+'oldZ'+String.fromCharCode(96)};
 const start=kind==='plain'?3:2,end=kind==='plain'?6:7;
 const file={id:'file',content:snapshot??(saved?changed:raw)},calls=[];
 let doc=file.content,persisted=file.content,dirty=false;
 const c=vm.createContext({window:{},settings:{srcmode:false},composing:false,activeIndex:-1,blocks:[canonical],editor:{children:[block]},mathEditEl:host,
  mathEditInfo:{i:0,raw,start,end,blockEl:block,isIl:kind==='il',isPlain:kind==='plain',ctx:{epoch:1,fileId:'file',block:0}},
  suppressSel:0,editContextValid:()=>valid,structuredLocalText:h=>h.textContent,inlineBodyBounds:()=>({s:0,e:raw.length}),activeFile:()=>file,
  losslessNormalized:t=>String(t).replace(/\r\n?/g,'\n'),losslessActiveNormalized:()=>doc,
  losslessSyncActiveText(t,reason){calls.push('sync:'+reason);doc=t;file.content=t;return t;},
  onEdited(){calls.push('onEdited');dirty=true;},persist(){calls.push('persist');persisted=file.content;},
  hideMathPreview(){},clearStaleMathEdit(){c.mathEditEl=null;c.mathEditInfo=null;},
  renderBlockHTML:t=>t,requestAnimationFrame:fn=>fn()});
 vm.runInContext(source,c);
 return {c,file,calls,view:()=>({serialized:vm.runInContext('serialize()',c),blocks:c.blocks[0],file:file.content,doc,persisted,dirty,host:c.mathEditEl})};
}
for(const kind of ['il','plain','code']){
 const f=fixture({kind});vm.runInContext('commitMathEdit(true)',f.c);const v=f.view();
 for(const key of ['serialized','blocks','file','doc','persisted'])eq(v[key],raw,kind+' saved cancellation '+key);
 eq(v.dirty,true,kind+' saved cancellation is dirty');
 eq(f.calls,['sync:cancel-local-input','onEdited','persist'],kind+' cancellation sync order');
 eq(v.host,null,kind+' cancellation closes host');
}
{
 const f=fixture({saved:false});vm.runInContext('commitMathEdit(true)',f.c);
 eq(f.view().serialized,raw,'unsaved cancel returns opened source');eq(f.calls,[],'unchanged snapshot does not write');eq(f.view().dirty,false,'unchanged snapshot stays clean');
}
{
 const newer='Newer independent source',f=fixture({canonical:newer});
 vm.runInContext('commitMathEdit(true)',f.c);const v=f.view();
 for(const key of ['serialized','blocks','file','doc','persisted'])eq(v[key],newer,'newer canonical retained '+key);
 eq(v.dirty,true,'newer canonical snapshot reconcile marks dirty');
}
{
 const other='Other active file',f=fixture({canonical:other,valid:false,snapshot:other});
 vm.runInContext('commitMathEdit(true)',f.c);
 eq(f.view().serialized,other,'stale context retains other source');eq(f.calls,[],'stale context never syncs or persists');
}
for(const kind of ['il','plain']){
 const newer='Newer independent source',f=fixture({kind,canonical:newer,snapshot:newer});
 let warning='';f.c.toast=s=>{warning=s;};f.c.TT=s=>s;
 const result=vm.runInContext('commitMathEdit(false)',f.c);
 eq(result,false,kind+' conflicting writer aborts');
 eq(f.view().serialized,newer,kind+' conflicting writer keeps newer source');
 eq(!!f.view().host,true,kind+' conflicting writer retains current input');
 eq(f.calls,[],kind+' conflicting writer does not sync or persist');
 eq(!!warning,true,kind+' conflicting writer explains recovery');
 const idempotent=fixture({kind,canonical:changed,snapshot:changed});
 const success=vm.runInContext('commitMathEdit(false)',idempotent.c);
 eq(success,undefined,kind+' already-applied candidate is a successful commit');
 eq(idempotent.view().serialized,changed,kind+' idempotent commit keeps text');
 eq(idempotent.view().host,null,kind+' idempotent commit closes host');
}
// Exercise the final projection wrapper, rather than only its inner writer.
const projection=fs.readFileSync(path.join(__dirname,'../src/scripts/06.js'),'utf8');
const wrapper=projection.split('\n').find(x=>x.startsWith("if(typeof commitMathEdit==='function')"));
if(!wrapper)throw Error('missing projection lifecycle wrapper');
for(const cancel of [true,false,undefined]){
 let forwarded='unset',scheduled=0;
 const c=vm.createContext({commitMathEdit:(...args)=>{forwarded=args;return false;},cp162Schedule:()=>{scheduled++;}});
 vm.runInContext(wrapper,c);const result=c.commitMathEdit(cancel);
 eq(forwarded,[cancel],'projection forwards the cancellation argument');
 eq(result,false,'projection retains a rejected commit');eq(scheduled,1,'projection schedules once');
}
console.log(JSON.stringify({suite:'cancel-local-snapshot',checks,failed:failures.length,failures:failures.slice(0,8)}));
if(failures.length)process.exitCode=1;
