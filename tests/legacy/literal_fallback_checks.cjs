#!/usr/bin/env node
'use strict';
// Actual current source functions; no rewriting/patching of function text.
// Minimal DOM Range/TreeWalker protocol model, not browser layout/IME validation.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=path.resolve(__dirname,'../src/scripts'),s=fs.readFileSync(path.join(src,'01.js'),'utf8'),w=fs.readFileSync(path.join(src,'06.js'),'utf8');
const X=require('../src/shared/inline-scanner.js'),V=require('../src/shared/paragraph-view.js');
function cut(text,a,z){const i=text.indexOf(a),j=text.indexOf(z,i+a.length);assert(i>=0&&j>i,a);return text.slice(i,j);}
function fn(text,name){const line=text.match(new RegExp('^function '+name+'[^\\n]*','m'));if(line&&line[0].endsWith('}'))return line[0];const m=text.match(new RegExp('^function '+name+'\\([^]*?^\\}','m'));assert(m,name);return m[0];}
const c=vm.createContext({cp191ExportContext:null,EKInlineSyntax:X,EKParagraphView:V,window:{EKInlineSyntax:X,EKParagraphView:V},console,settings:{theme:'github',srcmode:false,mdMetaPilot:false},blocks:[],activeFile:()=>({id:'model'}),isTwThesisTheme:()=>false,citeLink:n=>n,katex:{renderToString:()=> 'M'}});
vm.runInContext([
 cut(s,'const escapeHtml = s =>','/* ---------- CP14'),cut(s,'function mdMetaThemeEligible(theme){','/* PDF 疊繪用'),
 cut(s,'const HTML_TAGS = {','/* §2b Math rendering'),cut(s,'const CP176_MATH_CACHE = new Map();','/* ---------- §2c'),
 ['cp162Clamp','cp162Doc','cp162RawOffset','cp162Virtual','cp162LineSegment'].map(n=>fn(w,n)).join('\n'),
 cut(w,'function cp162NodeAttrs(n){','function cp162RenderHeading(n){'),
 ['cp162FragmentFor','cp162PointToRaw','cp162RawToDomPoint'].map(n=>fn(w,n)).join('\n'),
 cut(w,'runInlineTransform=function(transformer,options){','cmdCopyMD=function()')
].join('\n'),c,{timeout:2000});
const checks=[];function test(id,body){try{body();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.message});}}
const plain=x=>JSON.parse(JSON.stringify(x));
function paragraph(rows,starts){let norm=0;return {type:'paragraph',id:'literal-test',lines:rows.map((raw,i)=>{const record={index:i,raw,normStart:norm,normEnd:norm+raw.length};norm+=raw.length+1;return c.cp162Virtual(record,starts?starts[i]:0);})};}
const rows=['> <strong>中😀 &copy; **X** `z` '+('a'.repeat(135000)), '> '+('b'.repeat(135000))+'</strong>'],before=rows.slice(),html=c.cp162RenderParagraph(paragraph(rows,[2,2]));
const specs=Array.from(html.matchAll(/<span class="([^"]*cp162-source-fragment[^"]*)" data-cp162-source-index="(\d+)" data-cp162-source-start="(\d+)" data-cp162-source-end="(\d+)"/g),m=>({classes:m[1],i:+m[2],a:+m[3],z:+m[4]}));
const fragments=specs.map(q=>{
 const text=rows[q.i].slice(q.a,q.z),f={nodeType:1,literal:true,dataset:{cp162SourceIndex:String(q.i),cp162SourceStart:String(q.a),cp162SourceEnd:String(q.z)}};
 f.classList={contains:name=>name==='cp190-literal'&&f.literal};f.nodes=[text.slice(0,10),text.slice(10)].filter(Boolean).map(data=>({nodeType:3,data,parentElement:f}));f.childNodes=f.nodes;f.textContent=text;
 f.closest=selector=>selector==='.cp162-source-fragment'||selector==='.cp162-source-fragment.cp190-literal'&&f.literal?f:null;return f;
});
let paperCalls=0,renderedCalls=0;const calls=[],messages=[];
c.blocks=rows;c.NodeFilter={SHOW_TEXT:4};c.editor={contains:()=>true,querySelectorAll:selector=>{if(selector==='[data-cp190-inline-code]')return [];const m=selector.match(/source-index="(\d+)"/);return m?fragments.filter(f=>+f.dataset.cp162SourceIndex===+m[1]):[];}};
c.document={createRange:()=>{let selected=null,target=null,off=0;return {selectNodeContents(el){selected=el;},setEnd(node,n){target=node;off=n;},toString(){if(target===selected)return selected.nodes.slice(0,off).map(n=>n.data).join('');const i=selected.nodes.indexOf(target);assert(i>=0);return selected.nodes.slice(0,i).map(n=>n.data).join('')+target.data.slice(0,off);}};},createTreeWalker:el=>{let i=0;return {nextNode:()=>el.nodes[i++]||null};}};
c.renderedPointToRaw=()=>{renderedCalls++;return {off:0};};c.paperRawToDomPoint=()=>{paperCalls++;return {node:fragments[0].nodes[0],off:0};};
let selection={anchorNode:fragments[0]?.nodes[0],focusNode:fragments[0]?.nodes[0]};
c.getSelection=()=>selection;c.TT=x=>x;c.toast=x=>messages.push(x);c.inlineProtectedMessage=()=>messages.push('code-protected');c.blockCommandSelectionTouchesCode=()=>false;
c.mathEditEl=null;c.mathEditInfo=null;c.cp162Orig={runInlineTransform:(transformer,options)=>{calls.push({transformer,options});return 'forwarded';}};
c.cp162SelectionRawRange=()=>null;c.cp162ColorSelectionRawRange=()=>null;
function logical(f,node,off){if(node===f)return f.nodes.slice(0,off).reduce((v,n)=>v+n.data.length,0);const k=f.nodes.indexOf(node);assert(k>=0);return f.nodes.slice(0,k).reduce((v,n)=>v+n.data.length,0)+off;}
test('current-fallback-preserves-source-fragments-escape-and-softbreak',()=>{assert.equal(specs.length,2);assert(specs.every(q=>q.classes.includes('cp190-literal')&&q.a===2));assert(html.includes('&lt;strong&gt;'));assert(!html.includes('<strong>'));assert(!html.includes('<code'));assert(!/data-(si|mi)=/.test(html));assert(html.includes('cp162-softbreak'));assert.deepEqual(rows,before);});
test('current-literal-UTF16-raw-DOM-roundtrip-both-records',()=>{
 let count=0;for(const f of fragments){const i=+f.dataset.cp162SourceIndex,a=+f.dataset.cp162SourceStart,z=+f.dataset.cp162SourceEnd;for(const off of [a,a+1,a+8,a+9,a+10,a+11,a+18,z-1,z]){const p=c.cp162RawToDomPoint(i,off);assert.equal(logical(f,p.node,p.off),off-a);assert.deepEqual(plain(c.cp162PointToRaw(p.node,p.off)),{i,off});count++;}}
 assert.equal(count,18);assert.equal(paperCalls,0);assert.equal(renderedCalls,0);
});
test('normal-mapper-negative-controls-show-literal-bypass-is-active',()=>{
 const f=fragments[0];f.literal=false;try{const a=+f.dataset.cp162SourceStart,p=c.cp162PointToRaw(f.nodes[0],5);assert.notEqual(p.off,a+5);const before=paperCalls,q=c.cp162RawToDomPoint(0,a+5);assert.equal(paperCalls,before+1);assert.notEqual(logical(f,q.node,q.off),5);}finally{f.literal=true;}
});
test('literal-HTML-roundtrip-keeps-entity-spelling-and-surrogate-units',()=>{const raw='<strong>中😀 &copy; **X** `z`';c.raw=raw;const encoded=vm.runInContext('escapeHtml(raw)',c),decoded=X.decodeEntities(encoded);assert(decoded.ok);assert.equal(decoded.value,raw);assert.equal(decoded.value.length,raw.length);});
test('nonfallback-routes-retain-existing-per-fragment-and-code-rendering',()=>{
 const h=c.cp162RenderParagraph(paragraph(['**First**','**Second**']));assert.equal((h.match(/<strong\b/g)||[]).length,2);assert.deepEqual(Array.from(h.matchAll(/data-si="(\d+)"/g),m=>+m[1]),[0,1]);assert(!h.includes('cp190-literal'));
 const code=c.cp162RenderParagraph(paragraph(['`A','B`']));assert(code.includes('data-cp190-inline-code'));assert(code.includes('A\nB'));assert(!code.includes('cp190-literal'));
});
test('format-and-color-refuse-rendered-literal-before-special-mappers',()=>{
 calls.length=0;messages.length=0;c.settings.srcmode=false;c.cp162ColorSelectionRawRange=()=>{throw Error('must reject before color mapping');};c.cp162SelectionRawRange=()=>{throw Error('must reject before source selection');};
 for(const kind of ['bold','color'])assert.equal(c.runInlineTransform(()=>{throw Error('must not run');},{kind}),false);assert.equal(calls.length,0);assert.equal(messages.length,2);assert(messages.every(m=>m.includes('原稿模式')));
});
test('source-mode-does-not-intercept-literal-format-or-color',()=>{
 calls.length=0;messages.length=0;c.settings.srcmode=true;c.cp162ColorSelectionRawRange=()=>null;c.cp162SelectionRawRange=()=>null;for(const kind of ['bold','color'])assert.equal(c.runInlineTransform(()=>{}, {kind}),'forwarded');assert.equal(calls.length,2);assert.equal(messages.length,0);
});
test('normal-rendered-selection-is-not-intercepted',()=>{
 calls.length=0;messages.length=0;c.settings.srcmode=false;selection={anchorNode:{nodeType:1,closest:()=>null},focusNode:{nodeType:1,closest:()=>null}};
 for(const kind of ['bold','color'])assert.equal(c.runInlineTransform(()=>{}, {kind}),'forwarded');assert.equal(calls.length,2);assert.equal(messages.length,0);
});
console.log(JSON.stringify({suite:'literal-fallback-source-model',checks:checks.length,passed:checks.every(q=>q.passed),failures:checks.filter(q=>!q.passed),scope:'Actual source functions with minimal DOM protocol stubs; no browser layout/IME assertion'}));process.exitCode=checks.every(q=>q.passed)?0:1;
