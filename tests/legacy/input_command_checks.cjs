'use strict';
/* Source-level regression tests. DOM effects are explicit test doubles; native
   selection/keyboard/undo acceptance is covered separately in Chrome. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),path=require('path');
const root=path.resolve(__dirname,'..');
const core=require(path.join(root,'src/shared/inline-scanner.js'));
function makeContext(extra){const window=extra.window||{};window.EKInlineSyntax=core;return vm.createContext({EKInlineSyntax:core,...extra,window});}
const source=n=>fs.readFileSync(path.join(root,'src/scripts/'+n+'.js'),'utf8');
const s1=source('01'),s2=source('02'),s3=source('03');
function cut(s,a,b){const p=s.indexOf(a),q=s.indexOf(b,p+a.length);assert(p>=0&&q>p,'source boundary '+a);return s.slice(p,q);}
let count=0;function eq(actual,want,label){assert.deepEqual(JSON.parse(JSON.stringify(actual)),want,label);count++;}
const common=cut(s1,'const NOINDENT_MARK','function noIndentRawToBody')+
 cut(s1,'function structuredIndentColumns','function structuredRerenderBounds')+
 cut(s3,'function inlineDiffWindow','function inlineForbiddenTagCount')+
 cut(s3,'function paragraphFormatParts','function insertParagraphSyntax')+
 cut(s2,'function structuredSoftBreakPlan','function handleStructuredEditEnter')+
 cut(s2,'function listIndentRaw','function applyListIndent');
const c=makeContext({console,Math,Number,String,Array,window:{},blocks:[],clamp:(n,a,b)=>Math.max(a,Math.min(b,n))});
vm.runInContext(common,c);
const call=(fn,...args)=>{c.args=args;return vm.runInContext(fn+'(...args)',c);};
for(const [raw,n,want] of [
 ['2. Beta',2,'2. ## Beta'],['2) #Beta',2,'2) ## Beta'],['- # Alpha',0,'- Alpha'],
 ['- ## Alpha ###',1,'- # Alpha'],['> - #Alpha',3,'> - ### Alpha'],
 ['- > ## Alpha',0,'- > Alpha'],['  - [x] ## Alpha',3,'  - [x] ### Alpha'],
 ['<!-- noindent -->Alpha',2,'<!-- noindent -->## Alpha'],
 ['> <!-- noindent -->#Alpha',0,'> <!-- noindent -->Alpha'],
 ['  ## Alpha',0,'  Alpha'],['- <span>Alpha</span>',2,'- ## <span>Alpha</span>'],
 ['- $x+y$ and **text**',2,'- ## $x+y$ and **text**']
])eq(call('paragraphHeadingRaw',raw,n),want,'heading '+raw);
for(const [raw,kind,want] of [
 ['2) ## Beta','ul','- ## Beta'],['- ## Beta','ol','1. ## Beta'],
 ['> 2) ## Beta','task','> - [ ] ## Beta'],['- [x] ## Beta','ul','- ## Beta'],
 ['- ## Beta','ul','## Beta'],['2. ## Beta','ol','## Beta'],
 ['> - ## Beta','ul','> ## Beta'],['- [x] ## Beta','task','## Beta'],
 ['+ ## Beta','task','+ [ ] ## Beta']
])eq(call('paragraphListRaw',raw,kind),want,'list '+raw);
eq(call('paragraphQuoteRaw','- ## Beta'),'> - ## Beta','quote keeps list/heading');
eq(call('paragraphQuoteRaw','> - ## Beta'),'- ## Beta','unquote keeps list/heading');
eq(call('blockCommandMapSelection','2. Beta','2. ## Beta',{i:1,start:3,end:7,backward:true,rendered:true}),
 {i:1,start:6,end:10,backward:true,rendered:true},'selection follows inner prefix');
for(const [raw,want] of [['\t- Child','- Child'],[' \t- Child',' - Child'],['  - Child','- Child'],['    - Child','  - Child']])
 eq(call('listIndentRaw',raw,true),want,'outdent two columns '+raw);
c.blocks=['- Parent','\t- Child','\t\t- Grandchild'];
const tx=call('structuredShiftListSubtree',1,true);
eq(Array.from(c.blocks),['- Parent','- Child','\t- Grandchild'],'tab subtree outdent');
eq(tx.delta,-1,'tab caret moves one raw character');
eq(call('structuredCanShiftListSubtree',0,true),false,'root outdent is not an undo unit');
for(const [raw,start,want] of [
 ['- AlphaBeta',7,{head:'- Alpha',next:'  Beta',offset:2}],
 ['12) AlphaBeta',9,{head:'12) Alpha',next:'    Beta',offset:4}],
 ['> AlphaBeta',7,{head:'> Alpha',next:'> Beta',offset:2}],
 ['> 12) ## AlphaBeta',14,{head:'> 12) ## Alpha',next:'>     Beta',offset:6}],
 ['- [x] AlphaBeta',11,{head:'- [x] Alpha',next:'      Beta',offset:6}]
])eq(call('structuredSoftBreakPlan',raw,start),want,'soft continuation '+raw);
eq(call('structuredSoftBreakPlan','- AlphaBeta',2,7),{head:'- ',next:'  Beta',offset:2},'soft break replaces selected contents');
/* Execute real command routing against a CP162-shaped source mapping. */
function routingFixture(backward=false){
 const el=i=>({i,nodeType:1,rawBase:0,sourceIndex:i,textContent:'',classList:{contains:()=>false}});
 const editor={children:[el(0),el(1),el(2),el(3)]},node={sourceIndex:1,rawBase:3,nodeType:3};
 let selection={rangeCount:1,isCollapsed:false,anchorNode:node,focusNode:node,anchorOffset:backward?4:0,focusOffset:backward?0:4,
  setBaseAndExtent(){},getRangeAt(){return {startContainer:node,endContainer:node,startOffset:0,endOffset:4};}};
 const activations=[],undo=[],restored=[];
 const context=makeContext({window:{__CP162_CONTAINER_AST__:{pointToRaw:(n,o)=>({i:n.sourceIndex,off:n.rawBase+o})}},
  blocks:['1. Alpha','2. Beta','','- Gamma'],editor,settings:{srcmode:false},composing:false,peIndex:-1,mathEditEl:null,mathEditInfo:null,
  activeIndex:-1,suppressSel:0,document:{activeElement:null},$:()=>null,getSelection:()=>selection,blockType:()=> 'ol',
  clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),TT:a=>a,toast:msg=>{throw Error(msg);},
  requestAnimationFrame:fn=>fn(),getRawText:el=>el.textContent,
  activate(i,off){activations.push(i);context.activeIndex=i;editor.children[i].textContent=context.blocks[i];selection={...selection,isCollapsed:true,anchorNode:editor.children[i],focusNode:editor.children[i],anchorOffset:off,focusOffset:off};},
  offsetInBlock:(el,n,o)=>o,setCaretRange(el,a,b){selection={...selection,isCollapsed:a===b,anchorNode:el,focusNode:el,anchorOffset:a,focusOffset:b};},
  renderBlockHTML:x=>x,activeClassFor:()=> 'block active',markUndoPlace(){},pushUndo(){undo.push({blocks:Array.from(context.blocks),selection:vm.runInContext('captureBlockCommandSelection()',context)});},
  inlineRestoreRenderedSelection(el,raw,a,b){restored.push({i:el.i,raw,start:a,end:b});return true;},
  onEdited(){},updateBlockInfo(){},schedulePaginate(){},structuredRerenderBounds(){}
 });
 vm.runInContext(common,context);
 vm.runInContext('cmdHeading(2)()',context);
 return {context,activations,undo,restored};
}
for(const backward of [false,true]){
 const t=routingFixture(backward);
 eq(Array.from(t.context.blocks),['1. Alpha','2. ## Beta','','- Gamma'],'projected selected item '+backward);
 eq(t.activations,[1],'detach selected source only '+backward);
 eq(t.undo.length,1,'single command undo unit '+backward);
 eq(t.undo[0].blocks,['1. Alpha','2. Beta','','- Gamma'],'undo starts before format '+backward);
 eq(t.restored,[{i:1,raw:'2. ## Beta',start:6,end:10}],'body range retained '+backward);
}
/* Protected standalone blocks are rejected before the transformer runs. */
for(const kind of ['code','math','html','table','meta']){
 const t=routingFixture();t.context.blockType=()=>kind;t.context.blocks=['    literal'];t.context.window={};
 t.context.toast=()=>{};t.context.structuredListBounds=()=>null;
 eq(vm.runInContext("blockCommandAllowed('    literal',0)",t.context),false,'protected '+kind);
}
/* Follow-up Shift+Enter on an already-created continuation uses its owner,
   creates one undo unit, and resumes the new source line rather than a list item. */
{
 let applied=0,begun=null;
 const editor={children:[{textContent:'- Alpha'},{textContent:'  Beta'}]};
 const z=makeContext({window:{__CP162_CONTAINER_AST__:{apply(){applied++;}},__CP162_CONTAINER_EDIT__:{context:{i:1,ownerType:'list_item',lineStart:2},begin(i,off){begun={i,off};return true;}}},
  blocks:['- Alpha','  Beta'],activeIndex:1,editor,mathEditEl:null,mathEditInfo:null,undoStack:[],
  settings:{typewriter:false},getRawText:el=>el.textContent,caretOffsetIn:()=>6,blockType:()=> 'p',
  captureBlockCommandSelection:()=>({i:1,start:6,end:6,backward:false,rendered:false}),
  markUndoPlace(){},pushUndo(){z.undoStack.push({md:Array.from(z.blocks).join('\n')});},
  insertBlockAfter(i,raw){z.blocks.splice(i+1,0,raw);editor.children.splice(i+1,0,{textContent:raw});},
  renderBlockHTML:raw=>raw,onEdited(){},updateBlockInfo(){},schedulePaginate(){}
 });
 vm.runInContext(cut(s2,'function applyStructuredSoftBreak','function handleStructuredEditEnter')+cut(s2,'function handleEnter(shift)','function handleBackspace'),z);
 vm.runInContext('handleEnter(true)',z);
 eq(Array.from(z.blocks),['- Alpha','  Beta','  '],'repeated soft break keeps continuation');
 eq(z.undoStack.length,1,'soft break creates one undo unit');
 eq(z.undoStack[0].md,'- Alpha\n  Beta','soft break undo preserves source');
 eq(z.undoStack[0].blockSelection,{i:1,start:6,end:6,backward:false,rendered:false},'soft break keeps undo cursor');
 eq({applied,begun},{applied:1,begun:{i:2,off:2}},'continuation context is refreshed');
}
/* Excess ATX runs are literal text, including inside a container. */
for(const raw of ['####### Alpha','- ####### Alpha','> ####### Alpha','######### Alpha']){
 eq(call('paragraphHeadingRaw',raw,0),raw,'excess hashes remain literal '+raw);
 const p=call('paragraphFormatParts',raw);
 eq(call('paragraphHeadingRaw',raw,2),p.prefix+'## '+p.content,'H2 preserves excess hashes '+raw);
}
/* Generic Markdown code delimiters are checked by decoding payload semantics,
   independently from the HTML-to-Markdown serializer. */
const paste=makeContext({});
vm.runInContext(cut(s2,'function htmlUnescape','/* ============ CP81:')+cut(s2,'function htmlTableToModel',"editor.addEventListener('paste'"),paste);
const pasteCall=(fn,...a)=>{paste.a=a;return vm.runInContext(fn+'(...a)',paste);};
const tick=String.fromCharCode(96);
function decodeSpan(md){
 const m=md.match(new RegExp('^'+tick+'+'));assert(m,'code span opening');const n=m[0].length;
 assert(md.endsWith(tick.repeat(n)),'code span closing');let body=md.slice(n,-n).replace(/\n/g,' ');
 if(body.startsWith(' ')&&body.endsWith(' ')&&!/^ +$/.test(body))body=body.slice(1,-1);
 return body;
}
for(const [html,want] of [
 ['<code>a'+tick+'b</code>','a'+tick+'b'],['<code>'+tick+'edge'+tick+'</code>',tick+'edge'+tick],
 ['<code> a </code>',' a '],['<code>  </code>','  '],
 ['<code>a&lt;b&gt;&amp;c</code>','a<b>&c'],['<code>a\nb</code>','a b'],['<code style="white-space: pre">a\tb</code>','a\tb']
])eq(decodeSpan(pasteCall('htmlToMd',html)),want,'inline code content '+html);
for(const [body,lang] of [['line\n'+tick.repeat(3)+'\nend',''],['line\n'+tick.repeat(4)+'\nend','plaintext'],['\nfirst  \n\n\nlast\n','js']]){
 const html='<pre><code'+(lang?' class="language-'+lang+'"':'')+'>'+body+'</code></pre>';
 const md=pasteCall('htmlToMd',html),lines=md.split('\n'),open=lines.shift(),close=lines.pop(),mark=open.match(new RegExp('^'+tick+'+'))[0];
 eq(open.slice(mark.length),lang,'pre language retained');
 eq(close,mark,'pre has matching closing fence');
 assert(mark.length>=3&&mark.length>Math.max(0,...(body.match(new RegExp(tick+'+','g'))||[]).map(s=>s.length)));count++;
 eq(lines.join('\n')+'\n',body.endsWith('\n')?body:body+'\n','pre payload whitespace and delimiter content retained');
}
const table=pasteCall('htmlTableToModel','<table><tr><th>A</th><th>B</th></tr><tr><td><code> a </code></td><td><code>a'+tick+'b</code></td></tr></table>');
eq(decodeSpan(table.rows[1][0]),' a ','table code keeps edge spaces');
eq(decodeSpan(table.rows[1][1]),'a'+tick+'b','table code keeps backtick');
/* An indented-code descendant of a list is not an editable list marker. */
{
 const t=routingFixture();t.context.blocks=['- Parent','','        - Literal'];t.context.blockType=()=> 'code';
 t.context.window.__CP162_CONTAINER_EDIT__={contextFor:()=>({ownerType:'list_item',leafType:'indented_code'})};
 t.context.toast=()=>{};t.context.structuredListBounds=()=>({start:0,end:2});
 eq(vm.runInContext("blockCommandAllowed('        - Literal',2)",t.context),false,'list-owned code remains protected');
}
for(const [raw,n,wantStart,wantEnd] of [
 ['- # Alpha ###',2,5,10],['- ## Alpha ###',1,4,9],['- ## Alpha ###',0,2,7],
 ['> 2) # Alpha ###',2,8,13]
]){
 const before=raw.indexOf('Alpha'),after=call('paragraphHeadingRaw',raw,n);
 const mapped=call('blockCommandMapSelection',raw,after,{start:before,end:before+5,backward:false});
 eq({start:mapped.start,end:mapped.end,text:after.slice(mapped.start,mapped.end)},{start:wantStart,end:wantEnd,text:'Alpha'},'closing hashes retain body range '+raw);
}
/* A selected rendered pre must be rejected before source-owner lookup. */
{
 const t=routingFixture(),pre={};
 const host={closest:tag=>tag==='pre'?pre:null};
 t.context.editor.contains=node=>node===pre;
 t.context.getSelection=()=>({rangeCount:1,isCollapsed:false,anchorNode:{nodeType:3,parentElement:host},focusNode:{nodeType:3,parentElement:host}});
 t.context.toast=()=>{};
 eq(vm.runInContext('blockCommandSelectionTouchesCode()',t.context),true,'visible pre detected before owner lookup');
 const before=Array.from(t.context.blocks);
 eq(vm.runInContext('cmdHeading(2)()',t.context),false,'visible pre paragraph command refuses');
 eq(Array.from(t.context.blocks),before,'visible pre raw retained');
  vm.runInContext(cut(s3,'function inlineParagraphSelectionContext','window.__CP137_INLINE_TRANSACTION__'),t.context);
 t.context.inlineProtectedMessage=()=>{};
 eq(vm.runInContext('runInlineTransform(()=>{throw Error("must not transform code")},{kind:"bold"})',t.context),false,'visible pre inline command refuses');
}
/* Load the actual shared 01 scanner, not a parallel implementation. */
{
 const q=makeContext({clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),blockType:()=> 'p'});
 vm.runInContext(cut(s1,'function markdownCodeSpanInfo','const EMPH_RE_TRIPLE')+
  cut(s1,'const EMPH_RE_TRIPLE','function inlineMD')+
  cut(s1,'const NOINDENT_MARK','function noIndentToggleRaw')+
  cut(s1,'function structuredIndentColumns','function structuredRerenderBounds')+
  cut(s1,'function listHeadingParts','function structuredListInlineHTML')+
  cut(s1,'function structuredListHeadingInfo','function listCompatLeadingIndent')+
  cut(s3,'const HTML_INLINE_TAGS','function inlineFormatRanges')+
  cut(s3,'function inlineFormatRanges','function expandSelectionToRanges')+
  cut(s2,'function visibleToRaw','/* ---------- §5 區塊啟用'),q);
 const run=(expr,args)=>{q.args=args;return vm.runInContext(expr+'(...args)',q);};
 const edge=tick.repeat(2)+' '+tick+'edge'+tick+' '+tick.repeat(2);
 const parsed=run('inlineFormatRanges',[edge]),code=parsed.ranges.find(r=>r.kind==='code');
 eq({start:code.innerStart,end:code.innerEnd,text:edge.slice(code.innerStart,code.innerEnd)},{start:3,end:9,text:tick+'edge'+tick},'code ranges exclude only required padding');
 eq({left:parsed.syntax[2],payload:parsed.syntax[3],right:parsed.syntax[9]},{left:1,payload:0,right:1},'required padding is syntax; literal tick is data');
 eq(run('visibleToRaw',[edge,5]),8,'visible inline-code caret resolves before inner closing tick');
 const escaped=tick+'a'+String.fromCharCode(92)+tick;
 const slashParsed=run('inlineFormatRanges',[escaped]);
 eq(slashParsed.ranges.filter(r=>r.kind==='code').length,1,'backslash does not escape code closing delimiter');
 eq(slashParsed.syntax[2],0,'code backslash remains payload');
 eq(run('inlineFormatRanges',[String.fromCharCode(92)+tick+'literal'+tick]).ranges.filter(r=>r.kind==='code').length,0,'escaped opening delimiter stays literal');
 const crlf=tick+' a\r\nb '+tick,info=run('markdownCodeSpanInfo',[crlf,0]);
 eq({raw:info.toRaw(2),visible:info.toVisible(5)},{raw:5,visible:2},'shared UTF16 map handles CRLF');
 let caret=null;const el={isConnected:true},span={dataset:{si:'0'},replaceWith(){}};
 Object.assign(q,{blocks:[crlf],editor:{children:[el]},mathEditEl:null,mathEditInfo:null,suppressSel:0,
  blockElOf:()=>el,blockIndexOf:()=>0,styleRangesOf:()=>[{start:0,end:crlf.length,open:2,codeInfo:info}],
  exitTableEdit(){},deactivate(){},markUndoPlace(){},pushUndo(){},document:{createElement:()=>({})},editContextStamp:()=>({}),
  setCaret:(host,off)=>{caret=off;},requestAnimationFrame:fn=>fn()});
 vm.runInContext(cut(s2,'function startMathEdit','/* CP152：空結構編輯宿主'),q);
 q.span=span;vm.runInContext('startMathEdit(span,2)',q);
 eq(caret,5,'actual edit host uses codeInfo absolute-to-local caret');
}
{
 const t=routingFixture(),before=Array.from(t.context.blocks);
 t.context.mathEditEl={isConnected:true,contains:()=>false};
 t.context.mathEditInfo={i:1,raw:'2. Beta',start:3,end:7,blockEl:t.context.editor.children[1]};
 t.context.editContextValid=()=>true;t.context.commitMathEdit=()=>false;t.activations.length=0;
 eq(vm.runInContext('cmdHeading(1)()',t.context),false,'paragraph command honors refused host commit');
 eq(t.activations,[],'refused host commit does not replace its DOM');
 eq(Array.from(t.context.blocks),before,'refused host commit does not alter canonical source');
}
console.log(JSON.stringify({suite:'input-command-source',checks:count,passed:true}));
