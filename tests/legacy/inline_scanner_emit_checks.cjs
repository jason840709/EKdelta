#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {loadPipeline}=require('./revtex_emit_checks.cjs');
const lex=require('../src/shared/inline-scanner.js'),{P,emit}=loadPipeline(path.resolve(__dirname,'../src/scripts'));
const checks=[];function test(id,fn){try{fn();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.message});}}
function flatten(nodes){const out=[],todo=Array.from(nodes).reverse();while(todo.length){const n=todo.pop();out.push(n);for(let i=(n.children||[]).length-1;i>=0;i--)todo.push(n.children[i]);}return out;}
const link=md=>{const all=flatten(P.parseInline(md)).filter(n=>n.type==='link');assert.equal(all.length,1);return all[0];};
test('MD06-retains-existing-correct-REVTeX-destination',()=>{
 const md='[Alpha](https://example.org/a_(b)) TailSentinel',n=link(md);assert.equal(n.dest,'https://example.org/a_(b)');
 const r=emit(md,{},'submission');assert(r.tex.includes('\\href{https://example.org/a_(b)}{Alpha}'));assert(r.tex.includes('TailSentinel'));
});
test('observed-reference-renderer-title-keeps-parentheses',()=>{const n=link('[A](https://e/a_(b) "T (x))")');assert.equal(n.dest,'https://e/a_(b)');assert.equal(n.title,'T (x))');});
test('autonomous-deep-destination',()=>assert.equal(link('[A](https://e/a_(b_(c)))').dest,'https://e/a_(b_(c))'));
test('autonomous-angle-with-unbalanced-parentheses',()=>assert.equal(link('[A](<https://e/a)b(c>)').dest,'https://e/a)b(c'));
test('escaped-URL-and-full-entities-are-semantic-values',()=>assert.equal(link('[A](u_\\(b\\)?x=&copy;&amp;y=2)').dest,'u_(b)?x=©&y=2'));
test('observed-empty-href',()=>assert.equal(link('[A]()').dest,''));
test('observed-nested-format-label',()=>{const n=link('[**中😀** and `x`](u_(x))');assert.equal(P.inlineText(n.children),'中😀 and x');const all=flatten(n.children);assert(all.some(n=>n.type==='strong'));assert(all.some(n=>n.type==='code_inline'&&n.value==='x'));});
test('image-fields-use-shared-destination-title',()=>{const n=P.parseInline('![A](photo 2 (x).png "Title (x))")')[0];assert.equal(n.type,'image');assert.equal(n.src,'photo 2 (x).png');assert.equal(n.title,'Title (x))');});
test('code-body-uses-shared-helper-with-explicit-paper-space-policy',()=>{const n=P.parseInline('``  中😀\t文\r\n終  ``')[0];assert.equal(n.value,' 中😀\t文 終 ');assert.equal(n.value,lex.codeSpanInfo('``  中😀\t文\r\n終  ``',0,{lineEndings:'space'}).text);});
test('code-math-and-HTML-literal-keep-apparent-links-literal',()=>{const all=flatten(P.parseInline('`[A](u)` $[B](v)$ <code>[C](w)</code>'));assert.equal(all.filter(n=>n.type==='link').length,0);assert(all.some(n=>n.type==='code_inline'&&n.value==='[A](u)'));assert(all.some(n=>n.type==='code_inline'&&n.value==='[C](w)'));});
test('destination-literal-does-not-steal-later-code-delimiter',()=>{const all=flatten(P.parseInline('[A](u`raw) `after`'));assert.equal(all.find(n=>n.type==='link').dest,'u`raw');assert.equal(all.find(n=>n.type==='code_inline').value,'after');});
test('full-named-entities-in-prose-use-same-neutral-table',()=>assert.equal(P.inlineText(P.parseInline('&copy; &NotEqualTilde;')),'© ≂̸'));
test('reference-context-does-not-leak-through-shared-utility',()=>{const a=P.parse('[A][r] [B](u_(v))\n\n[r]: first'),b=P.parse('[A][r] [B](next)');assert.equal(a.references.r.dest,'first');assert(!Object.prototype.hasOwnProperty.call(b.references,'r'));assert.equal(link('[B](next)').dest,'next');});
test('shared-budget-fallback-retains-complete-visible-text-and-diagnostic',()=>{const raw='['.repeat(2000)+'TailSentinel',nodes=P.parseInline(raw);assert.equal(nodes.length,1);assert.equal(nodes[0].type,'text');assert.equal(nodes[0].value,raw);assert.equal(nodes.diagnostics[0].code,'nesting-limit');});
test('encoder-fields-roundtrip-through-actual-paper-parser',()=>{const fields={label:'[A] &copy;',destination:'photo 2 (x).png?x=&copy;',title:'T "Q"'},r=lex.encodeImage(fields);assert(r.ok);const n=P.parseInline(r.text)[0];assert.equal(n.src,fields.destination);assert.equal(n.title,fields.title);assert.equal(n.alt,fields.label);});
console.log(JSON.stringify({suite:'neutral-inline-REVTeX',checks:checks.length,passed:checks.every(x=>x.passed),failures:checks.filter(x=>!x.passed)}));process.exitCode=checks.every(x=>x.passed)?0:1;
