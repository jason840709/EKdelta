#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {P,emit}=require('./revtex_emit_checks.cjs').loadPipeline(path.resolve(__dirname,'../src/scripts'));
const checks=[],head='| A | B |\n| --- | --- |\n| x | y |';
function test(id,fn){try{fn();checks.push({id,passed:true});}catch(e){checks.push({id,passed:false,error:e.message});}}
const sourceCases=[
 ['review-heading','# After | heading','heading'],
 ['review-list','- After | item','list'],
 ['review-tilde-fence','~~~text | info\nAfter\n~~~','code_block'],
 ['backtick-fence','```text | info\nAfter\n```','code_block'],
 ['quote','> After | quote','blockquote'],
 ['indented-code','    After | code','code_block'],
 ['horizontal-rule','---\nAfter','thematic_break'],
 ['plain-paragraph','After paragraph','paragraph'],
 ['escaped-pipe-only','After a\\|b','paragraph'],
 ['code-pipe-only','After `a|b`','paragraph'],
 ['math-pipe-only','After $a|b$','paragraph']
];
for(const [id,tail,type] of sourceCases)test(id+'-keeps-next-source-owner-and-emitted-text',()=>{
 const md=head+'\n'+tail,ast=P.parse(md);assert.equal(ast.blocks[0].type,'table');assert.equal(ast.blocks[0].rows.length,1,'next block was swallowed as row');assert.equal(ast.blocks[1].type,type);assert.equal(P.inlineText(ast.blocks[0].rows[0][0]),'x');assert.equal(P.inlineText(ast.blocks[0].rows[0][1]),'y');
 if(id.includes('fence'))assert.equal(ast.blocks[1].value,'After');
 const tex=emit(md,{},'submission').tex;assert(tex.includes('After'),'later text must be emitted');assert(!tex.includes('\\# After & heading'),'heading must not become table cells');assert(!tex.includes('- After & item'),'list must not become table cells');
});
for(const [id,row,cells] of [
 ['short-outer','|OnlyCell|',['OnlyCell']],['empty-cell','| |',['']],['code-cell','|`a|b`|',['a|b']],['escaped-cell','|a\\|b|',['a|b']],['missing-final','|OnlyCell',['OnlyCell']],['missing-first','OnlyCell|',['OnlyCell']],['no-outer','FirstCell|SecondCell',['FirstCell','SecondCell']]
])test(id+'-keeps-incomplete-row-cell-values',()=>{
 const md=head+'\n'+row,ast=P.parse(md),table=ast.blocks[0];assert.equal(ast.blocks.length,1);assert.equal(table.rows.length,2);assert.deepEqual(Array.from(table.rows[1],c=>P.inlineText(c)),cells);const tex=emit(md,{},'submission').tex;for(const cell of cells)if(cell&&!cell.includes('|'))assert(tex.includes(cell));
});
test('escaped-block-prefix-is-row-data',()=>{const ast=P.parse(head+'\n\\# Literal | cell');assert.equal(ast.blocks.length,1);assert.deepEqual(Array.from(ast.blocks[0].rows[1],c=>P.inlineText(c)),['# Literal','cell']);});
test('code-and-math-prefix-are-cell-data',()=>{for(const row of ['`# Literal` | cell','$-x$ | cell']){const ast=P.parse(head+'\n'+row);assert.equal(ast.blocks.length,1);assert.equal(ast.blocks[0].rows.length,2);assert.equal(ast.blocks[0].rows[1].length,2);}});
console.log(JSON.stringify({suite:'REVTeX-table-boundary',checks:checks.length,passed:checks.every(x=>x.passed),failures:checks.filter(x=>!x.passed)}));process.exitCode=checks.every(x=>x.passed)?0:1;
