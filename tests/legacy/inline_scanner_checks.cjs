#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const product=fs.existsSync(path.join(__dirname,'../src/shared/inline-scanner.js'));
const modulePath=path.join(__dirname,product?'../src/shared/inline-scanner.js':'inline-syntax.shared.js');
const fixturePath=path.join(__dirname,product?'fixtures/html5_entities_expectation.json':'html5-entity-fixture.json');
const M=require(modulePath),checks=[],times=[],workCases=[];
function test(id,fn){const t=process.hrtime.bigint();try{fn();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.stack||String(e)});}times.push({id,elapsedMs:Number(process.hrtime.bigint()-t)/1e6});}
const topLinks=r=>r.rootTokens.filter(t=>t.kind==='link'||t.kind==='image');
const allTokens=ts=>{const out=[],todo=ts.slice().reverse();while(todo.length){const t=todo.pop();out.push(t);for(let i=(t.children||[]).length-1;i>=0;i--)todo.push(t.children[i]);}return out;};
const links=(raw,policy)=>topLinks(M.scan(raw,policy));
const one=(raw,policy)=>{const r=M.scan(raw,policy);assert.equal(r.status,'ok');assert.equal(topLinks(r).length,1);return topLinks(r)[0];};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const normal=[
 ['MD06','[Alpha](https://example.org/a_(b))','link','https://example.org/a_(b)',null],
 ['nested-autonomous','[A](https://e/a_(b_(c_(d))))','link','https://e/a_(b_(c_(d)))',null],
 ['known-title','[A](https://e/a_(b) "T (x))")','link','https://e/a_(b)','T (x))'],
 ['angle-autonomous','[A](<https://e/a)b(c>)','link','https://e/a)b(c',null],
 ['angle-title','[A](<https://e/a)b> "T (x))")','link','https://e/a)b','T (x))'],
 ['single-title',"[A](u 'T (x)')",'link','u','T (x)'],
 ['paren-title','[A](u (T))','link','u','T'],
 ['escaped-URL','[A](https://e/a_\\(b\\))','link','https://e/a_(b)',null],
 ['escaped-close','[A](u\\)v)','link','u)v',null],
 ['escaped-title','[A](u "T \\"Q\\"")','link','u','T "Q"'],
 ['escaped-title-paren','[A](u (T \\(Q\\)))','link','u','T (Q)'],
 ['image','![Alt](figures/plot_(a_(b)).png "Cap")','image','figures/plot_(a_(b)).png','Cap'],
 ['empty-alt','![](i.png)','image','i.png',null],
 ['space-image','![A](photo 2.png "Title")','image','photo 2.png','Title'],
 ['angle-image','![A](<photo 2.png> "Title")','image','photo 2.png','Title'],
 ['empty-known','[A]()','link','',null],
 ['empty-with-title','[A]( "T")','link','','T'],
 ['nested-label','[An [inner] label](u)','link','u',null],
 ['escaped-label','[An \\] label](u)','link','u',null],
 ['code-label','[A `](` text](u_(x))','link','u_(x)',null],
 ['math-label','[A $]($ text](u)','link','u',null,{math:{dollar:true}}],
 ['HTML-label','[A <span title="](">B</span>](u)','link','u',null],
 ['UTF16','[中😀文](https://e/😀_(測試) "題😀")','link','https://e/😀_(測試)','題😀'],
 ['URL-entity','[A](u?x=&copy;&amp;y=2 "&NotEqualTilde;")','link','u?x=©&y=2','≂̸'],
 ['scheme-is-lexical','[A](javascript:alert(1))','link','javascript:alert(1)',null]
];
for(const [id,raw,kind,dest,title,policy] of normal)test(id,()=>{
 const t=one(raw,policy);assert.equal(t.kind,kind);assert.equal(t.destination.value,dest);assert.equal(t.title?t.title.value:null,title);assert.equal(t.start,0);assert.equal(t.end,raw.length);
 assert.equal(raw.slice(t.args.start,t.args.start+1),'(');assert.equal(raw[t.args.end-1],')');
});
for(const [id,raw,policy] of [
 ['escaped-open','\\[A](u)'],['code-guard','`[A](u)`'],['multi-tick','``x `[A](u)` y``'],
 ['math-guard','$[A](u)$',{math:{dollar:true}}],['legacy-guard','\\([A](u)\\)',{math:{legacy:true}}],
 ['display-math-guard','$$[A](u)$$',{math:{display:true}}],['comment','<!--[A](u)-->'],
 ['HTML-attribute','<span title="[A](u) > X">B</span>'],['HTML-code','<code>[A](u)</code>'],
 ['HTML-script','<script>[A](u)</script>'],['nested-anchor','<a href="z">[A](u)</a>'],
 ['autolink','<https://e/[A](u)>'],['unclosed-label','[A(u)'],['unclosed-arg','[A](u_(x)'],
 ['unclosed-angle','[A](<u)'],['strict-space','[A](two words)'],['strict-nested-space','[A](a_(two words))'],
 ['LF-dest','[A](u\nv)'],['reference','[A][r]'],['citation','[[1, 2]]'],['footnote','[^n]']
])test(id,()=>assert.equal(links(raw,policy).length,0));
test('math-explicitly-off',()=>assert.equal(links('$[A](u)$').length,1));
test('safe-wrapper-body',()=>assert.equal(links('<span>[A](u)</span>')[0].destination.value,'u'));
test('even-slashes',()=>assert.equal(links('\\\\[A](u)')[0].start,2));
test('loose-space-explicit',()=>assert.equal(one('[A](two words)',{spaceDestination:true}).destination.value,'two words'));
test('nested-links-disable-outer-anchor',()=>{const raw='[outer [inner](u)](v)',t=one(raw);assert.equal(raw.slice(t.label.start,t.label.end),'inner');});
test('nested-image-label',()=>{const t=one('[![a](a.png)](u)');assert.equal(t.destination.value,'u');assert.equal(t.children.find(x=>x.kind==='image').destination.value,'a.png');});
test('destination-literal-before-external-code',()=>{
 const raw='[A](u`raw) `after`',r=M.scan(raw);assert.equal(r.status,'ok');assert.equal(topLinks(r)[0].destination.value,'u`raw');const codes=r.tokens.filter(t=>t.kind==='code');assert.equal(codes.length,1);assert.equal(codes[0].codeInfo.text,'after');
});
test('destination-math-and-tags-do-not-leak',()=>{
 const raw='[A](<u$[not](x)$)>) `after`',r=M.scan(raw,{math:{dollar:true}});assert.equal(r.status,'ok');assert.equal(topLinks(r)[0].destination.value,'u$[not](x)$)');assert.equal(r.tokens.filter(t=>t.kind==='code')[0].codeInfo.text,'after');assert.equal(allTokens(r.rootTokens).filter(t=>t.kind==='math').length,0);
});
test('UTF16-ranges-and-field-only-edit',()=>{
 const raw='[中😀文](<https://e/😀_(測試)>  "題😀") tail',t=one(raw);assert.deepEqual({start:t.label.start,end:t.label.end},{start:1,end:5});const a=t.destination.start,z=t.destination.end;
 assert.equal(raw.slice(a,z),'https://e/😀_(測試)');assert.equal(raw.slice(0,a)+'replacement_(x)'+raw.slice(z),'[中😀文](<replacement_(x)>  "題😀") tail');
});
const bodyCases=[['`` `edge` ``','`edge`'],['`  a  `',' a '],['`   `','   '],['`\ta\t`','\ta\t'],['` \ta\t `','\ta\t'],['`a\nb`','a\nb'],['``a\\`b``','a\\`b'],['`a\\` tail','a\\']];
for(const [raw,want] of bodyCases)test('code-shared-body-'+JSON.stringify(raw),()=>{
 const info=M.codeSpanInfo(raw,0);assert.equal(info.text,want);const token=M.scan(raw).tokens.find(t=>t.kind==='code');assert.equal(token.codeInfo.text,want);for(let v=0;v<=want.length;v++)assert.equal(info.toVisible(info.toRaw(v)),v);
});
test('code-span-compat-aliases',()=>{assert.equal(M.markdownCodeSpanInfo,M.codeSpanInfo);assert.equal(M.markdownCodeSpans,M.codeSpans);assert.equal(M.codeSpanInfo('\\`A`',1),null);assert.equal(M.codeSpans('`A` ``B``').length,2);});
test('code-UTF16-CRLF-mapping',()=>{
 const raw='``  中😀\t文\r\n終  ``',c=M.codeSpanInfo(raw,0);assert.equal(c.text,' 中😀\t文\n終 ');assert.deepEqual(Array.from({length:c.text.length+1},(_,i)=>c.toRaw(i)),[3,4,5,6,7,8,9,11,12,13]);for(let i=0;i<=c.text.length;i++)assert.equal(c.toVisible(c.toRaw(i)),i);assert.equal(c.toVisible(10),7);
 assert.equal(M.codeSpanInfo('` a\r\nb `',0,{lineEndings:'space'}).text,'a b');assert.equal(M.codeSpanInfo('` a\r\nb `',0,{literalBody:true}).text,' a\r\nb ');
});
test('code-no-entity-decoding',()=>assert.equal(M.codeSpanInfo('`&copy;`',0).text,'&copy;'));
test('code-no-EOF-token-when-unclosed',()=>{const raw='`open [A](u)',r=M.scan(raw);assert.equal(r.tokens.filter(t=>t.kind==='code').length,0);assert.equal(topLinks(r).length,1);});
test('complete-HTML5-semicolon-named-entity-table',()=>{
 const f=JSON.parse(fs.readFileSync(fixturePath,'utf8'));const t=one('[A](<u'+f.entityInput+'>)');assert.equal(sha(t.destination.value.slice(1)),f.decodedUTF8SHA256);assert.equal(M.entityMetadata.count,f.count);
});
test('numeric-entity-explicit-policy',()=>assert.equal(one('[A](<&#x1F600;&#169;&#0;&#xD800;&#x110000;&#x80;>)').destination.value,'😀©���€'));
test('entity-and-escape-literal-in-label',()=>{const t=one('[&copy; \\&copy;](u)');assert.equal(t.children.filter(x=>x.kind==='entity').length,1);assert.equal(t.children.find(x=>x.kind==='entity').value,'©');});
test('injected-entity-map-is-pure-owned-data',()=>{
 const table=Object.assign(Object.create({Inherited:'bad'}),{Ekd:'中😀'}),s=M.create({entityMap:table});table.Ekd='changed';assert.equal(topLinks(s.scan('[A](u&Ekd;&Inherited;)'))[0].destination.value,'u中😀&Inherited;');
 assert.throws(()=>M.create({entityMap:{bad:()=>''}}),TypeError);
});
test('protected-ranges-barrier-and-raw-preservation',()=>{
 const raw='[A<!--literal-->](u)',before=sha(raw),r=M.scan(raw,{protectedRanges:[{start:2,end:16,kind:'raw-html',barrier:true}]});assert.equal(r.status,'ok');assert.equal(topLinks(r).length,0);assert.equal(sha(raw),before);
});
test('invalid-protected-range-is-diagnostic-fallback',()=>{const r=M.scan('[A](u)',{protectedRanges:[{start:2,end:1}]});assert.equal(r.status,'fallback');assert.equal(r.tokens.length,0);assert.equal(r.diagnostics[0].code,'invalid-range');});
const failures=[
 ['input-limit',M.create({limits:{maxSourceUnits:64}}),'x'.repeat(65),{},'input-limit'],
 ['work-limit',M.create({limits:{maxWork:100}}),'[A](u) '.repeat(30),{},'work-limit'],
 ['nesting-limit',M.create({limits:{maxNesting:8}}),'['.repeat(9)+'A'+']'.repeat(9)+'(u)',{},'nesting-limit'],
 ['token-limit',M.create({limits:{maxTokens:5}}),'[A](u) '.repeat(9),{},'token-limit']
];
for(const [id,s,raw,policy,code] of failures)test(id+'-preserve-whole-source',()=>{const before=sha(raw),r=s.scan(raw,policy);assert.equal(r.status,'fallback');assert.equal(r.tokens.length,0);assert.deepEqual(r.fallback,{start:0,end:raw.length,mode:'literal'});assert.equal(r.diagnostics[0].code,code);assert(r.stats.work<=r.stats.workLimit);assert.equal(sha(raw),before);});
test('code-helper-budget-is-explicit-LimitError',()=>assert.throws(()=>M.create({limits:{maxWork:30}}).codeSpanInfo('`'+('a'.repeat(100))+'`',0),e=>e instanceof M.LimitError&&e.code==='work-limit'));
for(const [id,raw,policy] of [
 ['bad-repeated-arguments','[x]('.repeat(15000),{}],['bad-unmatched-math','$x '.repeat(15000),{math:{dollar:true}}],
 ['bad-HTML-openers','<code>'.repeat(10000),{}],['bad-deep-label','['.repeat(10000),{}],
 ['unique-tick-runs',Array.from({length:200},(_,i)=>'`'.repeat(i+1)+'x').join(' '),{}],
 ['valid-many-links','[A](u_(x)) '.repeat(8000),{}],['valid-deep-URL','[A](u'+'('.repeat(800)+'x'+')'.repeat(800)+')',{}]
])test(id+'-bounded-work-and-valid-ranges',()=>{
 const hash=sha(raw),r=M.scan(raw,policy);workCases.push({id,sourceUnits:raw.length,status:r.status,work:r.stats.work,workLimit:r.stats.workLimit,diagnostic:r.diagnostics[0]?.code||null});assert(r.stats.work<=r.stats.workLimit);assert.equal(sha(raw),hash);
 if(id.startsWith('valid-'))assert.equal(r.status,'ok');
 if(r.status==='ok')for(const t of allTokens(r.rootTokens)){assert(t.start>=0&&t.end<=raw.length&&t.end>t.start);if(t.destination)assert.equal(raw.slice(t.destination.start,t.destination.end).length,t.destination.end-t.destination.start);}
 else{assert.equal(r.tokens.length,0);assert.deepEqual(r.fallback,{start:0,end:raw.length,mode:'literal'});}
});
test('HTML-entity-decoder-keeps-backslashes-and-is-one-pass',()=>{
 assert.deepEqual(M.decodeEntities('\\keep &amp;copy; &copy; &quot;'),{ok:true,value:'\\keep &copy; © "'});
 assert.deepEqual(M.decodeEntities('\\&copy;'),{ok:true,value:'\\©'});
 assert.deepEqual(M.decodeEntities('unknown &NoSuchEntity; \\(x\\)'),{ok:true,value:'unknown &NoSuchEntity; \\(x\\)'});
});
test('HTML-attribute-decode-then-Markdown-encode-roundtrip',()=>{
 const raw='photo &copy; &amp; &quot; \\keep.png',d=M.decodeEntities(raw);assert(d.ok);assert.equal(d.value,'photo © & " \\keep.png');
 const e=M.encodeImage({label:'中😀 &copy;',destination:d.value,title:d.value});assert(e.ok);const t=one(e.text);assert.equal(t.destination.value,d.value);assert.equal(t.title.value,d.value);assert.equal(t.label.value,'中😀 &copy;');
});
test('HTML-entity-decoder-reuses-complete-standard-table',()=>{
 const f=JSON.parse(fs.readFileSync(fixturePath,'utf8')),d=M.decodeEntities(f.entityInput);assert(d.ok);assert.equal(sha(d.value),f.decodedUTF8SHA256);
});
test('HTML-entity-decoder-bounds-are-explicit',()=>{
 assert.deepEqual(M.decodeEntities(null),{ok:false,error:'invalid-value'});
 assert.deepEqual(M.create({limits:{maxSourceUnits:8}}).decodeEntities('x'.repeat(9)),{ok:false,error:'input-limit'});
 assert.deepEqual(M.create({limits:{maxWork:4}}).decodeEntities('&copy;'),{ok:false,error:'work-limit'});
});
test('flat-token-registry-retains-label-children-and-parent-indices',()=>{
 const r=M.scan('[**中😀** and `x`](u_(x))'),link=r.tokens[0],code=r.tokens.find(t=>t.kind==='code');assert.equal(r.rootTokens.length,1);assert.equal(code.parentIndex,link.index);assert.equal(code.depth,1);assert.equal(link.children[0],code);
});
test('field-encoder-image-exact-semantic-roundtrip',()=>{
 const fields={label:'[a] * _ \\ &copy; 中😀',destination:'photo 2 (x).png?x=&copy;',title:'"Q" \\ &NotEqualTilde;'},e=M.encodeImage(fields);assert.equal(e.ok,true);const t=one(e.text);assert.equal(t.label.value,fields.label);assert.equal(t.destination.value,fields.destination);assert.equal(t.title.value,fields.title);
});
test('field-encoder-link-exact-semantic-roundtrip',()=>{
 const fields={label:'literal `code` $x$ <tag> &copy;',destination:'https://e/a_(b)?x=&copy;',title:'A (B))'},e=M.encodeLink(fields);assert.equal(e.ok,true);const t=one(e.text);assert.equal(t.label.value,fields.label);assert.equal(t.destination.value,fields.destination);assert.equal(t.title.value,fields.title);
});
test('field-encoder-angle-and-escaped-destination',()=>{
 for(const dest of ['a <b> (c)','https://e/a\\b_(c)','https://e/😀_(中文)','']){const e=M.encodeField('destination',dest);assert.equal(e.ok,true);assert.equal(one('[A]('+e.text+')').destination.value,dest);}
});
test('field-encoder-rejects-line-break-and-NUL',()=>{
 for(const kind of ['label','destination','title'])for(const value of ['a\nb','a\rb','a\0b'])assert.deepEqual(M.encodeField(kind,value),{ok:false,error:'line-break'});
});
test('field-encoder-rejects-unknown-empty-field',()=>assert.deepEqual(M.encodeField('unknown',''),{ok:false,error:'invalid-field'}));
test('field-encoder-output-limit-is-explicit',()=>assert.deepEqual(M.create({limits:{maxSourceUnits:32}}).encodeField('destination','&'.repeat(10)),{ok:false,error:'input-limit'}));
test('browser-global-and-CJS-same-UTF16-contract-without-DOM',()=>{
 const browserPath=product?path.join(__dirname,'../target/renderer/inline-scanner.js'):modulePath;
 const code=fs.readFileSync(browserPath,'utf8'),ctx={};vm.createContext(ctx);vm.runInContext(code,ctx,{timeout:1000});assert(ctx.EKInlineSyntax);assert.equal(ctx.EKInlineSyntax.version,M.version);const raw='[中😀](u_(x))';const r=ctx.EKInlineSyntax.scan(raw);assert.equal(r.tokens[0].destination.value,'u_(x)');assert.deepEqual({start:r.tokens[0].label.start,end:r.tokens[0].label.end},{start:1,end:4});
});
test('scan-results-do-not-leak-between-calls-or-policies',()=>{const a=M.scan('$[A](u)$',{math:{dollar:true}}),b=M.scan('$[A](u)$');assert.equal(topLinks(a).length,0);assert.equal(topLinks(b).length,1);assert.equal(links('[B](v)')[0].destination.value,'v');});
const nativePath=path.resolve(__dirname,product?'fixtures/inline_reference_observations.json':'../renderer-matrix-reference-1.3.1-probes.json'),native=JSON.parse(fs.readFileSync(nativePath,'utf8'));
const known=[];
for(const c of native.cases){if(!['title','nestedLabel','empty','spaceImage'].includes(c.id))continue;test('known-reference-renderer-'+c.id,()=>{const t=one(c.raw);if(c.id==='title'){assert.equal(t.destination.value,'https://e/a_(b)');assert.equal(t.title.value,'T (x))');}else if(c.id==='nestedLabel'){assert.equal(t.destination.value,'https://e/a_(b)');assert.equal(t.children.find(x=>x.kind==='code').codeInfo.text,'x');}else if(c.id==='empty')assert.equal(t.destination.value,'');else{assert.equal(t.destination.value,'photo 2.png');assert.equal(t.title.value,'Title');}});known.push({id:c.id,raw:c.raw,status:'observed-reference-renderer',source:path.basename(nativePath)});}
const report={schema:'ek-inline-neutral-validation/1',command:'node inline-syntax.shared.spec.cjs --write',exitCode:checks.every(c=>c.passed)?0:1,createdAtUTC:new Date().toISOString(),tests:{passed:checks.every(c=>c.passed),count:checks.length,failures:checks.filter(c=>!c.passed)},checks,timings:{note:'Local observations only; deterministic work cap is the guarantee, not host elapsed time.',slowest:times.slice().sort((a,b)=>b.elapsedMs-a.elapsedMs).slice(0,8)},workCases,entityMetadata:M.entityMetadata,knownReferenceRenderer:known,autonomousCases:['nested-autonomous','angle-autonomous','angle-title','escaped-URL','escaped-title','numeric-entity-explicit-policy'],files:[modulePath,__filename,fixturePath,nativePath].map(file=>({file:path.relative(__dirname,file),bytes:fs.statSync(file).size,sha256:sha(fs.readFileSync(file))})),sourcePolicy:'No product import, DOM/settings dependency, source mutation, browser launch, package install or Git.'};
if(process.argv.includes('--write'))fs.writeFileSync(path.join(__dirname,'inline-syntax.shared.validation.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({suite:'neutral-inline-scanner',...report.tests}));for(const f of report.tests.failures)console.error(f.id+': '+f.error);process.exitCode=report.exitCode;
