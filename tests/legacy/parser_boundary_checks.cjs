#!/usr/bin/env node
'use strict';
// Real source contracts for exact list offsets, math boundaries and REVTeX semantics.
// No DOM, TeX engine, package install, generated product or filesystem scratch is needed.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
const { loadPipeline, loadLeft } = require('./revtex_emit_checks.cjs');
const {loadSharedInline}=require('./shared_inline_loader.cjs');
const args = process.argv.slice(2), arg = name => { const i=args.indexOf(name); return i<0?null:args[i+1]; };
const src = path.resolve(arg('--src') || path.join(__dirname,'../src/scripts'));
const only = new Set((arg('--only') || '').split(',').filter(Boolean));
const read = n => fs.readFileSync(path.join(src,n+'.js'),'utf8');
const s = read('01'), left = loadLeft(src), pipeline = loadPipeline(src);
function between(text, start, end) {
  const a=text.indexOf(start), b=text.indexOf(end,a+start.length);
  assert(a>=0 && b>a, 'source boundary missing: '+start); return text.slice(a,b);
}
const context = { EKInlineSyntax:require(path.join(src,'../shared/inline-scanner.js')),console, toast:()=>{}, setTimeout:()=>0, isTwThesisTheme:()=>false, citeLink:n=>n, katex:{renderToString:t=>'M('+t+')'}, settings:{theme:'github',srcmode:false,txnCore:true}, window:{},
  splitTableRow:left.splitRow, tableLayoutParts:raw=>({body:raw,hasMeta:false}) };
vm.createContext(context);
loadSharedInline(src,context);
const code = [
  between(s,'const escapeHtml = s =>','/* ---------- CP14'),
  between(s,'function mdMetaThemeEligible(theme){','/* PDF 疊繪用'),
  between(s,'const HTML_TAGS = {','/* §2b Math rendering'),
  between(s,'const CP176_MATH_CACHE = new Map();','/* ---------- §2c'),
  between(s,'const LL_CORE_VERSION =','/* CP98_LOSSLESS_CORE_END */'),
  between(s,'const RAW_INTEGRITY_PUNCT =','const losslessDocs = new Map();'),
  between(s,'function losslessEnabled(){','function losslessActiveDoc(){'),
  between(s,'const RE = {','/* CP91/CP92'),
  between(s,'function blockType(src){','/* CP152'),
  between(s,'function structuredIndentColumns(s){','/* CP154'),
  between(s,'function listHeadingParts(text){','function listCompatLeadingIndent(raw){'),
  between(s,'const TXN_CORE_VERSION =','/* CP100B_UNDO_TXN_END */'),
  between(read('04'),'function paperCodeTokenInfo(raw,r){','function paperPointToRaw(')
].join('\n');
vm.runInContext(code+`
this.api={parts:structuredBlockParts,heading:structuredListHeadingInfo,split:splitToBlocks,
  type:blockType,math:mathSourceParts,close:isMathClose,create:s=>new LosslessMarkdownDocument(s),
  inline:inlineMD,styleRanges:styleRangesOf,codeInfo:typeof markdownCodeSpanInfo==='function'?markdownCodeSpanInfo:null,
  codeSpans:typeof markdownCodeSpans==='function'?markdownCodeSpans:null};
const fixtureFile={id:'fixture',content:''};
const losslessDocs=new Map();
const activeFile=()=>fixtureFile;
const losslessActiveDoc=()=>losslessDocs.get('fixture');
const applied=[];
const applySnapshot=s=>applied.push(s);
this.prepareTransaction=(before,after)=>{
  applied.length=0;txnMarks.length=0;txnRedo.length=0;txnLogs.clear();
  fixtureFile.content=after;losslessDocs.set('fixture',new LosslessMarkdownDocument(after));
  const t=txnFromRawDiff('fixture',before,after,'fixture');
  if(t){t.beforeHash=txnHashOf(before);t.afterHash=txnHashOf(after);}
  txnLogs.set('fixture',{list:t?[t]:[],lastSelAfter:null});
  txnMarks.push({fileId:'fixture',len:0,hash:txnHashOf(before)});
};
this.undo=txnPerformUndo;this.redo=txnPerformRedo;this.paperCodeBounds=paperStyleInnerBounds;
this.applied=()=>applied;this.raw=()=>fixtureFile.content;
this.openBefore06=raw=>{const file={id:'startup',name:'startup.md',content:raw};losslessDocForFile(file);return file.content;};
`,context,{timeout:2000});
const E=context.api, plain=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const tests=[];const test=(id,fn)=>tests.push({id,fn});

test('C13-exact-list-prefix-and-heading-caret',()=>{
  const fixtures=[
    {raw:'-   # Alpha',prefix:'-   ',start:4,heading:6},
    {raw:'2.   ## Beta',prefix:'2.   ',start:5,heading:8},
    {raw:'-\t# Alpha',prefix:'-\t',start:2,heading:4},
    {raw:'-   [x]   Alpha',prefix:'-   [x]   ',start:10}
  ];
  for(const f of fixtures){
    const p=E.parts(f.raw);assert.equal(p.prefix,f.prefix,f.raw);assert.equal(p.contentStart,f.start,f.raw);
    assert.equal(f.raw.slice(p.contentStart),p.content,'content offset must refer to original raw');
    if(f.heading!==undefined){const h=E.heading(f.raw,p);assert.equal(h.rawContentStart,f.heading);
      const end=h.rawContentStart+h.content.length;
      assert.equal(f.raw.slice(0,end)+'Z'+f.raw.slice(end),f.raw+'Z','typing at visible heading end appends');}
  }
});

test('math-multiple-attrs-do-not-swallow-next-paragraph',()=>{
  const md='$$x=1$$ {#eq:x} {-}\n\nNext';
  assert.deepEqual(Array.from(E.split(md)),['$$x=1$$ {#eq:x} {-}','','Next']);
  assert.equal(E.close('x=1$$ {#eq:x} {-}'),true);
  const m=E.math('$$x=1$$ {#eq:x} {-}','block');assert.equal(m.tex,'x=1');assert.equal(m.closed,true);
  const doc=E.create(md);assert.deepEqual(Array.from(doc.nodeMap(),n=>n.type),['math','blank','paragraph']);
  assert.equal(doc.serialize(),md);assert.equal(doc.validate().ok,true);
});

test('unclosed-dollar-block-load-is-literal-and-does-not-consume-prose',()=>{
  for(const raw of ['$$\nx=1','$$\nx=1\n\nNext paragraph.\n\n# Heading']){
    const blocks=Array.from(E.split(raw));assert.equal(blocks.join('\n'),raw);
    assert(!blocks.some(b=>E.type(b)==='math'),'unclosed input must not install a math renderer');
    assert.equal(E.type(raw),'p');const doc=E.create(raw);
    assert(!doc.nodeMap().some(n=>n.type==='math'));assert.equal(doc.serialize(),raw);assert.equal(doc.validate().ok,true);
    const ast=pipeline.P.parse(raw);assert.equal(ast.stats.mathBlock,0);
    const tex=pipeline.emit(raw,{},'submission').tex;
    assert(tex.includes('\\$\\$'));assert(tex.includes('x=1'));assert(!tex.includes('\\begin{equation}'));
    if(raw.includes('Next'))assert(tex.includes('Next paragraph.'));
  }
});

test('unclosed-dollar-opener-does-not-absorb-a-later-self-contained-equation',()=>{
  const raw='$$\nx=1\n\nNext\n\n$$y=2$$ {#eq:y}';
  assert.deepEqual(Array.from(E.split(raw)),['$$','x=1','','Next','','$$y=2$$ {#eq:y}']);
  const ast=pipeline.P.parse(raw);assert.equal(ast.stats.mathBlock,1);
  const math=ast.blocks.find(b=>b.type==='math_block');assert.equal(math.tex,'y=2');
  assert.equal(math.label,'eq:y');assert(pipeline.P.plainText(ast.blocks).includes('Next'));
});

test('math-enter-autopair-and-closed-block-still-work',()=>{
  const el={textContent:'$$',className:''};let caret=-1,edits=0,undos=0;
  const z=vm.createContext({window:{},settings:{typewriter:false},activeIndex:0,blocks:['$$'],editor:{children:[el]},
    getRawText:e=>e.textContent,caretOffsetIn:()=>2,blockType:E.type,pushUndo:()=>undos++,
    setCaret:(e,n)=>caret=n,onEdited:()=>edits++,splitMarks:(raw,a,b)=>[raw.slice(0,a),raw.slice(b)]});
  vm.runInContext(between(s,'const RE = {','function markdownFenceOpen(line){')+
    between(read('02'),'function handleEnter(shift){','function handleBackspace(){'),z);
  vm.runInContext('handleEnter(false)',z);
  assert.equal(z.blocks[0],'$$\n\n$$');assert.equal(caret,3);assert.equal(edits,1);assert.equal(undos,1);
  assert.equal(E.type(z.blocks[0]),'math');
  assert.deepEqual(Array.from(E.split('$$\nx=1\n$$\n\nNext')),['$$\nx=1\n$$','','Next']);
  assert.equal(pipeline.P.parse('$$\nx=1\n$$').stats.mathBlock,1);
  const fence='```js\nliteral\nNext';assert.equal(E.split(fence)[0],fence,'unclosed code-fence policy remains separate');
});

const decodeCode=html=>String(html).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
const renderedCodes=raw=>Array.from(E.inline(raw).matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/g),m=>decodeCode(m[1]));
test('code-span-renderer-normalizes-required-padding-without-trimming-content',()=>{
  for(const [raw,want] of [['`` `edge` ``','`edge`'],['`  a  `',' a '],['`   `','   '],
    ['`\ta\t`','\ta\t'],['` \ta\t `','\ta\t'],['`a\nb`','a\nb'],['``a\\`b``','a\\`b'],['`a\\` tail','a\\']])
    assert.deepEqual(renderedCodes(raw),[want],JSON.stringify(raw));
  assert.deepEqual(renderedCodes('\\`a`'),[],'escaped opening tick is literal');
});

test('single-line-code-body-agrees-exactly-between-editor-and-revtex',()=>{
  for(const [raw,want] of [['`` `edge` ``','`edge`'],['`  a  `',' a '],['`   `','   '],
    ['`\ta\t`','\ta\t'],['` \ta\t `','\ta\t'],['``a\\`b``','a\\`b'],['`a\\` tail','a\\']]){
    const right=Array.from(pipeline.P.parseInline(raw),n=>n.type==='code_inline'?n.value:null).filter(x=>x!==null);
    assert.deepEqual(renderedCodes(raw),[want]);assert.deepEqual(right,[want],JSON.stringify(raw));
  }
});

test('code-span-display-offsets-map-to-exact-original-content',()=>{
  const raw='P `` `edge` `` Q',info=E.codeInfo(raw,2);
  assert.deepEqual([info.start,info.end,info.bodyStart,info.bodyEnd,info.contentStart,info.contentEnd],[2,14,4,12,5,11]);
  assert.equal(info.text,'`edge`');assert.deepEqual([0,1,3,6].map(n=>info.toRaw(n)),[5,6,8,11]);
  assert.deepEqual([2,5,8,11,14].map(n=>info.toVisible(n)),[0,0,3,6,6]);
  const crlf=E.codeInfo('` a\r\nb `',0);assert.equal(crlf.text,'a\nb');
  assert.equal(E.codeInfo('` a\r\nb `',0,{lineEndings:'space'}).text,'a b');
  assert.deepEqual([0,1,2,3].map(n=>crlf.toRaw(n)),[2,3,5,6]);
});

test('code-span-UTF16-offsets-keep-Chinese-emoji-tab-and-CRLF-boundaries',()=>{
  const raw='``  中😀\t文\r\n終  ``',info=E.codeInfo(raw,0);
  assert.equal(info.text,' 中😀\t文\n終 ');
  assert.deepEqual(Array.from({length:info.text.length+1},(_,i)=>info.toRaw(i)),[3,4,5,6,7,8,9,11,12,13]);
  for(let i=0;i<=info.text.length;i++)assert.equal(info.toVisible(info.toRaw(i)),i);
  assert.equal(info.toVisible(10),7,'a CRLF interior boundary maps after one displayed LF');
  const at=info.toRaw(4),after=raw.slice(0,at)+'Z'+raw.slice(at);
  assert.equal(after,'``  中😀Z\t文\r\n終  ``');assert.equal(E.codeInfo(after,0).text,' 中😀Z\t文\n終 ');
});

test('code-span-style-and-paper-bounds-use-visible-content-not-one-tick',()=>{
  const raw='P `` `edge` `` Q',range=E.styleRanges(raw)[0];
  assert.deepEqual([range.start,range.end,range.open],[2,14,3]);
  assert.equal(range.codeInfo.text,'`edge`');
  assert.deepEqual(plain(context.paperCodeBounds(raw,range)),{start:5,end:11});
});

test('code-span-typed-offset-and-undo-preserve-literal-delimiters',()=>{
  const before='P `` `edge` `` Q',info=E.codeInfo(before,2),at=info.toRaw(3);
  const after=before.slice(0,at)+'Z'+before.slice(at);assert.equal(after,'P `` `edZge` `` Q');
  assert.deepEqual(renderedCodes(after),['`edZge`']);
  context.prepareTransaction(before,after);
  assert.equal(context.undo({md:before,i:0,off:at}),true);assert.equal(context.raw(),before);
  assert.equal(context.redo({md:after,i:0,off:at+1}),true);assert.equal(context.raw(),after);
});

test('code-span-meta-pilot-keeps-canonical-raw-text-invariant',()=>{
  context.settings.mdMetaPilot=true;
  try{
    const raw='`` `edge` ``',html=E.inline(raw);
    assert.equal(decodeCode(html.replace(/<[^>]*>/g,'')),raw);
    assert.deepEqual(renderedCodes(raw),[' `edge` '],'pilot intentionally retains literal code body');
  }finally{context.settings.mdMetaPilot=false;}
});

test('four-space-math-is-code-in-editor',()=>{
  for(const raw of ['    $$x=1$$','    \\[\n    x=1\n    \\]']){
    const blocks=Array.from(E.split(raw));assert.equal(blocks.join('\n'),raw);
    assert.equal(blocks.length,1);assert.equal(E.type(blocks[0]),'code');
  }
});

test('four-space-syntax-stays-literal-in-revtex',()=>{
  for(const md of ['    # Heading','    | A | B |\n    |---|---|\n    | 1 | 2 |',
    '    ```latex\n    x = 1\n    ```','    $$x=1$$','    <!-- literal -->']){
    const ast=pipeline.P.parse(md);assert.deepEqual(Array.from(ast.blocks,b=>b.type),['code_block'],md);
    const out=pipeline.emit(md,{},'submission');assert(out.tex.includes('\\begin{verbatim}'),md);
    assert(!out.tex.includes('\\section{Heading}'));assert(!out.tex.includes('\\begin{table}'));
  }
});

test('list-heading-keeps-outer-list',()=>{
  const md='1. Alpha\n2. ## Beta';const ast=pipeline.P.parse(md),b=ast.blocks[0];
  assert.equal(b.type,'list');assert.equal(b.ordered,true);assert.equal(b.items.length,2);
  assert.equal(b.items[1].children[0].type,'heading');assert.equal(b.items[1].children[0].depth,2);
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('\\begin{enumerate}'));assert(tex.includes('Beta'));
});

test('reference-links-resolve-forward-case-space-and-first-definition',()=>{
  const md='See [site][ A   B ] and [A B][].\n\n[a b]: <https://example.invalid/(x)> "First"\n[a b]: https://wrong.invalid "Second"';
  const ast=pipeline.P.parse(md);assert.equal(ast.blocks.length,1,'definitions must not print as paragraphs');
  const links=[];pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n);});
  assert.equal(links.length,2);assert(links.every(n=>n.dest==='https://example.invalid/(x)'&&n.title==='First'));
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('\\href{https://example.invalid/(x)}{site}'));
  assert(!tex.includes('wrong.invalid'));assert(!tex.includes('[a b]:'));
});

test('reference-definitions-ignore-code-and-do-not-leak-between-documents',()=>{
  const md='[x][r]\n\n```\n[r]: https://code.invalid\n```\n\n[r]: https://good.invalid';
  const a=pipeline.P.parse(md),links=[];pipeline.P.walk(a.blocks,n=>{if(n.type==='link')links.push({dest:n.dest,text:pipeline.P.inlineText(n.children)});});
  assert.deepEqual(links,[{dest:'https://good.invalid',text:'x'}]);
  const second=pipeline.emit('[x][r]',{},'submission').tex;
  assert(second.includes('[x][r]'));assert(!second.includes('good.invalid'));
});

test('reference-definitions-in-containers-are-document-wide-and-source-ordered',()=>{
  for(const body of ['> [r]: https://first.invalid','- [r]: https://first.invalid',
    '> - [r]: https://first.invalid','```revtex-abstract\n[r]: https://first.invalid\n```']){
    const md='See [x][r].\n\n'+body+'\n\n[r]: https://second.invalid';
    const ast=pipeline.P.parse(md),links=[];
    pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n.dest);});
    assert.deepEqual(links,['https://first.invalid'],body);
    assert(pipeline.emit(md,{},'submission').tex.includes('\\href{https://first.invalid}{x}'));
  }
});

test('container-code-cannot-define-document-references',()=>{
  const md='[x][r]\n\n>     [r]: https://quote-code.invalid\n\n'+
    '- Item\n\n      [r]: https://list-code.invalid\n\n[r]: https://good.invalid';
  const ast=pipeline.P.parse(md),links=[];
  pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n.dest);});
  assert.deepEqual(links,['https://good.invalid']);
});

test('shortcut-reference-context-reaches-nested-list-but-not-literals',()=>{
  const md='[site]\n\n- [site]\n\n`[site]` $[site]$ <code>[site]</code> \\[site]\n\n[site]: https://example.invalid';
  const ast=pipeline.P.parse(md),links=[];pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n.dest);});
  assert.deepEqual(links,['https://example.invalid','https://example.invalid']);
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('\\texttt{[site]}'));assert(tex.includes('$[site]$'));
});

test('document-references-reach-title-abstract-ack-and-bibliography',()=>{
  const md='```revtex-frontmatter\ntitle: [site]\nauthor: A\naffiliation: X\n```\n\n'+
    '```revtex-abstract\nAbstract [site].\n```\n\nBody [site].\n\n'+
    '```revtex-acknowledgments\nThanks [site].\n```\n\n'+
    '```revtex-bibliography\nk: Author [site].\n```\n\n[site]: https://example.invalid';
  const tex=pipeline.emit(md,{},'submission').tex;
  assert.equal((tex.match(/\\href\{https:\/\/example\.invalid\}\{site\}/g)||[]).length,5);
  assert(!tex.includes('[site]:'));
});

test('reference-definitions-in-math-and-html-stay-literal',()=>{
  const md='[site]\n\n$$\n[site]: https://math.invalid\n$$\n\n'+
    '<pre>\n[site]: https://html.invalid\n</pre>\n\n[site]: https://good.invalid';
  const ast=pipeline.P.parse(md),links=[];pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n.dest);});
  assert.deepEqual(links,['https://good.invalid']);
  assert(pipeline.P.plainText(ast.blocks).includes('[site]: https://html.invalid'));
});

test('html-structural-wrappers-preserve-paragraph-text-in-revtex',()=>{
  const md='<div><p>Alpha <em>beta</em></p><p>Gamma <strong>delta</strong></p></div>\n\nAfter';
  const ast=pipeline.P.parse(md);assert.equal(ast.blocks.length,3);
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('Alpha \\textit{beta}'));assert(tex.includes('Gamma \\textbf{delta}'));assert(tex.includes('After'));
  assert(!tex.includes('\\textless{}p\\textgreater{}'));assert(!tex.includes('\\textless{}div\\textgreater{}'));
});

test('undefined-reference-labels-do-not-read-object-prototypes',()=>{
  const nodes=pipeline.P.parseInline('[constructor] [toString]',{});
  assert.equal(pipeline.P.inlineText(nodes),'[constructor] [toString]');
  assert(!nodes.some(n=>n.type==='link'));
});

test('html-wrapper-text-is-literal-while-html-inline-style-is-semantic',()=>{
  const md='<p>*literal* [site] $x$ `code` <em>style</em></p>\n\n[site]: https://example.invalid';
  const ast=pipeline.P.parse(md),kinds=[];pipeline.P.walk(ast.blocks,n=>kinds.push(n.type));
  assert.equal(kinds.filter(t=>t==='emph').length,1);assert(!kinds.includes('link'));
  assert(!kinds.includes('math_inline'));assert(!kinds.includes('code_inline'));
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('*literal* [site] \\$x\\$ `code` \\textit{style}'));
});

test('reference-images-have-the-same-standalone-figure-contract',()=>{
  const md='Before\n![Caption][fig]\n\n[fig]: figures/a.png "Image"';
  const ast=pipeline.P.parse(md);assert.deepEqual(Array.from(ast.blocks,b=>b.type),['paragraph','figure']);
  assert.equal(ast.blocks[1].src,'figures/a.png');
  const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('\\begin{figure}'));assert(tex.includes('\\caption{Caption}'));
});

test('unsupported-html-table-preserves-visible-markup-and-text',()=>{
  const md='<div><table><tr><td>[site] $x$</td></tr></table></div>\n\n[site]: https://example.invalid';
  const ast=pipeline.P.parse(md),links=[];pipeline.P.walk(ast.blocks,n=>{if(n.type==='link')links.push(n.dest);});
  assert.equal(links.length,0);const tex=pipeline.emit(md,{},'submission').tex;
  assert(tex.includes('table'));assert(tex.includes('[site]'));assert(tex.includes('\\$x\\$'));
});

test('transaction-undo-redo-retains-optional-block-selection',()=>{
  const selection={i:0,start:0,end:5,backward:true,rendered:true};
  for(const [before,after] of [['Alpha','AlphaZ'],['Alpha','Alpha']]){
    context.prepareTransaction(before,after);
    assert.equal(context.undo({md:before,i:0,off:5,blockSelection:selection}),true);
    assert.deepEqual(plain(context.applied().at(-1).blockSelection),selection,'undo restores selection');
    assert.equal(context.raw(),before);
    assert.equal(context.redo({md:after,i:0,off:after.length,blockSelection:selection}),true);
    assert.deepEqual(plain(context.applied().at(-1).blockSelection),selection,'redo restores selection');
    assert.equal(context.raw(),after);
  }
});

test('startup-before06-preserves-unmarked-user-markdown',()=>{
  for(const raw of ['Plain <strong>bold</strong>.','`literal <code>x</code>`',
    '$\\text{<strong>x</strong>}$','&#35; Heading\n&#91;x&#93; and &#46;'])
    assert.equal(context.openBefore06(raw),raw,'01.js must preserve generic raw before later overrides load');
});

test('raw-round-trip-does-not-rewrite-unknown-or-mixed-eol-input',()=>{
  const raw='\ufeff# Title\r\n\r\n<unknown>literal</unknown>\r\n\n    # code\r';
  const doc=E.create(raw);doc.syncNormalized(doc.getNormalizedText());assert.equal(doc.serialize(),raw);
  assert.equal(doc.validate().ok,true);
});
let count=0,failed=0;
for(const {id,fn} of tests){if(only.size&&!only.has(id))continue;count++;try{fn();console.log('PASS '+id);}catch(e){failed++;console.log('FAIL '+id+': '+e.message);}}
console.log(`parser boundary checks: ${count-failed}/${count} passed`);process.exitCode=failed?1:0;
