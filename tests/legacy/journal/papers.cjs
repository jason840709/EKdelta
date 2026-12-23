// Real Markdown parser, emitter and offline host. No local TeX installation.
'use strict';
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {compile} = require('../../desktop/src/journal');
const {loadSharedInline} = require('../shared_inline_loader.cjs');
const dir = path.resolve(__dirname, '../..');
const root = path.join(dir, 'desktop/resources/journal/linux-x64');
const settings = { cp171: { enabled:true, splitOpen:true } };
const win = { addEventListener(){}, ekdeltaJournal:{
  compile: (mainTex,files) => compile(root,{mainTex,files},new AbortController().signal)
}};
const ctx = vm.createContext({ console, settings, window:win, Uint8Array, URL, TextEncoder, atob });
const src = path.join(dir,'src/scripts');
loadSharedInline(src,ctx);
for (const f of ['15','17','18','19'])
  vm.runInContext(fs.readFileSync(path.join(src,f+'.js'),'utf8'),ctx,{filename:f+'.js'});
const E = win.__CP171__.need('engine');
async function run(md) {
  const {compile:r} = await E.compileMarkdown(md,[]);
  assert(r.ok,r.log.slice(-1700));
  const text = execFileSync('pdftotext',['-','-'],{input:r.pdf,encoding:'utf8'});
  assert(!text.includes('[?]') && !text.includes('??'));
  console.log('PASS',settings.revtexSociety,settings.revtexJournal,settings.revtexMode,r.ms,'ms',r.pdf.length,'bytes');
  return text;
}
async function suite(){
  const builtin = fs.readFileSync(path.join(dir,'templates/international-paper.md'),'utf8');
  Object.assign(settings,{revtexSociety:'aps',revtexJournal:'prl',revtexMode:'reprint'});
  const text = await run(builtin);
  assert.match(text,/First Author/); assert.match(text,/Bardeen/);
  const body = [
    '```revtex-frontmatter', 'title: Scattering', 'author: Rain',
    'affiliation: University', '```', '',
    'Scattered light [[1]].', '', '$$ E = h \\nu $$', '',
    '```revtex-bibliography', '[1] A. Star, Clouds 1, 2 (2023).', '```'
  ].join('\n');
  for (const [society,journal,mode] of [
    ['aps','prb','preprint'], ['aip','jcp','reprint'], ['aapm','mph','reprint'], ['sor','jor','reprint']
  ]) {
    Object.assign(settings,{revtexSociety:society,revtexJournal:journal,revtexMode:mode,
      revtexCitation:society === 'sor' ? 'author-year' : 'numerical'});
    const text = await run(body);
    assert.match(text,/Scattered/); assert.match(text,/Clouds/);
  }
  // The official archive has no sornum4-2.bst. Tectonic still exits zero
  // and writes a PDF; that partial output must never be presented as fresh.
  settings.revtexCitation = 'numerical';
  const {compile: bad} = await E.compileMarkdown(body,[]);
  assert(!bad.ok && !bad.pdf);
  assert.match(bad.log,/sornum4-2\.bst/);
  console.log('REFUSED: SOR numeric bibstyle unavailable, no PDF returned');
}
suite().catch(e=>{console.error(e);process.exitCode=1;});
