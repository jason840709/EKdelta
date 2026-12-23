'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../src/scripts/01.js'),'utf8');
const fn=(name,required=true)=>{const m=src.match(new RegExp('^function '+name+'\\([^]*?^\\}', 'm'));if(required)assert(m,name);return m?m[0]:'';};
const block={isConnected:true},host={isConnected:true,textContent:'`` `edgeZ` ``'};
const raw='Before `` `edge` `` after',info={i:0,raw,start:7,end:19,blockEl:block,isPlain:true};
const ctx=vm.createContext({window:{},blocks:[raw],editor:{children:[block]},activeIndex:-1,mathEditEl:host,mathEditInfo:info,composing:false,
 editContextValid:()=>true,structuredLocalText:e=>e.textContent,inlineBodyBounds:()=>({s:0}),getRawText:e=>e.textContent});
vm.runInContext(fn('pendingLocalEditSource',false)+'\n'+fn('serialize'),ctx);
let checks=0;
assert.equal(ctx.serialize(),'Before `` `edgeZ` `` after','saving must include the open local host');checks++;
host.textContent='`` `edgeZQ` ``';assert.equal(ctx.serialize(),'Before `` `edgeZQ` `` after');checks++;
assert.equal(ctx.blocks[0],raw,'snapshot must not mutate canonical blocks');assert.equal(info.raw,raw);assert.equal(info.end,19);assert.equal(ctx.mathEditEl,host);checks+=4;
ctx.activeIndex=0;ctx.getRawText=()=>'<mixed rendered DOM>';assert.equal(ctx.serialize(),'Before `` `edgeZQ` `` after');ctx.activeIndex=-1;checks++;
ctx.blocks[0]='Newer external source';assert.equal(ctx.serialize(),'Newer external source','a stale local base must not overwrite newer canonical text');ctx.blocks[0]=raw;checks++;
for(const change of [()=>{ctx.composing=true;},()=>{block.isConnected=false;},()=>{ctx.editContextValid=()=>false;},()=>{info.i=-1;},()=>{info.end=Infinity;}]){
 ctx.composing=false;block.isConnected=true;ctx.editContextValid=()=>true;info.i=0;info.end=19;change();assert.equal(ctx.serialize(),raw,'invalid context must not read a stale host');checks++;
}
ctx.composing=false;block.isConnected=true;ctx.editContextValid=()=>true;info.i=0;info.end=19;
for(const c of [
 {raw:'# Head',start:0,end:6,text:'New',plain:true,bound:2,want:'# New'},
 {raw:'A $x$ B',start:3,end:4,text:'x+1',plain:false,bound:0,want:'A $x+1$ B'},
 {raw:'- Item',start:2,end:6,text:'First\nSecond',plain:true,bound:2,want:'- First\nSecond'},
 {raw:'`old`',start:0,end:5,text:'`new`',plain:false,il:true,bound:0,want:'`new`'}
]){ctx.blocks[0]=c.raw;Object.assign(info,{raw:c.raw,start:c.start,end:c.end,isPlain:c.plain,isIl:!!c.il});host.textContent=c.text;ctx.inlineBodyBounds=()=>({s:c.bound});assert.equal(ctx.serialize(),c.want);checks++;}
const preview=fs.readFileSync(path.join(__dirname,'../src/scripts/21.js'),'utf8'),pfn=preview.match(/^function pendingEdit\([^]*?^\}/m);assert(pfn);vm.runInContext(pfn[0],ctx);
assert.equal(ctx.pendingEdit().text,'`new`');checks++;
host.textContent='`old`';assert.equal(ctx.pendingEdit(),null);checks++;
console.log('pending input source: '+checks+' checks passed; read-only snapshot preserves active host');
