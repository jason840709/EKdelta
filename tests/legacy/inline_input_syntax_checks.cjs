'use strict';
/* Actual shared scanner + source consumers; no browser or DOM-interaction claim. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),core=require(path.join(root,'src/shared/inline-scanner.js'));
const source=n=>fs.readFileSync(path.join(root,'src/scripts/'+n+'.js'),'utf8');
const s1=source('01'),s2=source('02'),s3=source('03'),s4=source('04');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
const q=vm.createContext({EKInlineSyntax:core,window:{EKInlineSyntax:core},console,Math,Number,String,Array,Map,Set,Uint8Array,
 mdMetaEnabledHere:()=>false,isTwThesisTheme:()=>false,sanitizeTag:()=>null,blockType:()=> 'p'});
vm.runInContext(cut(s1,'function markdownCodeSpanInfo','const EMPH_RE_TRIPLE')+
 cut(s1,'const EMPH_RE_TRIPLE','function inlineMD')+
 cut(s1,'const NOINDENT_MARK','function noIndentToggleRaw')+
 cut(s1,'function structuredIndentColumns','function structuredRerenderBounds')+
 cut(s1,'function listHeadingParts','function structuredListInlineHTML')+
 cut(s1,'function structuredListHeadingInfo','function listCompatLeadingIndent')+
 cut(s1,'function mathRangesOf','/* ---------- §2c')+
 cut(s2,'function plainSegVisMap','/* ---------- CP30')+
 cut(s2,'function visibleToRaw','/* ---------- §5 區塊啟用')+
 cut(s3,'function clamp','function inlineForbiddenTagCount')+
 cut(s3,'function caTexEsc','function caMdToTex')+
 cut(s3,'function caInlineToHtml','function caMdToHtml')+
 cut(s4,'const SRC_SYNTAX_KINDS','function srcLineTokens')+
 cut(s4,'function paperNestedTokenBases','function paperMappedPlainNodesBetween')+
 cut(s4,'function paperCodeTokenInfo','function paperPointToRaw'),q);
let checks=0;const failures=[],plain=x=>JSON.parse(JSON.stringify(x));
function check(label,fn){checks++;try{fn();}catch(e){failures.push({label,error:e.message});}}
function call(fn,...args){q.args=args;return vm.runInContext(fn+'(...args)',q);}
for(const raw of ['[**A**](https://e/a_(b) "T")','[A\\]B](<https://e/a)b(c> "T (x))")','[中😀](https://e/a_(b_(c)))']){
 check('formatter token matches scanner: '+raw,()=>{
  const token=call('markdownDirectTokens',raw)[0],r=call('inlineFormatRanges',raw).ranges.find(r=>r.kind==='link');
  assert(token);assert.equal(r.end,raw.length);assert.equal(r.innerStart,token.label.start);assert.equal(r.innerEnd,token.label.end);
 });
 check('toggle link removes entire target/title: '+raw,()=>{
  const token=call('markdownDirectTokens',raw)[0],result=call('genericWrapTransform',raw,0,raw.length,'link');
  assert.equal(result.text,raw.slice(token.label.start,token.label.end));assert.equal(result.mode,'remove');
 });
}
check('URL code/math/HTML punctuation cannot produce formatting ranges',()=>{
 const raw='[A](https://e/a_(b)?x=$x$ "literal '+String.fromCharCode(96)+'code'+String.fromCharCode(96)+' <b>**title**</b>")';
 const ranges=call('inlineFormatRanges',raw).ranges;
 assert.deepEqual(plain(ranges.map(r=>r.kind)),['link']);
});
check('image contents remain one protected atom',()=>{
 const raw='![**Alt**](photo_(2).png "T")',r=call('inlineFormatRanges',raw);
 assert.equal(r.ranges.length,1);assert.equal(r.ranges[0].kind,'image');
 assert.equal(r.ranges[0].end,raw.length);assert(r.protectedMask.every(x=>x===1));
});
check('visible fallback resolves escaped bracket label exactly',()=>{
 const raw='Before [A\\]B](https://e/a_(b) "T") after';
 assert.equal(call('visibleToRaw',raw,9),raw.indexOf('B]'));
 assert.equal(call('visibleToRaw',raw,11),raw.indexOf(' after')+1);
});
check('paper child IDs retain kind grouping with surrounding styles',()=>{
 const raw='**Outside** [**Alpha** '+String.fromCharCode(96)+'code'+String.fromCharCode(96)+'](u)';
 const ranges=call('styleRangesOf',raw),link=ranges.find(r=>r.linkInfo),idx=ranges.indexOf(link);
 assert.deepEqual(plain(call('paperNestedTokenBases',raw,link.linkInfo.label,0,0,idx)),{si:[0,3],mi:[]});
});
check('paper label bounds consume scanner metadata',()=>{
 const raw='[A\\]B **中😀**](<https://e/a)b(c> "T")',r=call('styleRangesOf',raw).find(r=>r.linkInfo);
 assert.deepEqual(plain(call('paperStyleInnerBounds',raw,r)),{start:r.linkInfo.label.start,end:r.linkInfo.label.end});
});
check('legacy copy-as TeX retains balanced URL and styled label',()=>{
 assert.equal(call('caInlineToTex','[**A**](https://e/a_(b) "T")'),'\\href{https://e/a_(b)}{\\textbf{A}}');
});
check('legacy copy-as HTML retains balanced URL/title and styled label',()=>{
 assert.equal(call('caInlineToHtml','[**A**](https://e/a_(b) "T")'),'<a href="https://e/a_(b)" title="T"><b>A</b></a>');
});
check('legacy standalone image consumes full destination and title',()=>{
 const r=call('caImgOnly','![A](<photo (2).png> "Wide *")');
 assert.equal(r.url,'photo (2).png');assert.equal(r.title,'Wide *');assert.equal(r.wide,true);
});
check('source highlighter URL interval includes balanced closing syntax',()=>{
 const raw='Before [A](https://e/a_(b) "T") after',r=call('srcInlineTokens',raw,4,[]);
 const url=r.find(r=>r.kind==='url');assert(url);
 assert.equal(url.start,4+raw.indexOf('](')+1);assert.equal(url.end,4+raw.indexOf(' after'));
});
check('source highlighter never falls back to link regex inside literal code',()=>{
 const raw=String.fromCharCode(96)+'[A](https://e/a_(b))'+String.fromCharCode(96);
 assert.equal(call('srcInlineTokens',raw,0,[]).filter(t=>t.kind==='link').length,0);
});
{
 let inserted=null,undos=0,edits=0;
 Object.assign(q,{tableEdit:null,activeIndex:0,pushUndo:()=>undos++,insertTextAtCaret:x=>inserted=x,onEdited:()=>edits++,TT:x=>x,toast:()=>{throw Error('unexpected toast');}});
 vm.runInContext(cut(s4,'function insertImageMD','async function handleImageFiles'),q);
 check('new image writer roundtrips special alt/path without dropping text',()=>{
  call('insertImageMD','dir/photo (2).png','a]b');
  const token=call('markdownDirectTokens',inserted)[0];assert(token);
  assert.equal(token.kind,'image');assert.equal(token.destination.value,'dir/photo (2).png');assert.equal(token.label.value,'a]b');
  assert.equal(undos,1);assert.equal(edits,1);
 });
}

for(const label of ['A]B','A[B','**A]B**','A '+String.fromCharCode(96)+'[x]'+String.fromCharCode(96)+' B']){
 check('new link command roundtrips raw label: '+label,()=>{
  const result=call('genericWrapTransform',label,0,label.length,'link'),token=call('markdownDirectTokens',result.text)[0];
  assert.equal(result.mode,'apply');assert(token);assert.equal(token.end,result.text.length);
  assert.equal(token.label.value,label);assert.equal(token.destination.value,'url');
 });
}
check('outer image alt descendants cannot become clearable link ranges',()=>{
 const raw='![Alt [x](u)](photo_(2).png)',parsed=call('inlineFormatRanges',raw);
 assert.equal(parsed.ranges.length,1);assert.equal(parsed.ranges[0].kind,'image');assert.equal(parsed.ranges[0].clearable,false);
});
vm.runInContext(cut(s2,'function htmlUnescape','/* ============ CP81:'),q);
for(const [html,kind,dest,title,label] of [
 ['<a href="https://e/a_(b)?x=1&amp;y=2" title="T (x))"><strong>A]B</strong></a>','link','https://e/a_(b)?x=1&y=2','T (x))','**A]B**'],
 ['<a href="file name (2).md">A</a>','link','file name (2).md',null,'A'],
 ['<a href="https://e/a_(b)"><span title="child">Alpha</span></a>','link','https://e/a_(b)',null,'Alpha'],
 ["<a href='https://e/a_(\"b\")' title='T > U'>Alpha</a>",'link','https://e/a_("b")','T > U','Alpha'],
 ['<img src="dir/photo (2).png" alt="a]b" title="T &amp; U">','image','dir/photo (2).png','T & U','a]b'],
 ["<img src='photo (\"2\").png' alt='A > B' title='T > U'>",'image','photo ("2").png','T > U','A > B'],
 ['<a href="https://e/a_(b)"><code>a'+String.fromCharCode(96)+'b</code></a>','link','https://e/a_(b)',null,null]
]){
 check('HTML paste writer preserves scanner fields: '+html,()=>{
  const md=call('htmlToMd',html),token=call('markdownDirectTokens',md)[0];
  assert(token);assert.equal(token.kind,kind);assert.equal(token.destination.value,dest);
  assert.equal(token.title?token.title.value:null,title);if(label!=null)assert.equal(token.label.value,label);
  else assert.equal(core.scan(md,{math:{dollar:true}}).tokens.find(t=>t.kind==='code').codeInfo.text,'a'+String.fromCharCode(96)+'b');
 });
}

let batchDiagnostic=null;
check('visible mapping builds one bounded code index for unmatched runs',()=>{
 const raw=Array.from({length:180},(_,i)=>String.fromCharCode(96).repeat(i+1)+'x').join(' ');
 const batch=q.markdownCodeSpans,point=q.markdownCodeSpanInfo;let batches=0,points=0;
 q.markdownCodeSpans=(source,policy)=>{batches++;return batch(source,policy);};
 q.markdownCodeSpanInfo=()=>{points++;throw Error('point scanner must not rebuild whole input');};
 const start=process.hrtime.bigint();
 try{
  assert.equal(call('visibleToRaw',raw,raw.length),raw.length);
  assert.equal(batches,1);assert.equal(points,0);
  const plan=core.scan(raw,{math:{dollar:true,display:true,legacy:true}});
  assert.equal(plan.status,'ok');assert(plan.stats.work<=plan.stats.workLimit);
  batchDiagnostic={sourceUnits:raw.length,codeBatches:batches,pointCalls:points,work:plan.stats.work,workLimit:plan.stats.workLimit,elapsedMs:Number(process.hrtime.bigint()-start)/1e6};
 }finally{q.markdownCodeSpans=batch;q.markdownCodeSpanInfo=point;}
});
console.log(JSON.stringify({suite:'inline-input-syntax',checks,passed:checks-failures.length,failed:failures.length,failures,batchDiagnostic}));
process.exitCode=failures.length?1:0;
