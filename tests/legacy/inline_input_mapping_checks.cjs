'use strict';
/* Consumer-only source checks. These tests exercise actual 04 mappings with
   explicit range/DOM doubles; browser acceptance is a separate step. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),s4=fs.readFileSync(path.join(root,'src/scripts/04.js'),'utf8');
const core=require(path.join(root,'src/shared/inline-scanner.js'));
function makeContext(extra){const window=extra.window||{};window.EKInlineSyntax=core;return vm.createContext({EKInlineSyntax:core,...extra,window});}
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
let checks=0;const failures=[];
function check(label,fn){checks++;try{fn();}catch(e){failures.push({label,error:e.message});}}
const plain=x=>JSON.parse(JSON.stringify(x));
const raw='**Outside** [**Alpha** '+String.fromCharCode(96)+'code'+String.fromCharCode(96)+'](u)',a=raw.indexOf('[')+1,b=raw.indexOf(']'),inner=raw.slice(a,b);
const globalRanges=[
 {start:raw.indexOf(String.fromCharCode(96)),end:raw.indexOf(String.fromCharCode(96),raw.indexOf(String.fromCharCode(96))+1)+1,open:1},
 {start:a-1,end:raw.length,open:1,linkInfo:{kind:'link',start:a-1,end:raw.length,label:{start:a,end:b}}},
 {start:0,end:'**Outside**'.length,open:2},
 {start:a,end:a+'**Alpha**'.length,open:2}
];
const childRanges=[{start:inner.indexOf(String.fromCharCode(96)),end:inner.length,open:1},{start:0,end:'**Alpha**'.length,open:2}];
const c=makeContext({Array,Number,String,Math,
 styleRangesOf:s=>s===raw?globalRanges:s===inner?childRanges:[],mathRangesOf:()=>[],
 paperCodeTokenInfo:()=>null});
vm.runInContext(cut(s4,'function paperNestedTokenBases','function paperMappedPlainNodesBetween')+
 cut(s4,'function paperStyleInnerBounds','function paperPointToRaw'),c);
c.raw=raw;c.bounds={start:a,end:b};c.range=globalRanges[1];
check('nested label maps child groups to exact parent IDs',()=>{
 assert.deepEqual(plain(vm.runInContext('paperNestedTokenBases(raw,bounds,0,0,1)',c)),{si:[0,3],mi:[]});
});
check('nested label preserves supplied noncontiguous ancestor IDs',()=>{
 assert.deepEqual(plain(vm.runInContext('paperNestedTokenBases(raw,bounds,[4,8,9,13],[],1)',c)),{si:[4,13],mi:[]});
});
check('linkInfo provides full escaped bracket label bounds',()=>{
 const x='[A\\]B **中😀**](<https://e/a)b(c> "T")',end=x.indexOf('](');
 c.raw2=x;c.range2={start:0,end:x.length,open:1,linkInfo:{kind:'link',start:0,end:x.length,label:{start:1,end}}};
 assert.deepEqual(plain(vm.runInContext('paperStyleInnerBounds(raw2,range2)',c)),{start:1,end});
});
check('imageInfo remains atomic in paper mapping',()=>{
 c.raw3='![Alt](https://e/a_(b))';c.range3={start:0,end:c.raw3.length,imageInfo:{kind:'image',label:{start:2,end:5}}};
 assert.equal(vm.runInContext('paperStyleInnerBounds(raw3,range3)',c),null);
});
check('mapped token lookup accepts explicit index arrays',()=>{
 const root={contains:()=>true,querySelector(sel){return {selector:sel,parentElement:root};}};
 c.host=root;c.inner=inner;
 const result=vm.runInContext('paperMappedTopTokens(host,inner,[0,3],[])',c);
 assert.deepEqual(plain(result.map(t=>t.domIdx)),[3,0]);
 assert.deepEqual(plain(result.map(t=>t.el.selector)),['[data-si="3"]','[data-si="0"]']);
});

{
 const s2=fs.readFileSync(path.join(root,'src/scripts/02.js'),'utf8'),events=[];
 const text='Prefix [**中😀** &amp; A\\]B](https://e/a_(b) "T") suffix',start=text.indexOf('['),labelStart=start+1,labelEnd=text.indexOf(']('),tokenEnd=text.indexOf(' suffix');
 const r={start,end:tokenEnd,open:1,linkInfo:{kind:'link',start,end:tokenEnd,label:{start:labelStart,end:labelEnd}}};
 const domPoint={node:{id:'actual-label-node'},off:3},relative=text.slice(labelStart,labelEnd).indexOf('B');
 const parent={isConnected:true},span={dataset:{si:'4'},contains:()=>true,replaceWith(){events.push('replace');}};
 let caret=null,mapped=null,allow=true;
 const q=makeContext({window:{},String,Math,Number,blocks:[text],blockElOf:()=>parent,blockIndexOf:()=>0,
  blockType:()=> 'p',mathRangesOf:()=>[],styleRangesOf:()=>[null,null,null,null,r],
  paperNestedTokenBases:()=>({si:[2,8],mi:[]}),
  paperMappedDomToRaw(host,source,node,off,si,mi){events.push('map');mapped={host:host===span,source,node:node.id,off,si:plain(si),mi:plain(mi)};return allow?relative:null;},
  exitTableEdit(){events.push('exit');},deactivate(){events.push('deactivate');},markUndoPlace(){},pushUndo(){events.push('undo');},
  editContextStamp:()=>({}),document:{createElement:()=>({})},setCaret:(el,off)=>{caret=off;},requestAnimationFrame:fn=>fn(),
  suppressSel:0,mathEditEl:null,mathEditInfo:null});
 vm.runInContext(cut(s2,'function startMathEdit','/* CP152：空結構編輯宿主'),q);q.span=span;q.point=domPoint;
 check('link host maps actual DOM point before replacing its DOM',()=>{
  assert.equal(vm.runInContext('startMathEdit(span,9,point)',q),true);
  assert.deepEqual(events.slice(0,4),['map','exit','deactivate','undo']);
  assert.equal(caret,labelStart+relative-start);
  assert.deepEqual(mapped,{host:true,source:text.slice(labelStart,labelEnd),node:'actual-label-node',off:3,si:[2,8],mi:[]});
 });
 check('unmappable link click leaves host and undo untouched',()=>{
  events.length=0;allow=false;
  assert.equal(vm.runInContext('startMathEdit(span,9,point)',q),false);
  assert.deepEqual(events,['map']);
 });
}
console.log(JSON.stringify({suite:'inline-input-mapping',checks,passed:checks-failures.length,failed:failures.length,failures}));
process.exitCode=failures.length?1:0;
