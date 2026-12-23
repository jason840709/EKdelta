#!/usr/bin/env node
'use strict';
// Actual canonical parser, inline pipeline and HTML body emitter. Browser-only
// automatic URL linkification is disabled; native download/embed tests are separate.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=path.resolve(__dirname,'../src/scripts'),s=fs.readFileSync(path.join(src,'01.js'),'utf8'),two=fs.readFileSync(path.join(src,'02.js'),'utf8'),w=fs.readFileSync(path.join(src,'06.js'),'utf8');
const X=require('../src/shared/inline-scanner.js'),V=require('../src/shared/paragraph-view.js');
const cut=(t,a,z)=>{const i=t.indexOf(a),j=t.indexOf(z,i+a.length);assert(i>=0&&j>i,a);return t.slice(i,j);};
function fn(t,n){const line=t.match(new RegExp('^function '+n+'[^\\n]*','m'));if(line&&line[0].endsWith('}'))return line[0];const m=t.match(new RegExp('^function '+n+'\\([^]*?^\\}','m'));assert(m,n);return m[0];}
function loadExportContext(){
let activeReads=0;const c=vm.createContext({EKInlineSyntax:X,EKParagraphView:V,window:{},console,settings:{theme:'github',srcmode:false,mdMetaPilot:false,markdownProfile:'legacy-current',markdownOptions:{noAutoLink:true}},blocks:['[r]: https://wrong-live.invalid'],performance:{now:()=>0},showPrefs:()=>{},isTwThesisTheme:()=>false,inPaperMode:()=>false,citeLink:n=>n,katex:{renderToString:t=>'M('+t+')'},document:{getElementById:()=>null,querySelector:()=>null},losslessActiveDoc:()=>{activeReads++;throw Error('export must not read active document');},activeFile:()=>{activeReads++;throw Error('export must not read active file');}});
vm.runInContext([
 cut(s,'const escapeHtml = s =>','/* ---------- CP14'),cut(s,'function mdMetaThemeEligible(theme){','/* PDF 疊繪用'),cut(s,'const HTML_TAGS = {','/* §2b Math rendering'),cut(s,'const CP176_MATH_CACHE = new Map();','/* ---------- §2c'),
 cut(two,'function tableMathSpanEnd(','/* CP50:表格儲存格跳脫'),
 cut(s,'const RE = {','/* CP91/CP92'),cut(s,'function blockType(src){','/* CP152'),cut(s,'const NOINDENT_MARK =','function noIndentRawToBody'),fn(s,'renderBlockHTML'),
 cut(w,'function cp190ProtectedInlineRanges','/* ============================================================'),cut(w,'const CP162 =','function cp162AstShape'),cut(w,'function cp162NodeAttrs(n){','function cp162RenderHeading(n){'),
 fn(w,'cp162DOrdinary'),cut(w,'function cp162DNormRef','/* Preserve the ordinary/TW_THESIS rendering split.'),
 cut(w,'/* CP163B —','/* CP163C —'),cut(w,'/* CP163C —','/* CP164 —'),cut(w,'/* CP164 —','/* CP165 —'),cut(w,'/* CP165 —','\n\nwindow.__CP162_CONTAINER_AST__'),
 `this.exportBody=cp191ExportHTMLBody;this.clean=cp191ExportClean;this.seed=()=>{cp162NodeSeq=71;styleSeq=82;mathSeq=93;cp191PendingPlans.set('live',{unchanged:true});};this.state=()=>({seq:cp162NodeSeq,si:styleSeq,mi:mathSeq,pending:[...cp191PendingPlans.keys()],context:cp191ExportContext,paragraph:markdownParagraphContext,blocks:blocks.slice()});`
].join('\n'),c,{timeout:3000});
c.getActiveReads=()=>activeReads;return c;
}
module.exports={loadExportContext};
if(require.main===module){
const c=loadExportContext();
const checks=[];function test(id,f){try{f();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.message});}}const plain=x=>JSON.parse(JSON.stringify(x));
c.seed();const before=plain(c.state());
test('strong-and-cross-row-code-export-together',()=>{const h=c.exportBody('**Alpha `x\n中文😀` Omega**');assert.match(h,/<strong>Alpha <code[^>]*>x\n中文😀<\/code> Omega<\/strong>/);assert(!/data-(?:si|mi|cp\d)|source-shadow/.test(h));});
test('quoted-HTML-attribute-and-wrapper-export-once',()=>{const h=c.exportBody('Alpha <abbr title="a > b">One\nTwo</abbr> End');assert(h.includes('<abbr title="a &gt; b">One\nTwo</abbr>'));assert.equal((h.match(/<abbr /g)||[]).length,1);});
test('list-quote-and-fence-preserve-container-payload',()=>{const h=c.exportBody('- **Alpha `x\n  中文😀` Omega**\n\n> Quote **A\n> B**\n\n~~~text\n[x](https://literal.invalid)\n~~~');assert(h.includes('<ul'));assert.match(h,/<li><p[^>]*><strong>Alpha <code[^>]*>x\n中文😀<\/code> Omega<\/strong>/);assert(h.includes('<blockquote'));assert(h.includes('<strong>A\nB</strong>'));assert(h.includes('[x](https://literal.invalid)</code></pre>'));assert(!h.includes('href="https://literal.invalid"'));});
test('references-use-only-requested-document-in-source-order',()=>{let h=c.exportBody('See [A][r].\n\n> [r]: https://first.invalid\n\n[r]: https://second.invalid');assert(h.includes('href="https://first.invalid"'));assert(!h.includes('wrong-live.invalid'));h=c.exportBody('See [A][r].');assert(!h.includes('<a '));assert(h.includes('[A][r]'));h=c.exportBody('See [A][r].\n\n~~~text\n[r]: https://code.invalid\n~~~\n\n[r]: https://right.invalid');assert(h.includes('href="https://right.invalid"'));});
test('hardbreak-has-visible-BR-without-editor-markers',()=>{const h=c.exportBody('First  \nSecond');assert(h.includes('<br class="md-hardbreak">'));assert(!h.includes('data-cp'));});
test('table-payload-uses-existing-cells-and-escaping',()=>{const h=c.exportBody('| A | B |\n| --- | --- |\n| `a|b` | 中😀 |');assert(h.includes('<table'));assert(h.includes('<code class="md-code">a|b</code>'));assert(h.includes('<td>中😀</td>'));});
test('metadata-pilot-does-not-leak-source-delimiters',()=>{c.settings.mdMetaPilot=true;const h=c.exportBody('**A**\n` b `');assert(!h.includes('md-meta'));assert(!h.includes('md-il'));assert(h.includes('<strong>A</strong>'));assert(h.includes('>b</code>'));c.settings.mdMetaPilot=false;});
test('cleaner-preserves-attribute-text-that-resembles-editor-data',()=>{const h=c.clean('<abbr title="x data-si=9 > y" data-si="1">A</abbr><span data-mi="0">M</span>');assert.equal(h,'<abbr title="x data-si=9 > y">A</abbr><span>M</span>');});
test('cleaner-preserves-legitimate-HTML-button-content',()=>{assert.equal(c.clean('<div><button type="button">Visible action</button></div>'),'<div><button type="button">Visible action</button></div>');});
test('export-keeps-live-sequences-context-bindings-and-raw',()=>{assert.deepEqual(plain(c.state()),before);assert.equal(c.getActiveReads(),0);});
test('export-does-not-renormalize-live-settings',()=>{const options=c.settings.markdownOptions;c.exportBody('**A**\nB');assert.equal(c.settings.markdownOptions,options);});
test('throw-restores-all-live-state',()=>{const old=c.renderBlockHTML;c.renderBlockHTML=()=>{throw Error('intentional renderer failure');};assert.throws(()=>c.exportBody('One'),/intentional renderer failure/);c.renderBlockHTML=old;assert.deepEqual(plain(c.state()),before);assert.equal(c.getActiveReads(),0);});
console.log(JSON.stringify({suite:'paragraph-export-source',checks:checks.length,passed:checks.every(t=>t.passed),failures:checks.filter(t=>!t.passed),scope:'Actual self-owned parser/render/export source; no live editor DOM or download/embed/geometry claim'}));process.exitCode=checks.every(t=>t.passed)?0:1;

}
