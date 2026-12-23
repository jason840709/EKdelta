#!/usr/bin/env node
'use strict';
// Exact source renderer output. Native getAttribute acceptance is separate.
const path=require('node:path'),assert=require('node:assert/strict'),X=require('../src/shared/inline-scanner.js'),{loadLeft}=require('./revtex_emit_checks.cjs'),L=loadLeft(path.resolve(__dirname,'../src/scripts'));
const checks=[];function test(id,f){try{f();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.message});}}
const attr=(html,name)=>html.match(new RegExp('\\b'+name+'="([^"]*)"'))?.[1];
for(const [id,raw,encoded,semantic]of [
 ['named-once','&gt;','&gt;','>'],['already-escaped-once','&amp;gt;','&amp;gt;','&gt;'],['unknown-entity-literal','&UnknownEkdetaEntity;','&amp;UnknownEkdetaEntity;','&UnknownEkdetaEntity;'],['unicode-and-numeric','中文 &#x1F600; &copy;','中文 😀 ©','中文 😀 ©']
])test(id,()=>{const rawHTML='<img src="p.png" title="'+raw+'">',html=L.inline(rawHTML);assert.equal(attr(html,'title'),encoded);assert.equal(X.decodeEntities(attr(html,'title')).value,semantic);assert.equal(rawHTML,'<img src="p.png" title="'+raw+'">');});
test('URL-ampersand-is-semantic-before-output-escape',()=>{const h=L.inline('<a href="https://e/?a=1&amp;b=2">A</a>');assert.equal(attr(h,'href'),'https://e/?a=1&amp;b=2');assert(!h.includes('&amp;amp;'));});
test('encoded-dangerous-scheme-is-decoded-before-validation',()=>{assert.equal(attr(L.inline('<a href="javascript&#58;alert(1)">A</a>'),'href'),'#');});
test('style-entity-is-decoded-before-style-validation',()=>{const h=L.inline('<span style="color&#58;red">A</span>');assert(h.includes('style="color:red"'));assert(/data-si="\d+"/.test(h));assert(!L.inline('<span style="color:red; background:javascript&#58;x">A</span>').includes('style='));});
console.log(JSON.stringify({suite:'HTML-attribute-source-semantics',checks:checks.length,passed:checks.every(t=>t.passed),failures:checks.filter(t=>!t.passed),scope:'Actual renderer; one entity decode then validation and output escaping, canonical input untouched. Native DOM acceptance separate.'}));process.exitCode=checks.every(t=>t.passed)?0:1;
