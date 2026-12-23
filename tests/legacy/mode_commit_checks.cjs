'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../src/scripts/14.js'),'utf8');
const fn=name=>{const m=source.match(new RegExp('^function '+name+'\\([^]*?^\\}', 'm'));assert(m,name);return m[0];};
let calls=[],committed=false;const settings={cp170Mode:'markdown',cp170VisualTheme:'github'};
const ctx=vm.createContext({settings,MODES:['markdown','twthesis'],DARK_VISUALS:new Set(),composing:false,saveComposing:()=>ctx.composing,TT:x=>x,toast:x=>calls.push('toast'),
 commitPaperEdit:()=>calls.push('paper'),commitMathEdit:()=>{calls.push('inline');committed=true;},exitTableEdit:()=>calls.push('table'),deactivate:()=>calls.push('block'),commitCurrent:()=>calls.push('save'),
 ensureState:()=>({mode:settings.cp170Mode}),effectiveMarkdownTheme:x=>x,coreSetTheme:()=>{assert(committed,'layout changed before inline host commit');calls.push('layout');},applyPaletteOverlay:()=>{},persist:()=>{},buildMenubar:()=>{},
 window:{__CP171__:{flags:()=>({splitOpen:true}),setFlag:()=>{assert(committed,'panel closed before inline host commit');calls.push('panel');}}}});
vm.runInContext(fn('commitModeEdits')+'\n'+fn('setMode'),ctx);
assert.equal(ctx.setMode('twthesis'),'twthesis');assert.deepEqual(calls,['paper','inline','table','block','save','panel','layout']);
calls=[];committed=false;ctx.composing=true;assert.equal(ctx.setMode('markdown'),'twthesis');assert.deepEqual(calls,['toast']);assert.equal(settings.cp170Mode,'twthesis');
ctx.composing=false;calls=[];assert.equal(ctx.setMode('markdown'),'markdown');assert.equal(calls[0],'paper');assert(calls.indexOf('inline')<calls.indexOf('panel'));
calls=[];committed=false;ctx.commitMathEdit=()=>{calls.push('inline-conflict');return false;};assert.equal(ctx.setMode('twthesis'),'markdown');assert.deepEqual(calls,['paper','inline-conflict']);assert.equal(settings.cp170Mode,'markdown');
ctx.composing=true;ctx.MODES.push('twthesis-en');ctx.setTwThesisChineseVariant=()=>{throw Error('blocked variant applied');};ctx.setTwThesisEnglishVariant=ctx.setTwThesisChineseVariant;
for(const name of ['modeChineseVariant','modeEnglishVariant']){const line=source.match(new RegExp('^function '+name+'[^\\n]+$', 'm'));assert(line);vm.runInContext(line[0],ctx);assert.equal(ctx[name]('print'),false);assert.equal(settings.cp170Mode,'markdown');}
const kernel=fs.readFileSync(path.join(__dirname,'../src/scripts/15.js'),'utf8');
for(const name of ['toggleSplit: () =>','enterIntlMode: () =>']){const part=kernel.slice(kernel.indexOf(name),kernel.indexOf(name)+400);assert(part.includes('.commitEditing()'),name+' must commit editing hosts');}
console.log('mode editing boundary: commit order, IME refusal and public split entry points passed');

// The actual paper textarea stops propagation; verify its own command route.
const paperSource=fs.readFileSync(path.join(__dirname,'../src/scripts/04.js'),'utf8');
const paperHandler=paperSource.match(/\$\('#pe-text'\)\.addEventListener\('keydown', e => \{([\s\S]*?)^\}\);/m);assert(paperHandler);
for(const id of ['file.save','file.saveAsMD']){
 let prevented=false,stopped=false,ran=0;
 const e={key:'s',metaKey:true,stopPropagation:()=>{stopped=true;},preventDefault:()=>{prevented=true;}};
 const h=vm.createContext({e,imeKey:()=>false,KEYMAP:{save:{id,run:()=>{ran++;}}},eventSig:()=> 'save'});
 vm.runInContext('(function(e){'+paperHandler[1]+'})(e)',h);
 assert.equal(stopped,true);assert.equal(prevented,true,id);assert.equal(ran,1,id);
}
console.log('paper textarea: save and save-copy dispatch while retaining its editing host');
