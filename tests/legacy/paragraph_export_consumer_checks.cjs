'use strict';
/* Real 04 export consumers + real 01/02/06 canonical parser and export emitter.
   Download and detached DOM are I/O boundaries. No browser/download claim. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const {loadExportContext}=require('./paragraph_export_checks.cjs');
const file=path.resolve(__dirname,'../src/scripts/04.js'),s=fs.readFileSync(file,'utf8');
function cut(a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);}
function setup(raw){
 const c=loadExportContext(),events=[],downloads=[];c.seed();const before=JSON.parse(JSON.stringify(c.state()));
 Object.assign(c,{commitCurrent:()=>events.push('commit'),activeFile:()=>({name:'Field & code.md'}),
  losslessActiveNormalized:()=>{events.push('source');return raw;},MD_EXPORT_CSS:'/* test CSS */',
  download:(name,mime,html)=>{events.push('download');downloads.push({name,mime,html});},toast:()=>events.push('toast'),
  dirHandle:null,imgDirHandle:null});
 c.window.__CP162_CONTAINER_AST__={exportHTMLBody:value=>{events.push('body');assert.equal(value,raw);return c.exportBody(value);}};
 c.document.createElement=name=>{assert.equal(name,'div');return {innerHTML:'',querySelectorAll:selector=>{assert.equal(selector,'img');return [];}};};
 vm.runInContext(cut('function exportHTML(){','/* CP14:穩妥本地儲存')+cut('async function exportHTMLEmbedded(){','/* 拖放:圖片檔'),c);
 return {c,events,downloads,before};
}
const checks=[];async function check(id,fn){try{await fn();checks.push({id,pass:true});}catch(e){checks.push({id,pass:false,error:e.message});}}
(async()=>{
 await check('standard export consumes canonical joined body, not per-record rendering',()=>{
  const f=setup('**Alpha `x\n中文😀` Omega**');f.c.exportHTML();assert.deepEqual(f.events,['commit','source','body','download','toast']);
  assert.equal(f.downloads[0].name,'Field & code.html');assert.equal(f.downloads[0].mime,'text/html');
  assert.match(f.downloads[0].html,/<strong>Alpha <code[^>]*>x\n中文😀<\/code> Omega<\/strong>/);
  assert(f.downloads[0].html.includes('<title>Field &amp; code.md</title>'));assert(!/data-(si|mi|cp\d)|source-shadow/.test(f.downloads[0].html));
  assert.deepEqual(JSON.parse(JSON.stringify(f.c.state())),f.before);
 });
 await check('embedded export consumes joined HTML and retains existing final download path',async()=>{
  const f=setup('Alpha <abbr title="a > b">One\nTwo</abbr>\n\nFirst  \nSecond');await f.c.exportHTMLEmbedded();
  assert.deepEqual(f.events,['commit','source','body','toast','download','toast']);assert.equal(f.downloads[0].name,'Field & code.embedded.html');
  assert(f.downloads[0].html.includes('<abbr title="a &gt; b">One\nTwo</abbr>'));assert(f.downloads[0].html.includes('<br class="md-hardbreak">'));
  assert.deepEqual(JSON.parse(JSON.stringify(f.c.state())),f.before);
 });
 for(const method of ['exportHTML','exportHTMLEmbedded'])await check(method+' propagates body failure without a fallback download',async()=>{
  const f=setup('One');f.c.window.__CP162_CONTAINER_AST__.exportHTMLBody=()=>{throw Error('body-failed');};
  await assert.rejects(async()=>f.c[method](),/body-failed/);assert.equal(f.downloads.length,0);
  assert.deepEqual(JSON.parse(JSON.stringify(f.c.state())),f.before);
 });
 const out={suite:'paragraph-export-consumer',sourceSha256:crypto.createHash('sha256').update(s).digest('hex'),checks:checks.length,passed:checks.filter(c=>c.pass).length,failed:checks.filter(c=>!c.pass).length,results:checks};
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));process.exitCode=out.failed?1:0;
})();
