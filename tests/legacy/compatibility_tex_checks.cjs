'use strict';
// Compile focused semantic regressions with the existing local TeX installation.
const fs=require('fs'),path=require('path'),cp=require('child_process'),assert=require('assert/strict'),crypto=require('crypto');
const {loadPipeline}=require('./revtex_emit_checks.cjs');
const dest=process.argv[2];if(!dest)throw Error('usage: node tests/compatibility_tex_checks.cjs OUTPUT_DIRECTORY');
const OUT=path.resolve(dest),P=loadPipeline(path.resolve(__dirname,'../src/scripts'));
const cases=[
 {id:'closed-math-tail',md:'$$x=1$$ {#eq:x} {-}\n\nAfterClosedEquation',text:['AfterClosedEquation']},
 {id:'unclosed-math',md:'$$\nx=1\n\nAfterUnclosedMath',text:['AfterUnclosedMath','$$']},
 {id:'indented-heading',md:'    # LiteralHeading',text:['# LiteralHeading']},
 {id:'list-heading',md:'- ## NestedHeading\n- OtherItem',text:['NestedHeading','OtherItem']},
 {id:'html-paragraphs',md:'<p><strong>StrongWord</strong> and <em>ItalicWord</em></p>\n\nAfterHTML',text:['StrongWord','ItalicWord','AfterHTML'],not:['<p>','</p>']},
 {id:'html-literal',md:'<div>Literal *stars* and $cash$ and [label][ref]</div>',text:['*stars*','$cash$','[label][ref]']},
 {id:'quote-reference',md:'[QuotedRefText][r]\n\n> [r]: https://example.org/quote',text:['QuotedRefText'],uri:'https://example.org/quote'},
 {id:'list-reference-first-wins',md:'[FirstRefText][r]\n\n- [r]: https://example.org/first\n\n[r]: https://example.org/second',text:['FirstRefText'],uri:'https://example.org/first'},
 {id:'balanced-destination',md:'[BalancedLink](https://example.org/a_(b))',text:['BalancedLink'],uri:'https://example.org/a_(b)'},
 {id:'deep-balanced-destination',md:'[DeepLink](https://example.org/a_(b_(c)))',text:['DeepLink'],uri:'https://example.org/a_(b_(c))'},
 {id:'quoted-parenthesis-title',md:'[TitleLink](https://example.org/a_(b) "T (x))")',text:['TitleLink'],uri:'https://example.org/a_(b)'},
 {id:'angle-parenthesis-destination',md:'[AngleLink](<https://example.org/a)b(c>)',text:['AngleLink'],uri:'https://example.org/a)b(c'},
 {id:'escaped-parenthesis-destination',md:'[EscapedLink](https://example.org/a_\\(b\\))',text:['EscapedLink'],uri:'https://example.org/a_(b)'},
 {id:'code-padding',md:'Code: `` `a` `` and ``a`b``.',text:['`a`','a`b']},
 {id:'indented-fence',md:'    ```tex\n    \\alpha + \\beta\n    ```',text:['```tex','alpha','beta']},
 {id:'literal-reference-in-code',md:'`[fake]: https://example.org/fake`\n\nUnresolved [label][fake]',text:['[fake]:','Unresolved','[label][fake]']}
];
fs.mkdirSync(OUT,{recursive:true});const out={schema:'ekdelta-compatibility-pdf/1',started:new Date().toISOString(),source:path.resolve(__dirname,'../src/scripts'),sourceSHA256:Object.fromEntries(['17.js','18.js'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'../src/scripts',n))).digest('hex')])),cases:[]};
for(const c of cases){const r={id:c.id};out.cases.push(r);try{
 const dir=path.join(OUT,c.id);fs.mkdirSync(dir,{recursive:true});const emitted=P.emit(c.md,{revtexHyperref:true},'submission');fs.writeFileSync(path.join(dir,'main.tex'),emitted.tex);
 for(let run=0;run<2;run++){const res=cp.spawnSync('/Library/TeX/texbin/pdflatex',['-interaction=nonstopmode','-halt-on-error','main.tex'],{cwd:dir,encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024});assert.equal(res.status,0,res.stdout.slice(-1200));}
 r.compiled=true;
 const py='import fitz,json,sys\nd=fitz.open(sys.argv[1])\nprint(json.dumps({"text":"\\n".join(p.get_text() for p in d),"links":[x.get("uri") for p in d for x in p.get_links() if x.get("uri")]},ensure_ascii=False))';
 const res=cp.spawnSync('/opt/anaconda3/bin/python',['-B','-c',py,path.join(dir,'main.pdf')],{encoding:'utf8',timeout:15000});assert.equal(res.status,0,res.stderr);const pdf=JSON.parse(res.stdout),text=pdf.text.replace(/\s+/g,' ');r.text=text;r.links=pdf.links;
 for(const word of c.text)assert(text.includes(word),'PDF missing '+word);
 for(const word of c.not||[])assert(!text.includes(word),'PDF contains unwanted '+word);
 if(c.uri)assert(pdf.links.includes(c.uri),'PDF URI missing '+c.uri);
 r.ok=true;
 }catch(e){r.ok=false;r.error=String(e.message||e);console.error(c.id+': '+r.error);}}
out.finished=new Date().toISOString();out.passed=out.cases.filter(x=>x.ok).length;fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(out,null,2)+'\n');console.log('focused TeX/PDF: '+out.passed+'/'+cases.length+' passed, with extracted PDF text and URI checks');process.exit(out.passed===cases.length?0:1);
