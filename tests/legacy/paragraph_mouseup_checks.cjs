'use strict';
/* Actual 02 document mouseup route; DOM/caret are explicit boundary doubles.
   A browser can return adjacent text for a click whose original target is IMG.
   Forwarding that point replaces the projection before the image click runs. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const file=path.resolve(__dirname,'../src/scripts/02.js'),source=fs.readFileSync(file,'utf8');
const a=source.indexOf("document.addEventListener('mouseup', e => {"),b=source.indexOf("window.addEventListener('blur'",a);
assert(a>=0&&b>a);const body=source.slice(a,b),cases=[];
function run(id,options,want){
 const timers=[],routed=[],changed=[],selection={rangeCount:1,isCollapsed:options.collapsed!==false};
 const adjacentText={nodeType:3},target={closest:selector=>options.interactive&&selector.split(',').includes(options.interactive)?target:null};
 const c=vm.createContext({mouseGesture:true,gestureSelDirty:!!options.dirty,gestureXY:null,composing:!!options.composing,
  getSelection:()=>selection,caretFromPoint:()=>({node:adjacentText,offset:7}),
  beginProjectedSelection:(n,off)=>{assert.equal(n,adjacentText);assert.equal(off,7);routed.push('begin-row3');return true;},
  onSelectionChange:()=>changed.push('selection'),setTimeout:fn=>timers.push(fn),document:{addEventListener:(type,fn)=>{assert.equal(type,'mouseup');c.handler=fn;}}});
 vm.runInContext(body,c);c.event={target,clientX:10,clientY:20};vm.runInContext('handler(event)',c);for(const fn of timers)fn();
 const actual={routed,changed,mouseGesture:c.mouseGesture,dirty:c.gestureSelDirty,point:c.gestureXY};
 let error=null;try{assert.deepEqual(actual,want);}catch(e){error=e.message;}
 cases.push({id,pass:!error,actual,want,error});
}
const ignored={routed:[],changed:[],mouseGesture:false,dirty:false,point:null};
run('image hit must retain image tools when native caret is adjacent text',{interactive:'img'},ignored);
run('image mouseup must not queue delayed selection activation',{interactive:'img',dirty:true},ignored);
run('link descendant hit retains its own click route',{interactive:'a',dirty:true},ignored);
run('button descendant hit does not open the rendered paragraph',{interactive:'button',dirty:true},ignored);
run('math target retains its own local edit route',{interactive:'.md-math'},ignored);
run('ordinary collapsed text still begins the actual source row',{},
 {routed:['begin-row3'],changed:[],mouseGesture:false,dirty:false,point:null});
run('native drag remains selected and uses the existing delayed route',{collapsed:false,dirty:true},
 {routed:[],changed:['selection'],mouseGesture:false,dirty:false,point:null});
run('composition does not enter projected text on mouseup',{composing:true},ignored);
const out={suite:'paragraph-mouseup',sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),checks:cases.length,passed:cases.filter(c=>c.pass).length,failed:cases.filter(c=>!c.pass).length,cases};
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify({suite:out.suite,checks:out.checks,passed:out.passed,failed:out.failed,failures:cases.filter(c=>!c.pass).map(c=>({id:c.id,actual:c.actual,want:c.want}))}));
process.exitCode=out.failed?1:0;
