'use strict';
/* Actual paragraph module + scanner + source consumers. DOM ownership and
   buffer-coordinate callbacks are explicit model doubles, not browser geometry. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),P=require('../src/shared/paragraph-view.js'),X=require('../src/shared/inline-scanner.js');
const source=n=>fs.readFileSync(path.join(root,'src/scripts/'+n+'.js'),'utf8'),s1=source('01'),s2=source('02'),s4=source('04');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
function element(tag='DIV',attrs={}){
 const n={nodeType:1,tagName:tag,attrs:{...attrs},dataset:{},childNodes:[],parentNode:null,parentElement:null,isConnected:true,
  classList:{contains:()=>false,add(){},remove(){}},getAttribute:k=>Object.prototype.hasOwnProperty.call(n.attrs,k)?n.attrs[k]:null,
  contains(q){for(let p=q;p;p=p.parentNode)if(p===n)return true;return false;},
  appendChild(q){q.parentNode=n;q.parentElement=n;n.childNodes.push(q);return q;},
  replaceWith(q){const p=n.parentNode;assert(p);const i=p.childNodes.indexOf(n);p.childNodes[i]=q;q.parentNode=p;q.parentElement=p;n.parentNode=null;n.parentElement=null;},
  querySelector(selector){const m=selector.match(/^\[data-si="(\d+)"\]$/);let found=null;const walk=q=>{if(m&&q.getAttribute&&q.getAttribute('data-si')===m[1])found=found||q;for(const c of q.childNodes||[])walk(c);};walk(n);return found;}};
 for(const [k,v]of Object.entries(attrs))if(k==='data-si')n.dataset.si=v;
 return n;
}
function text(data,base){return {nodeType:3,data,bufferBase:base,childNodes:[],parentNode:null,parentElement:null};}
let checks=0;const failures=[];function check(label,fn){checks++;try{fn();}catch(e){failures.push({label,error:e.message});}}
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 const rows=['![P](u)','first','second','A [X](u) Z'],rootDOM=element(),owners=rows.map(()=>element());
 for(const o of owners)rootDOM.appendChild(o);rootDOM.children=owners;
 const state={fileId:'docA',modeKey:'md',policyKey:'native',epoch:1},events=[];
 const c=vm.createContext({EKInlineSyntax:X,EKParagraphView:P,window:{},Math,Number,String,Array,Map,Set,Uint8Array,blocks:rows.slice(),editor:rootDOM,
  mdMetaEnabledHere:()=>false,isTwThesisTheme:()=>false,sanitizeTag:x=>x,blockType:()=> 'p',activeIndex:-1,peIndex:-1,activeId:'docA',settings:{srcmode:false},
  mathEditEl:null,mathEditInfo:null,suppressSel:0,undoStack:[],TT:x=>x,toast:()=>events.push('toast'),
  document:{activeElement:null,createElement:()=>element('SPAN')},requestAnimationFrame:fn=>fn(),
  blockElOf(node){for(let p=node;p;p=p.parentNode)if(owners.includes(p))return p;return null;},
  blockIndexOf:el=>owners.indexOf(el),offsetInBlock:(el,node,off)=>off,renderedPointToRaw:()=>{throw Error('legacy root fallback');},
  getRawText:el=>el.textContent||'',exitTableEdit(){},deactivate(){},editContextStamp:i=>({i}),setCaret:(host,off)=>{c.caret=off;},
  markUndoPlace(){},pushUndo(){events.push('undo');c.undoStack.push({blocks:Array.from(c.blocks)});}});
 vm.runInContext(cut(s1,'function markdownCodeSpanInfo','const EMPH_RE_TRIPLE')+
  cut(s1,'const EMPH_RE_TRIPLE','function inlineMD')+cut(s1,'function mathRangesOf','/* ---------- §2c')+
  cut(s2,'function paragraphBindingCall','function visibleToRaw')+
  cut(s2,'function startMathEdit','/* CP152：空結構編輯宿主')+
  cut(s4,'function srcRawLocalFromDomPoint','function srcCaretPointAt')+
  cut(s4,'function paperRawToDomPoint','function paperCaretRect'),c);
 const plan=P.createPlan(c.blocks.map((text,i)=>({i,a:0,text})),{mode:'md',policyKey:'native'});
 plan.tokens=X.scan(plan.text,{spaceDestination:true,math:{dollar:true,display:true,legacy:true}}).tokens;
 plan.styles=c.styleRangesOf(plan.text);plan.maths=c.mathRangesOf(plan.text);
 const host=owners[0].appendChild(element('P',{'data-cp191-paragraph':'fixture'}));
 host.appendChild(element('IMG',{'data-si':'0'}));
 const linkLexeme=plan.tokens.find(t=>t.kind==='link'),linkId=plan.styles.findIndex(t=>t.linkInfo);
 host.appendChild(text('\nfirst\nsecond\nA ',7));
 const link=host.appendChild(element('A',{'data-si':String(linkId)})),label=link.appendChild(text('X',linkLexeme.label.start));
 host.appendChild(text(' Z',linkLexeme.end));
 let runtime;
 runtime=P.createRuntime({getState:()=>state,getRows:()=>c.blocks,getOwner:i=>owners[i],getRoot:()=>rootDOM,
  mapPoint:(b,node,off)=>Number.isFinite(node.bufferBase)?node.bufferBase+off:null,
  mapOffset:(b,off)=>off>=linkLexeme.label.start&&off<=linkLexeme.label.end?{node:label,off:off-linkLexeme.label.start}:null,
  suspend(i){events.push('suspend:'+i);runtime.unregister(host);owners[0].childNodes=[];host.parentNode=null;host.parentElement=null;
   const r=c.styleRangesOf(c.blocks[i]),id=r.findIndex(t=>t.start===2&&t.end===8);
   const fresh=owners[i].appendChild(element('A',{'data-si':String(id)}));fresh.appendChild(text('X',3));return {handled:true,stale:false,element:owners[i]};}});
 runtime.register(host,plan);c.window.__CP191_PARAGRAPH_VIEW__=runtime;
 c.getSelection=()=>({rangeCount:1,getRangeAt:()=>({startContainer:label,startOffset:1})});
 c.outer=owners[0];c.row=owners[3];c.label=label;c.link=link;c.point={node:label,off:1};c.raw=c.blocks[3];
 return {c,plan,runtime,state,events,host,label,link,owners};
}
check('actual module source pieces and registry use complete paragraph indices',()=>{
 const f=fixture(),r=f.runtime.tokenAtElement(f.link);
 assert.equal(r.token.kind,'link');assert.deepEqual(r.token.singleSource,{i:3,start:2,end:8});
 assert.equal(f.link.dataset.si,'1');assert.equal(f.c.styleRangesOf(f.c.blocks[3]).findIndex(r=>r.linkInfo),0);
});
check('actual runtime plus Source consumer retain i=3 under owner row zero',()=>{
 const f=fixture();assert.deepEqual(plain(vm.runInContext('srcRawLocalFromDomPoint(outer,label,1)',f.c)),{i:3,off:4});
});
check('actual runtime inverse keeps Paper/source scope on the canonical row',()=>{
 const f=fixture(),p=vm.runInContext('paperRawToDomPoint(row,raw,4)',f.c);assert.equal(p.node,f.label);assert.equal(p.off,1);
});
check('actual runtime stale file rejects both Source and inverse mapping',()=>{
 const f=fixture();f.state.fileId='docB';
 assert.deepEqual(plain(vm.runInContext('srcRawLocalFromDomPoint(outer,label,1)',f.c)),{stale:true});
 assert.equal(vm.runInContext('paperRawToDomPoint(row,raw,4)',f.c),null);
});
check('actual token registry suspension gives local link host the canonical owner',()=>{
 const f=fixture();assert.equal(vm.runInContext('startMathEdit(link,1,point)',f.c),true);
 assert.equal(f.c.mathEditInfo.i,3);assert.equal(f.c.mathEditInfo.blockEl,f.owners[3]);assert.equal(f.c.mathEditEl.textContent,'[X](u)');
 assert.equal(f.c.caret,2);assert.deepEqual(f.events,['suspend:3','undo']);
 assert.deepEqual(plain(f.c.undoStack[0].blockSelection),{i:3,start:4,end:4,backward:false,rendered:true});
 assert.equal(f.runtime.pointToSource(f.label,1).stale,true);
 assert.deepEqual(Array.from(f.c.blocks),['![P](u)','first','second','A [X](u) Z']);
});

function plainMapContext(){
 const f=fixture();
 vm.runInContext(cut(s1,'const escapeHtml = s =>','/* ---------- CP14')+
  cut(s1,'const HTML_TAGS = {','/* §2b Math rendering')+
  cut(s2,'function plainSegVisMap','/* ---------- CP30'),f.c);
 return f;
}
check('actual plain map parses quoted HTML attributes with UTF16 text',()=>{
 const f=plainMapContext(),raw='A <abbr title="a > b">中😀</abbr> Z';f.c.sample=raw;
 const map=vm.runInContext('plainSegVisMap(sample)',f.c);
 assert.equal(map.total,7);assert.equal(map.toRaw(3),raw.indexOf('中')+1);assert.equal(map.toVisible(raw.indexOf('中')+1),3);
});
check('actual entity decoder supplies full UTF16 visible lengths',()=>{
 const f=plainMapContext();
 for(const [raw,value]of [['&#x1F600;','😀'],['&NotEqualTilde;','\u2242\u0338'],['&amp;','&'],['&DefinitelyUnknown;','&DefinitelyUnknown;']]){
  f.c.sample=raw;const map=vm.runInContext('plainSegVisMap(sample)',f.c);
  assert.equal(map.total,value.length);assert.equal(map.toRaw(value.length),raw.length);assert.equal(map.toVisible(raw.length),value.length);
 }
});
for(const nested of [false,true])check('whole-buffer mapper forwards optional plainMap through nested='+nested,()=>{
 const f=plainMapContext(),host=element('P'),strong=element('STRONG',{'data-si':'0'}),n=text('AB',0),raw=nested?'**A  \nB**':'A  \nB';
 if(nested){host.appendChild(strong);strong.appendChild(n);strong.textContent='AB';}else host.appendChild(n);
 host.textContent='AB';
 vm.runInContext(cut(s4,'function paperNestedTokenBases','function paperHeadingProjection')+
  cut(s4,'function paperCodeTokenInfo','function paperPointToRaw')+
  cut(s4,'function paperRawToVisible','function paperTextPoint'),f.c);
 const seen=[];
 Object.assign(f.c,{host,n,raw,styleRangesOf:s=>nested&&s===raw?[{start:0,end:raw.length,open:2}]:[],mathRangesOf:()=>[],
  paperMappedPlainNodesBetween:()=>[n],paperTextPoint:(nodes,off)=>({node:nodes[0],off}),
  options:{plainMap:s=>{seen.push(s);return {total:2,toRaw:vis=>vis>=2?5:Math.max(0,vis),toVisible:off=>off>=5?2:off>0?1:0};}},
  document:{createRange:()=>({setStart(){},setEnd(){},selectNodeContents(){},toString:()=> 'AB'})}});
 const point=vm.runInContext('paperMappedRawToDomPoint(host,raw,raw.length-(raw.startsWith("**")?2:0),0,0,options)',f.c);
 assert.equal(point.node,n);assert.equal(point.off,2);
 assert.equal(vm.runInContext('paperMappedDomToRaw(host,raw,n,2,0,0,undefined,options)',f.c),nested?7:5);
 assert(seen.includes('A  \nB'));assert(seen.every(s=>s==='A  \nB'));
});
console.log(JSON.stringify({suite:'paragraph-input-actual-runtime',checks,passed:checks-failures.length,failed:failures.length,failures,
 scope:'Actual neutral scanner, paragraph plan/runtime, style registry and 02/04 consumers; explicit model DOM and buffer maps, no browser geometry claim'}));
process.exitCode=failures.length?1:0;
