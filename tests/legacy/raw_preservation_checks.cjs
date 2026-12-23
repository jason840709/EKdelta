'use strict';
// Execute the real source boundary, both before and after the final adapters load.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../src/scripts'));
const a=fs.readFileSync(path.join(root,'01.js'),'utf8'),b=fs.readFileSync(path.join(root,'06.js'),'utf8');
const section=(s,start,end)=>{const i=s.indexOf(start),j=s.indexOf(end,i+start.length);assert(i>=0&&j>i);return s.slice(i,j);};
const fn=name=>{const m=a.match(new RegExp('^function '+name+'\\([^]*?^\\}', 'm'));assert(m,name);return m[0];};
const c=vm.createContext({window:{},EKInlineSyntax:require(path.join(root,'../shared/inline-scanner.js')),isBuiltinFile:f=>!!f?.builtinKind,console,setTimeout:()=>{}});
vm.runInContext(section(a,'/* CP137_RAW_INTEGRITY_BEGIN','/* CP137_RAW_INTEGRITY_END'),c);
const file={id:'synthetic',name:'literal.md'},fixtures=[];
for(const s of ['<strong>text</strong>','<em>x</em>','&#35; &#46; &#91;','`<strong>literal</strong>`','``a ` <em>x</em>``','$\\text{<strong>x</strong>}$','$$\nx=<b>a</b>\n$$','\\[<strong>x</strong>\\]','    <strong>code</strong>','```html\n<strong>code</strong>\n```','<div><strong>literal</strong></div>','\uE522CP130L0\uE523 <b>x</b>'])
 for(const eol of ['\n','\r\n','\r'])fixtures.push('\uFEFF'+s.replace(/\n/g,eol)+eol);
let checks=0;
for(const source of fixtures){assert.equal(c.rawIntegrityRepairForFile(file,source).text,source,'startup changed literal input');checks++;}
vm.runInContext(section(a,'const MD_HTML_BLOCK_TAGS','function markdownFenceOpen')+'\n'+fn('markdownHtmlBlockOpen')+'\n'+fn('markdownHtmlTagDelta')+'\n'+fn('markdownCodeSpanInfo')+'\n'+fn('markdownCodeSpans')+'\n'+fn('markdownInlineSyntax')+'\n'+fn('markdownDirectPlanTokens')+'\n'+fn('markdownDirectTokens')+'\n'+fn('markdownDirectMask')+'\n'+fn('mathRangesOf'),c);
vm.runInContext(section(b,'function cp162DProtectHtmlBlocks','function cp162DNormRef'),c);
for(const source of fixtures){assert.equal(c.rawIntegrityRepairForFile(file,source).text,source,'final adapter changed literal input');checks++;}
for(const literal of ['`<strong>literal</strong>`','``a ` <em>x</em>``','$\\text{<b>x</b>}$','\\[<em>x</em>\\]','    <strong>literal</strong>','```html\n<strong>code</strong>\n```','<div><strong>literal</strong></div>']){
 const source='&#35; Title&#46;\n\n'+literal;
 const result=c.cp130LegacyRepairForFile(file,source);
 assert.equal(result.text,'# Title.\n\n'+literal,'explicit recovery must protect literal regions');checks++;
}
assert.equal(c.cp130LegacyRepairForFile({builtinKind:'manual'},'<strong>literal</strong>').text,'<strong>literal</strong>');checks++;
console.log('raw preservation: '+checks+' checks passed (startup, final adapter, BOM/EOL, explicit legacy recovery)');
