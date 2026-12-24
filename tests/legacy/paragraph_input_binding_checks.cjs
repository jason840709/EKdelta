'use strict';
/* Consumer contract checks. Actual 02/03/04 functions run with explicit binding
   API and DOM doubles; full projection/Chrome acceptance is separate. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),path=require('path');
const root=path.resolve(__dirname,'..'),source=n=>fs.readFileSync(path.join(root,'src/scripts/'+n+'.js'),'utf8'),s2=source('02'),s3=source('03'),s4=source('04');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
const plain=x=>JSON.parse(JSON.stringify(x));let count=0;const failures=[];
function check(label,fn){count++;try{fn();}catch(e){failures.push({label,error:e.message});}}
function fixture(){
 let stale=false,code=false,legacy=0;const el={classList:{contains:()=>false},style:{}},a={nodeType:3},b={nodeType:3};
 const api={pointToSource(node,off){return stale?{handled:true,stale:true,point:null}:{handled:true,stale:false,point:{i:node===b?1:3,off}};},
  rangeProtected(){return {handled:true,stale,code};}};
 const selection={rangeCount:1,anchorNode:a,anchorOffset:6,focusNode:a,focusOffset:6,isCollapsed:true,getRangeAt:()=>({intersectsNode:()=>false})};
 const c=vm.createContext({window:{__CP191_PARAGRAPH_VIEW__:api,__CP162_CONTAINER_AST__:{pointToRaw:()=>{legacy++;return {i:0,off:1};}}},
  blocks:['RootOnly','second row','third row','fourth😀 row'],mathEditEl:null,mathEditInfo:null,settings:{srcmode:false},peIndex:-1,activeIndex:-1,
  document:{activeElement:null},$:()=>null,editor:{contains:()=>true,querySelectorAll:()=>[]},blockIndexOf:()=>0,blockElOf:()=>el,
  paperPointToRaw:()=>{legacy++;return 1;},renderedPointToRaw:()=>{legacy++;return {off:1};},getRawText:()=>'',offsetInBlock:(el,n,o)=>o,getSelection:()=>selection,
  Math,Number,String,Array});
 if(s2.includes('function paragraphBindingCall'))vm.runInContext(cut(s2,'function paragraphBindingCall','function visibleToRaw'),c);
 vm.runInContext(cut(s4,'function srcRawLocalFromDomPoint','function srcCaretPointAt')+
 cut(s3,'function blockCommandPoint','function blockCommandMapSelection')+
 cut(s3,'function blockCommandSelectionTouchesCode','function blockCommandAllowed'),c);
 c.el=el;c.a=a;c.b=b;
 return {c,selection,api,set stale(v){stale=v;},set code(v){code=v;},get legacy(){return legacy;}};
}
check('source viewport retains source row as well as offset',()=>{
 const f=fixture();assert.deepEqual(plain(vm.runInContext('srcRawLocalFromDomPoint(el,a,6)',f.c)),{i:3,off:6});assert.equal(f.legacy,0);
});
check('recognized stale source point never falls through to a root guess',()=>{
 const f=fixture();f.stale=true;assert.deepEqual(plain(vm.runInContext('srcRawLocalFromDomPoint(el,a,6)',f.c)),{stale:true});assert.equal(f.legacy,0);
});
check('format endpoint retains binding source row',()=>{
 const f=fixture();assert.deepEqual(plain(vm.runInContext('blockCommandPoint(a,6)',f.c)),{i:3,off:6});assert.equal(f.legacy,0);
});
check('stale format endpoint does not use CP162 or old block maps',()=>{
 const f=fixture();f.stale=true;assert.deepEqual(plain(vm.runInContext('blockCommandPoint(a,6)',f.c)),{stale:true});assert.equal(f.legacy,0);
});
check('same visual owner cannot disguise a cross-source selection',()=>{
 const f=fixture();Object.assign(f.selection,{focusNode:f.c.b,focusOffset:2,isCollapsed:false});
 assert.deepEqual(plain(vm.runInContext('captureBlockCommandSelection()',f.c)),{crossBlock:true});
});
check('code protection checks the full real range, including interior tokens',()=>{
 const f=fixture();f.code=true;Object.assign(f.selection,{focusNode:f.c.b,focusOffset:2,isCollapsed:false});
 assert.equal(vm.runInContext('blockCommandSelectionTouchesCode()',f.c),true);
});

function inlineFixture(){
 const f=fixture(),events=[],restored=[];f.c.blocks[3]='AlphaBeta';
 Object.assign(f.c,{inlineProtectedRaw:()=>false,inlineProtectedMessage:()=>events.push('protected'),inlineAcceptTransaction:()=>true,
  pushUndo:()=>events.push('undo'),onEdited:()=>events.push('edit'),updateBlockInfo(){},schedulePaginate(){},
  TT:x=>x,toast:()=>events.push('toast')});
 f.api.refresh=i=>{events.push('refresh:'+i);};
 f.api.sourceToPoint=(i,off)=>({handled:true,stale:false,point:{node:off>2?f.c.b:f.c.a,off}});
 f.selection.setBaseAndExtent=(...p)=>restored.push(p.map(x=>typeof x==='object'?(x===f.c.a?'a':'b'):x));
 vm.runInContext(cut(s3,'function inlineParagraphSelectionContext','window.__CP137_INLINE_TRANSACTION__'),f.c);
 return {f,events,restored};
}
check('single-source inline/color command updates the source row and refreshes its paragraph',()=>{
 const {f,events,restored}=inlineFixture();
 Object.assign(f.selection,{focusNode:f.c.a,focusOffset:2,isCollapsed:false});
 f.c.transform=(raw,s,e)=>{assert.equal(raw,'AlphaBeta');assert.equal(s,2);assert.equal(e,6);return {text:raw.slice(0,s)+'**'+raw.slice(s,e)+'**'+raw.slice(e),start:s+2,end:e+2,changed:true};};
 assert.equal(vm.runInContext('runInlineTransform(transform,{kind:"bold"})',f.c),true);
 assert.deepEqual(plain(f.c.blocks),['RootOnly','second row','third row','Al**phaB**eta']);
 assert.deepEqual(events,['undo','edit','refresh:3']);assert.equal(f.legacy,0);
 assert.deepEqual(restored,[['b',8,'b',4]]);
});
check('cross-source inline selection refuses without touching model or range',()=>{
 const {f,events,restored}=inlineFixture(),before=plain(f.c.blocks);
 Object.assign(f.selection,{focusNode:f.c.b,focusOffset:2,isCollapsed:false});
 f.c.transform=()=>{throw Error('cross-source transform must not run');};
 assert.equal(vm.runInContext('runInlineTransform(transform,{kind:"color"})',f.c),false);
 assert.deepEqual(plain(f.c.blocks),before);assert.deepEqual(events,['toast']);assert.deepEqual(restored,[]);
});
check('stale inline binding refuses before undo/model changes',()=>{
 const {f,events,restored}=inlineFixture(),before=plain(f.c.blocks);f.stale=true;
 f.c.transform=()=>{throw Error('stale transform must not run');};
 assert.equal(vm.runInContext('runInlineTransform(transform,{kind:"bold"})',f.c),false);
 assert.deepEqual(plain(f.c.blocks),before);assert.deepEqual(events,['toast']);assert.deepEqual(restored,[]);
});

function imageFixture(){
 const {f,events}=inlineFixture();f.c.blocks[3]='A ![X](u) Z';
 f.api.tokenAtElement=()=>({handled:true,stale:false,token:{kind:'image',singleSource:{i:3,start:2,end:9}}});
 f.c.hideImgBar=()=>events.push('hide-image');
 vm.runInContext(cut(s2,'function inlineBoundTokenSource','/* CP152：空結構編輯宿主'),f.c);f.c.img={};
 return {f,events};
}
check('image tools splice the binding token on its actual source row',()=>{
 const {f,events}=imageFixture();f.c.change=seg=>{assert.equal(seg,'![X](u)');return {seg:'<img src="u" alt="X">'};};
 const out=vm.runInContext('applyBoundImageEdit(img,change)',f.c);
 assert.equal(out.changed,true);assert.deepEqual(plain(f.c.blocks),['RootOnly','second row','third row','A <img src="u" alt="X"> Z']);
 assert.deepEqual(events,['undo','edit','refresh:3','hide-image']);assert.equal(f.legacy,0);
});
check('cross-row image fields refuse without reconstructing a singleSource range',()=>{
 const {f,events}=imageFixture(),before=plain(f.c.blocks);
 f.api.tokenAtElement=()=>({handled:true,stale:false,token:{kind:'image',singleSource:null,sourceStart:{i:1,off:2},sourceEnd:{i:3,off:9}}});
 f.c.change=()=>{throw Error('cross-source image transformer must not run');};
 assert.equal(vm.runInContext('applyBoundImageEdit(img,change)',f.c).changed,false);
 assert.deepEqual(plain(f.c.blocks),before);assert.deepEqual(events,['toast']);
});
check('stale image binding never calls a legacy token parser',()=>{
 const {f,events}=imageFixture(),before=plain(f.c.blocks);
 f.api.tokenAtElement=()=>({handled:true,stale:true,token:null});
 f.c.change=()=>{throw Error('stale image transformer must not run');};
 assert.equal(vm.runInContext('applyBoundImageEdit(img,change)',f.c).changed,false);
 assert.deepEqual(plain(f.c.blocks),before);assert.deepEqual(events,['toast']);assert.equal(f.legacy,0);
});
check('bound link editing detaches its owner and retains token host cancel/undo context',()=>{
 const f=fixture(),events=[],old={dataset:{si:'99'},contains:()=>true},el={isConnected:true},fresh={dataset:{si:'0'},replaceWith(){events.push('replace');}};
 const base='A [X](u) Z',point={node:{},off:1};let suspended=false,caret=null;
 f.c.blocks[3]=base;f.c.editor.children=[{}, {}, {},el];
 el.querySelector=()=>fresh;
 f.api.tokenAtElement=element=>element===old?{handled:true,stale:false,token:{kind:'link',singleSource:{i:3,start:2,end:8},lexeme:{start:2,end:8,label:{start:3,end:4}}}}:{handled:false,stale:false,token:null};
 f.api.pointToSource=()=>({handled:true,stale:false,point:{i:3,off:4}});
 f.api.suspend=i=>{events.push('suspend:'+i);suspended=true;return {handled:true,stale:false,element:el};};
 Object.assign(f.c,{styleRangesOf:()=>[{start:2,end:8,open:1,linkInfo:{kind:'link',label:{start:3,end:4}}}],blockElOf:x=>x===fresh?el:null,blockIndexOf:x=>x===el?3:0,
  blockType:()=> 'p',mathRangesOf:()=>[],exitTableEdit(){},deactivate(){},markUndoPlace(){},pushUndo(){events.push('undo');f.c.undoStack.push({});},
  undoStack:[],suppressSel:0,editContextStamp:()=>({}),document:{createElement:()=>({})},requestAnimationFrame:fn=>fn(),setCaret:(host,off)=>{caret=off;}});
 vm.runInContext(cut(s2,'function startMathEdit','/* CP152：空結構編輯宿主'),f.c);f.c.old=old;f.c.point=point;
 assert.equal(vm.runInContext('startMathEdit(old,1,point)',f.c),true);
 assert.equal(suspended,true);assert.equal(caret,2);assert.equal(f.c.mathEditInfo.i,3);assert.equal(f.c.mathEditInfo.blockEl,el);
 assert.equal(f.c.mathEditEl.textContent,'[X](u)');
 assert.deepEqual(events,['suspend:3','undo','replace']);
 assert.deepEqual(plain(f.c.undoStack[0].blockSelection),{i:3,start:4,end:4,backward:false,rendered:true});
});

check('binding exceptions refuse rather than entering a legacy root map',()=>{
 const f=fixture();f.api.pointToSource=()=>{throw Error('invalid binding snapshot');};
 assert.deepEqual(plain(vm.runInContext('srcRawLocalFromDomPoint(el,a,6)',f.c)),{stale:true});assert.equal(f.legacy,0);
});
check('source focus anchor retains the complete source point',()=>{
 const f=fixture();Object.assign(f.c,{scroller:{getBoundingClientRect:()=>({top:0,bottom:100,height:100})},
  srcRangeRectAt:()=>({left:0,top:40,height:20,bottom:60}),srcRectViewportRatio:()=>.5,srcAnchorRatio:x=>x,
  srcBlockGlobalOffset:(i,off)=>f.c.blocks.slice(0,i).reduce((n,x)=>n+x.length+1,0)+off});
 vm.runInContext(cut(s4,'function srcRenderedFocusAnchor','function srcCaptureRenderedSwitchAnchor'),f.c);
 assert.deepEqual(plain(vm.runInContext('srcRenderedFocusAnchor({i:0,local:0})',f.c)),{kind:'caret',i:3,local:6,ratio:.5,offset:36});
});
for(const stale of [false,true])check('folded/color click uses paragraph source dispatch; stale='+stale,()=>{
 const f=fixture();f.stale=stale;const begun=[],messages=[];
 f.c.a.parentElement={closest:()=>null};f.c.composing=false;f.c.inPaperMode=()=>false;f.c.TT=x=>x;f.c.toast=()=>messages.push('toast');
 f.c.window.__CP162_CONTAINER_EDIT__={begin:(i,off)=>{begun.push({i,off});return true;}};
 vm.runInContext(cut(s2,'function beginProjectedSelection','function onSelectionChange'),f.c);
 assert.equal(vm.runInContext('beginProjectedSelection(a,6)',f.c),true);
 assert.deepEqual(begun,stale?[]:[{i:3,off:6}]);assert.deepEqual(messages,stale?['toast']:[]);
});
check('stale Source entry aborts before committing current edit or changing mode',()=>{
 const f=fixture(),events=[];Object.assign(f.c,{srcCaptureRenderedSwitchAnchor:()=>({chosen:{stale:true}}),TT:x=>x,toast:()=>events.push('toast'),commitCurrent:()=>events.push('commit')});
 vm.runInContext(cut(s4,'function cmdSrcMode','window.__CP143_SOURCE_VIEWPORT__'),f.c);
 assert.equal(vm.runInContext('cmdSrcMode()',f.c),false);assert.equal(f.c.settings.srcmode,false);assert.deepEqual(events,['toast']);
});

for(const stale of [false,true])check('Paper click opens its true flat source row; stale='+stale,()=>{
 const f=fixture(),opened=[],messages=[];f.stale=stale;
 Object.assign(f.c,{inPaperMode:()=>true,paperClientPoint:()=>({node:f.c.a,off:6}),exitTableEdit(){},openPaperEdit:(i,off)=>opened.push({i,off}),TT:x=>x,toast:()=>messages.push('toast')});
 f.c.editor.addEventListener=(type,fn)=>{f.c.paperClick=fn;};
 vm.runInContext(cut(s4,'/* 論文模式的點擊路由:','/* CP14:'),f.c);
 f.c.e={target:{closest:()=>null},clientX:10,clientY:10};vm.runInContext('paperClick(e)',f.c);
 assert.deepEqual(opened,stale?[]:[{i:3,off:6}]);assert.deepEqual(messages,stale?['toast']:[]);
 assert.equal(f.legacy,0);
});
for(const stale of [false,true])check('Paper inverse mapper honors binding before legacy LF/row gates; stale='+stale,()=>{
 const f=fixture();f.c.editor.children=[{}, {}, {},f.c.el];
 f.api.sourceToPoint=(i,off)=>{assert.equal(i,3);assert.equal(off,5);return {handled:true,stale,point:stale?null:{node:f.c.a,off:2}};};
 vm.runInContext(cut(s4,'function paperRawToDomPoint','function paperCaretRect'),f.c);
 f.c.raw=f.c.blocks[3];const p=vm.runInContext('paperRawToDomPoint(el,raw,5)',f.c);
 if(stale)assert.equal(p,null);else {assert.equal(p.node,f.c.a);assert.equal(p.off,2);}
});

check('cross-row block formatting uses the line-limit refusal and preserves its range',()=>{
 const {f,events,restored}=inlineFixture();Object.assign(f.selection,{focusNode:f.c.b,focusOffset:2,isCollapsed:false});
 f.c.paragraphBindingMessage=kind=>events.push(kind);f.c.change=()=>{throw Error('cross-row block transformer must not run');};
 vm.runInContext(cut(s3,'function transformBlock','const stripPrefix'),f.c);
 const a=f.selection.anchorNode,b=f.selection.focusNode,before=plain(f.c.blocks);
 assert.equal(vm.runInContext('transformBlock(change)',f.c),false);assert.deepEqual(events,['crossSource']);
 assert.equal(f.selection.anchorNode,a);assert.equal(f.selection.focusNode,b);assert.deepEqual(plain(f.c.blocks),before);assert.deepEqual(restored,[]);
 assert.equal(f.c.settings.srcmode,false);
});
check('rendered image edit closes the old Paper host before changing canonical source',()=>{
 const {f,events}=imageFixture();f.c.peIndex=1;f.c.commitPaperEdit=()=>{events.push('commit-paper');f.c.peIndex=-1;};
 f.c.change=seg=>({seg:seg.replace('X','Y')});
 assert.equal(vm.runInContext('applyBoundImageEdit(img,change)',f.c).changed,true);
 assert.deepEqual(events,['commit-paper','undo','edit','refresh:3','hide-image']);assert.equal(f.c.blocks[3],'A ![Y](u) Z');
});
check('Paper host commit changing the captured source aborts a stale image edit',()=>{
 const {f,events}=imageFixture();f.c.peIndex=1;
 f.c.commitPaperEdit=()=>{events.push('commit-paper');f.c.peIndex=-1;f.c.blocks[3]='Newer canonical';};
 f.c.change=()=>{throw Error('old captured image range must not overwrite newer source');};
 assert.equal(vm.runInContext('applyBoundImageEdit(img,change)',f.c).changed,false);
 assert.equal(f.c.blocks[3],'Newer canonical');assert.deepEqual(events,['commit-paper','toast']);
});
console.log(JSON.stringify({suite:'paragraph-input-binding',checks:count,passed:count-failures.length,failed:failures.length,failures}));
process.exitCode=failures.length?1:0;
