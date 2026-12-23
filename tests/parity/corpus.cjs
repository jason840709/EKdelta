'use strict';
/* 新舊對照用的合成語料：現有測試案例加上六份內建文件的組合。不含任何私人稿件。
   模板裡的版面設定區塊是 1.3.2 之後才有的，比的時候拿掉。 */
const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'../..');
module.exports=function corpus(){
  const docs=[];const add=(id,raw)=>{if(typeof raw==='string'&&raw.length)docs.push({id,raw});};
  const walk=(prefix,v,depth)=>{ if(depth>5||v==null)return;
    if(typeof v==='string'){ if(/[\n#*_`$\[|>-]/.test(v)&&v.length>3&&v.length<20000)add(prefix,v); return; }
    if(Array.isArray(v)){v.forEach((x,i)=>walk(prefix+'.'+i,x,depth+1));return;}
    if(typeof v==='object')for(const k of ['md','raw','src','source','input','markdown','text','cases'])if(k in v)walk(prefix+'.'+(v.id||k),v[k],depth+1);
  };
  const cases=require(path.join(root,'tests/legacy/revtex_cases.cjs'));walk('revtex',Array.isArray(cases)?cases:Object.values(cases),0);
  walk('container',JSON.parse(fs.readFileSync(path.join(root,'tests/legacy/container_payload_cases.json'),'utf8')),0);
  for(const f of ['docs/manual.zh.md','docs/manual.en.md','docs/developer-notes.zh.md','docs/welcome.zh.md','templates/taiwan-thesis.zh.md','templates/taiwan-thesis.en.md','templates/international-paper.md'])add(f,fs.readFileSync(path.join(root,f),'utf8').replace(/```twthesis-settings\n[\s\S]*?\n```\n\n/,''));
  add('refs-in-quote','[a][x] ![p][y] [Z z][]\n\n> [x]: https://e.org "T"\n> > [y]: a.png\n\n[z  Z]: <https://z.org>\n\n[x]: https://second.org\n\n- [a][x]\n  - [b][y]\n');
  add('eol-bom','\ufeff# 標題\r\n\r\n段落一  \r\n續行\r\n\r\n```js\r\nlet a=1;\r\n```\r\n');
  return docs;
};
