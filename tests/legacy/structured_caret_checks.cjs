'use strict';
/* Actual structured editor and text map; only DOM operations/projection are
   explicit doubles for the normalized strong-tag presentation from Chrome. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),path=require('path');
const root=path.resolve(__dirname,'..'),s1=fs.readFileSync(path.join(root,'src/scripts/01.js'),'utf8'),s2=fs.readFileSync(path.join(root,'src/scripts/02.js'),'utf8');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
const common=cut(s1,'const NOINDENT_MARK','function noIndentToggleRaw')+
 cut(s1,'function structuredIndentColumns','function structuredRerenderBounds')+
 cut(s1,'function structuredEditRoot','function structuredInlineHTML')+
 cut(s1,'function listHeadingParts','function structuredListInlineHTML')+
 cut(s1,'function structuredListHeadingInfo','function listCompatLeadingIndent')+
 cut(s2,'function plainSegVisMap','/* ---------- CP30')+
 cut(s2,'function colorWrapperAtPoint','function structuredFocusRawRange');
let count=0;const failures=[];
function check(label,fn){count++;try{fn();}catch(e){failures.push({label,error:e.message});}}
function fixture(){
 const raw='> <strong>中😀 edge</strong>'+String.fromCharCode(96),visible='中😀 edge'+String.fromCharCode(96);
 const editor={children:[]},el={nodeType:1,tagName:'DIV',parentElement:editor,className:'block',contains:n=>[el,content,strong,node,tail].includes(n)};
 const content={nodeType:1,tagName:'P',parentElement:el,childNodes:[],contains:n=>[content,strong,node,tail].includes(n)};
 const strong={nodeType:1,tagName:'STRONG',parentElement:content};
 const node={nodeType:3,data:'中😀 edge',parentElement:strong},tail={nodeType:3,data:String.fromCharCode(96),parentElement:content};
 content.childNodes=[strong,tail];el.querySelector=s=>s==='.md-quote .md-p'?content:null;editor.children=[el];
 let caret=null,undo=0;const ranges=[];
 const document={createElement:()=>({dataset:{}}),createRange(){
  const r={endNode:content,endOffset:2,setStart(){},setEnd(n,o){this.endNode=n;this.endOffset=o;},
   toString(){return this.endNode===node?node.data.slice(0,this.endOffset):visible;},deleteContents(){},insertNode(){}};ranges.push(r);return r;
 }};
 const c=vm.createContext({String,Math,Number,Array,blocks:[raw],editor,document,activeIndex:-1,suppressSel:0,mathEditEl:null,mathEditInfo:null,
  blockType:()=> 'quote',styleRangesOf:()=>[],mathRangesOf:()=>[],sanitizeTag:x=>x,isTwThesisTheme:()=>false,
  paperRawToDomPoint:()=>({node,off:8}),inlineBodyBounds:()=>null,renderBlockHTML:x=>x,requestAnimationFrame:fn=>fn(),exitTableEdit(){},deactivate(){},markUndoPlace(){},pushUndo(){undo++;},editContextStamp:()=>({}),
  setCaret(host,off){caret={local:off,raw:c.mathEditInfo.start+off};}});
 vm.runInContext(common,c);c.el=el;c.node=node;
 return {c,raw,get caret(){return caret;},get undo(){return undo;}};
}
check('HTML closing syntax explains the visual-boundary ambiguity',()=>{
 const f=fixture();f.c.seg=f.raw.slice(2);
 assert.equal(vm.runInContext('plainSegVisMap(seg).toRaw(8)',f.c),25);
});
check('ordinary DOM clicks retain the established DOM map policy',()=>{
 const f=fixture();assert.equal(vm.runInContext('startPlainEdit(el,0,node,8,18,true)',f.c),true);
 assert.equal(f.caret.raw,27);
});
check('programmatic structured opening preserves the resolved raw point',()=>{
 const f=fixture();assert.equal(vm.runInContext('openStructuredEdit(0,18,true)',f.c),true);
 assert.equal(f.caret.raw,18);assert.equal(f.c.mathEditInfo.start,2);assert.equal(f.undo,0);
});
check('explicit structured opening still creates one requested undo unit',()=>{
 const f=fixture();assert.equal(vm.runInContext('openStructuredEdit(0,18,false)',f.c),true);
 assert.equal(f.caret.raw,18);assert.equal(f.undo,1);assert.equal(f.c.mathEditEl.textContent,f.raw.slice(2));
});
console.log(JSON.stringify({suite:'structured-caret-source',checks:count,passed:count-failures.length,failed:failures.length,failures}));
process.exitCode=failures.length?1:0;
