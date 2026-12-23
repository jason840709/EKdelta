'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const dir=path.resolve(__dirname,'../src/scripts'),X=require('../src/shared/inline-scanner.js');
const {loadLeft}=require('./revtex_emit_checks.cjs'),L=loadLeft(dir),s=fs.readFileSync(path.join(dir,'01.js'),'utf8'),w=fs.readFileSync(path.join(dir,'06.js'),'utf8');
const fn=(text,name)=>{const line=text.match(new RegExp('^function '+name+'[^\\n]*','m'));if(line&&line[0].endsWith('}'))return line[0];const m=text.match(new RegExp('^function '+name+'\\([^]*?^\\}','m'));assert(m,name);return m[0];};
const escape=s.slice(s.indexOf('const escapeHtml = s =>'),s.indexOf('/* ---------- CP14'));
const c=vm.createContext({EKInlineSyntax:X});
vm.runInContext(escape+'\n'+['markdownInlineSyntax','markdownDirectPlanTokens','markdownDirectTokens','markdownSoloImage','upsertImgZoom','toggleImgSyntax'].map(n=>fn(s,n)).join('\n')+'\n'+['cp190ProtectedInlineRanges','cp190ProseReplace','cp190ReserveStash','cp190StashNext'].map(n=>fn(w,n)).join('\n'),c);
let checks=0;const eq=(a,b,name)=>{assert.deepEqual(a,b,name);checks++;};
const attrs=html=>Object.fromEntries([...html.matchAll(/\b(href|src|alt|title)="([^"]*)"/g)].map(m=>[m[1],X.decodeEntities(m[2]).value]));
for(const [raw,url,title] of [
 ['[A](https://e/a_(b))','https://e/a_(b)',undefined],
 ['[A](https://e/a_(b_(c)))','https://e/a_(b_(c))',undefined],
 ['[A](<https://e/a)b(c>)','https://e/a)b(c',undefined],
 ['[A](https://e/a_(b) "T (x))")','https://e/a_(b)','T (x))'],
 ['[A](https://e/?x=1&y=2)','https://e/?x=1&y=2',undefined],
 ['[A](https://e/a"b)','https://e/a"b',undefined],
 ['[A](javascript:alert(1))','#',undefined]
]){
 const html=L.inline(raw);eq(attrs(html).href,url,'complete semantic href');eq(attrs(html).title,title,'exact title');
 eq((html.match(/<a /g)||[]).length,1,'one anchor');eq(html.replace(/<[^>]*>/g,''),'A','no leaked destination suffix');
}
const nested=L.inline('**Outside** [**中😀** and \x60x\x60](https://e/a_(b))');
eq(attrs(nested).href,'https://e/a_(b)','styled label href');
eq(nested.replace(/<[^>]*>/g,''),'Outside 中😀 and x','styled label visible content');
const rawImage='![A\\] &copy;](<photo (2).png> "T > (x)")',expected={src:'photo (2).png',alt:'A] ©',title:'T > (x)'};
eq(attrs(L.inline(rawImage)),expected,'image semantic fields');
const zoom=c.upsertImgZoom(rawImage,50);eq(attrs(zoom),expected,'zoom retains fields');eq(zoom.includes('zoom:50%'),true,'zoom amount');
eq(c.upsertImgZoom(rawImage,100),rawImage,'100% keeps source bytes');
const htmlImage=c.toggleImgSyntax(rawImage);eq(!!htmlImage.err,false,'MD to HTML accepted');eq(attrs(htmlImage.seg),expected,'MD to HTML fields');
const mdImage=c.toggleImgSyntax(htmlImage.seg);eq(!!mdImage.err,false,'HTML to MD accepted');
const t=X.scan(mdImage.seg).tokens.find(t=>t.kind==='image');eq({src:t.destination.value,alt:t.label.value,title:t.title.value},expected,'HTML to MD semantic round trip');
const injected=L.inline('![A](https://e/a"onerror="X)');eq(injected.includes('src="https://e/a&quot;onerror=&quot;X"'),true,'URL quotes stay inside attribute');
eq(L.inline('\uE000000\uE001 **B**').includes('\uE000000\uE001'),true,'private-use source spelling survives');
eq(L.inline('\x60literal \uE0000\uE001\x60').includes('literal \uE0000\uE001'),true,'private-use code spelling survives');
const long='<b>'+('x'.repeat(270000))+'</b>';eq(L.inline(long),'&lt;b&gt;'+('x'.repeat(270000))+'&lt;/b&gt;','over-limit inline source is literal');
for(const [raw,want] of [
 ['\x60[A][r]\x60 [A][r]','\x60[A][r]\x60 REF'],
 ['$[A][r]$ [A][r]','$[A][r]$ REF'],
 ['<code>[A][r]</code> [A][r]','<code>[A][r]</code> REF'],
 ['<span title="[A][r]">x</span> [A][r]','<span title="[A][r]">x</span> REF'],
 ['[B](u_[A][r]) [A][r]','[B](u_[A][r]) REF'],
 ['<!-- [A][r] --> [A][r]','<!-- [A][r] --> REF']
])eq(c.cp190ProseReplace(raw,/\[A\]\[r\]/g,()=> 'REF'),want,'prose resolver respects literal ranges');
console.log(JSON.stringify({suite:'inline-render-and-fields',checks,passed:true}));

