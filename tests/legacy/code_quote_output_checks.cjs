'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),vm=require('node:vm');
const {loadPipeline}=require('./revtex_emit_checks.cjs');
const S=path.resolve(__dirname,'../src/scripts'),P=loadPipeline(S),old=loadPipeline(path.resolve(S,'../../../原始碼（EKdelta 1.3.1）/src/scripts'));
const tick=String.fromCharCode(96),fence=s=>tick.repeat(3)+'\n'+s+'\n'+tick.repeat(3),inline=s=>tick.repeat(2)+' '+s+' '+tick.repeat(2);
const emit=(md,settings)=>P.emit(md,settings||{},'submission'),tests=[];
function test(id,fn){try{fn();tests.push({id,passed:true});}catch(e){tests.push({id,passed:false,error:String(e.message||e)});}}
const one=fs.readFileSync(path.join(S,'01.js'),'utf8'),LL=vm.createContext({EKInlineSyntax:require(path.join(S,'../shared/inline-scanner.js'))});
const cut=(s,a,b)=>{const x=s.indexOf(a),y=s.indexOf(b,x+a.length);assert(x>=0&&y>x,a);return s.slice(x,y);};
vm.runInContext(cut(one,'const LL_CORE_VERSION =','/* CP98_LOSSLESS_CORE_END */')+cut(one,'function markdownCodeSpanInfo(','/* 1.2.6：強調規則')+cut(one,'function markdownInlineSyntax(','function inlineMD(src){')+'\nthis.create=raw=>new LosslessMarkdownDocument(raw);',LL);
function codeValues(n){if(Array.isArray(n))return n.flatMap(codeValues);if(!n||typeof n!=='object')return [];if(n.type==='code_inline')return [n.value];return Object.values(n).flatMap(codeValues);}
for(const f of require('./revtex_cases.cjs').cases.filter(c=>['C03','C08','N30'].includes(c.id)))
 test(f.id+'-code-value-and-raw-remain-unchanged',()=>{assert.deepEqual(codeValues(P.P.parse(f.md)),f.codeValues);const d=LL.create(f.md);assert.equal(d.serialize(),f.md);emit(f.md);assert.equal(d.serialize(),f.md);assert.equal(d.validate().ok,true);});
for(const [id,ch,word] of [['grave',tick,'\\textasciigrave{}'],['apostrophe',"'",'\\textquotesingle{}'],['left-single','‘','\\textquoteleft{}'],['right-single','’','\\textquoteright{}'],['left-double','“','\\UseTextSymbol{T1}\\textquotedblleft{}'],['right-double','”','\\UseTextSymbol{T1}\\textquotedblright{}']])
 test('inline-'+id,()=>assert(emit(inline('a'+ch+'b')).tex.includes(word),'missing exact code symbol '+word));
test('ascii-doublequote-is-literal-in-texttt',()=>assert(emit(inline('a"b')).tex.includes('\\texttt{a"b}')));
test('Unicode-doublequote-glyph-switch-has-clean-PDFstring',()=>{
 const md='# Heading '+inline('“double”');
 const tex=emit(md,{revtexHyperref:true}).tex;
 assert(tex.includes('\\texorpdfstring{\\UseTextSymbol{T1}\\textquotedblleft{}}{“}'));
 assert(tex.includes('\\texorpdfstring{\\UseTextSymbol{T1}\\textquotedblright{}}{”}'));
 const plain=emit(md,{revtexHyperref:false}).tex;
 assert(!plain.includes('\\texorpdfstring'));assert(plain.includes('\\UseTextSymbol{T1}\\textquotedblleft{}'));
});
test('code-escapes-and-spacing-are-retained',()=>{
 const tex=emit(inline('a'+tick+'  b\\c{d}_e~^$&#%--')).tex;
 for(const s of ['\\textasciigrave{}','\\ ','{\\char92}','{\\char123}','{\\char125}','{\\char95}','{\\char126}','{\\char94}','\\$','\\&','\\#','\\%','-{}-'])assert(tex.includes(s),'missing code escape '+s);
});
test('default-ascii-block-keeps-verbatim-and-local-hook',()=>{
 const tex=emit(fence(tick+'a'+tick+" b'c")).tex;assert(tex.includes('\\begin{verbatim}'));assert(!tex.includes('\\begin{flushleft}\\ttfamily'));assert(tex.includes('\\let\\EKDcodeNoLigs\\@noligs'));assert(tex.includes('\\lowercase{\\endgroup\\let~\\textasciigrave}'));assert(tex.includes('\\lowercase{\\endgroup\\let~\\textquotesingle}'));
});
test('quote-free-block-does-not-get-a-hook',()=>{const tex=emit(fence('a\\b{c}  d')).tex;assert(tex.includes('\\begin{verbatim}'));assert(!tex.includes('\\def\\@noligs'));});
test('unsafe-verbatim-terminator-keeps-escaped-route',()=>{const tex=emit(fence(tick+'a'+tick+'\\end{verbatim}')).tex;assert(tex.includes('\\begin{flushleft}\\ttfamily'));assert(tex.includes('\\textasciigrave{}'));});
for(const [id,body] of [['grave',tick+'a'+tick],['apostrophe',"a'b"],['doublequote-only','"double"']])
 test('listings-'+id+'-keeps-route-and-local-support',()=>{
  const tex=emit(fence(body),{texListings:true}).tex;assert(tex.includes('\\begin{lstlisting}[upquote=true]'));assert(!tex.includes('\\begin{flushleft}\\ttfamily'));assert(tex.includes('\\def\\textquotedbl{{\\fontencoding{T1}\\selectfont\\char34}}'));assert(!tex.includes('\\usepackage{upquote}'));assert(!tex.includes('\\usepackage{textcomp}'));assert(!tex.includes('basicstyle='));assert(!tex.includes('columns='));
 });
test('listings-language-selection-survives',()=>{const tex=emit('```python\n'+tick+'a'+tick+'\n```',{texListings:true}).tex;assert(tex.includes('\\begin{lstlisting}[language=Python,upquote=true]'));});
test('xelatex-Unicode-quote-source-remains-Unicode',()=>{const r=emit('漢字\n\n'+inline('‘left’ “double”'));assert.equal(r.engine,'xelatex');assert(r.tex.includes('\\texttt{‘left’ “double”}'));assert(!r.tex.includes('\\UseTextSymbol{T1}\\textquotedblleft'));});
test('prose-font-and-quote-output-are-unchanged',()=>{const md='Ordinary ‘single’ and “double” text, backslash \\alpha and {braces}.';assert.equal(emit(md).tex,old.emit(md,{},'submission').tex);});
const out={schema:'ekdelta-code-quote-source-checks/1',source:S,sourceSHA256:crypto.createHash('sha256').update(fs.readFileSync(path.join(S,'18.js'))).digest('hex'),checks:tests,passed:tests.filter(x=>x.passed).length,failed:tests.filter(x=>!x.passed).length};
const at=process.argv.indexOf('--report');if(at>=0)fs.writeFileSync(path.resolve(process.argv[at+1]),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify({passed:out.passed,total:tests.length,failures:tests.filter(x=>!x.passed)}));process.exitCode=out.failed?2:0;
