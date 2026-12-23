'use strict';
// Actual 01/02/06 source in VM; checks table row ownership/content and code
// payload/source spans. No browser, renderer stand-in, package or filesystem save.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const args=process.argv.slice(2),opt=n=>{const i=args.indexOf(n);return i<0?null:args[i+1];};
const S=path.resolve(opt('--src')||path.join(__dirname,'../src/scripts'));
const cases=JSON.parse(fs.readFileSync(path.join(__dirname,'container_payload_cases.json'),'utf8'));
const one=fs.readFileSync(path.join(S,'01.js'),'utf8'),two=fs.readFileSync(path.join(S,'02.js'),'utf8'),six=fs.readFileSync(path.join(S,'06.js'),'utf8');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);if(i<0||j<=i)throw Error('source boundary: '+a);return s.slice(i,j);};
const {loadLeft,loadPipeline}=require('./revtex_emit_checks.cjs'),L=loadLeft(S),P=loadPipeline(S);
const c=vm.createContext({window:{__CP163C_PROFILE__:{options:()=>({})}},settings:{theme:'github',srcmode:false},blocks:[],performance:{now:()=>0},splitTableRow:L.splitRow,inlineMD:L.inline});
vm.runInContext(cut(two,"const TABLE_LAYOUT_MARK =",'/* CP50:表格儲存格跳脫')+
 cut(one,'function isMathClose(line){','/* 找出原始字串中「行內公式」')+
 cut(one,'const RE = {','/* CP91/CP92')+cut(one,'function blockType(src){','/* CP152')+
 cut(six,'const CP162 =','function cp162AstShape')+
 cut(six,'/* CP165 —','\n\nwindow.__CP162_CONTAINER_AST__')+
 '\nthis.api={split:splitToBlocks,type:blockType,model:parseTableModel,row:markdownTableRow,parse:(md,opt)=>{blocks=splitToBlocks(md);return cp162Parse(blocks,opt||{});}};',c,{timeout:2000});
const plain=x=>JSON.parse(JSON.stringify(x)),out={method:'Real self-owned 01/02/06 functions in Node VM plus 15/17/18 AST/TeX pipeline; actual table cells, code payload and source records, not native/browser validation.',sourceHashes:Object.fromEntries([['01',one],['02',two],['06',six],...['15','17','18'].map(n=>[n,fs.readFileSync(path.join(S,n+'.js'),'utf8')])].map(([k,v])=>[k,crypto.createHash('sha256').update(v).digest('hex')])),checks:[],diagnostics:[]};
function record(id,input,actual,want){actual=plain(actual);want=plain(want);out.checks.push({id,input,actual,want,pass:JSON.stringify(actual)===JSON.stringify(want)});}
const collect=(n,type)=>[...(n.type===type?[n]:[]),...(n.children||[]).flatMap(x=>collect(x,type))];
const inlineText=ns=>(ns||[]).map(n=>n.value||inlineText(n.children)).join('');
function texRows(tex){
 const body=String(tex).match(/\\begin\{tabular\}\{[^\n]+\}\n([\s\S]*?)\\end\{tabular\}/)?.[1]||'';
 return body.split('\n').filter(s=>s.endsWith('\\\\')).map(s=>s.slice(0,-2).split('&').map(x=>x.trim()));
}
for(const f of cases.tables){
 const blocks=Array.from(c.api.split(f.raw));
 record('table/'+f.id+'/ownership',f.raw,blocks,[f.raw]);
 record('table/'+f.id+'/cells',f.raw,c.api.model(blocks[0]).rows,f.rows);
 record('table/'+f.id+'/raw-roundtrip',f.raw,blocks.join('\n'),f.raw);
 record('table/'+f.id+'/markdown-ast-owner',f.raw,collect(c.api.parse(f.raw),'table').map(n=>n.raw),[f.raw]);
 const doc=P.P.parse(f.raw),t=doc.blocks.find(b=>b.type==='table');
 const astRows=t?[t.header.map(inlineText),...t.rows.map(r=>t.header.map((_,i)=>inlineText(r[i])))]:null;
 const expectedAst=f.rows.map(r=>r.map(x=>x==='`a|b`'?'a|b':x));
 record('table/'+f.id+'/revtex-ast-cells',f.raw,{blocks:doc.blocks.map(x=>x.type),rows:astRows},{blocks:['table'],rows:expectedAst});
 const expectedTex=f.rows.map(r=>r.map(x=>x==='`a|b`'?'\\texttt{a|b}':x==='a|b'?'a\\textbar{}b':x));
 record('table/'+f.id+'/tex-emitted-cells',f.raw,texRows(P.emit(f.raw,{},'submission').tex),expectedTex);
}
const head='| A | B |\n| --- | --- |\n| x | y |';
for(const f of cases.tableStops){
 const raw=head+'\n'+f.tail,blocks=Array.from(c.api.split(raw));
 record('table-stop/'+f.id,raw,{table:blocks[0],firstAfter:blocks[1],raw:blocks.join('\n')},{table:head,firstAfter:f.firstAfter,raw});
}
const codeData=n=>({body:n.bodyLines.map(x=>x.text).join('\n'),source:n.source,content:n.content,meta:n.meta,physical:n.bodyLines.map(x=>x.record?{raw:x.record.raw,sliceStart:x.sliceStart,sliceEnd:x.sliceEnd,text:x.text}:x)});
for(const f of cases.code){
 const doc=c.api.parse(f.raw,{strict:!!f.strict}),codes=collect(doc,'indented_code');
 record('code/'+f.id+'/payload',f.raw,codes.map(n=>n.bodyLines.map(x=>x.text).join('\n')),f.bodies);
 record('code/'+f.id+'/raw-roundtrip',f.raw,Array.from(c.api.split(f.raw)).join('\n'),f.raw);
 if(f.contentStarts)record('code/'+f.id+'/source-content-starts',f.raw,codes.flatMap(n=>n.content.segments.map(x=>x.localStart)),f.contentStarts);
 out.diagnostics.push({id:f.id,input:f.raw,code:codes.map(codeData)});
}
for(const spaces of [6,8,10]){
 const raw='- Parent\n\n'+' '.repeat(spaces)+'X';
 out.diagnostics.push({id:'unasserted-list-prefix-'+spaces,input:raw,code:collect(c.api.parse(raw),'indented_code').map(codeData)});
}
out.passed=out.checks.filter(x=>x.pass).length;out.failed=out.checks.length-out.passed;
if(opt('--report'))fs.writeFileSync(path.resolve(opt('--report')),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify({passed:out.passed,total:out.checks.length,failed:out.checks.filter(x=>!x.pass).map(x=>({id:x.id,actual:x.actual,want:x.want}))}));
process.exitCode=out.failed?2:0;
