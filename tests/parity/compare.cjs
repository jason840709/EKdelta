'use strict';
/* 新舊對照：同一批文件在兩個建置裡渲染，比對畫面結構、論文分頁、LaTeX、匯出 HTML。
   用法：node tests/parity/compare.cjs <基準.html> <新版.html>
   需要 Playwright 與本機 Chrome。EKDELTA_PLAYWRIGHT 可指定 playwright 套件位置。 */
const path=require('node:path');
const {chromium}=require(process.env.EKDELTA_PLAYWRIGHT||'playwright');
const docs=require('./corpus.cjs')();
let browser;
async function collect(html,part){
  browser??=chromium.launch({channel:'chrome',headless:true}); // 記憶體內的隔離環境，不寫磁碟
  const ctx=await (await browser).newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2});
  try{
    /* 這裡會留下大量未存的文件；關掉「尚未儲存」的離開詢問，否則瀏覽器關不掉 */
    await ctx.addInitScript(()=>window.addEventListener('beforeunload',e=>e.stopImmediatePropagation(),true));
    const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto('file://'+path.resolve(html),{waitUntil:'load'});
    await p.evaluate(async()=>{while(!(typeof switchFile==='function'&&window.__CP170B_THEME_MODE__&&files.length>=6&&editor.children.length>0))await new Promise(r=>setTimeout(r,20));await document.fonts.ready;
      const M=window.__CP170B_THEME_MODE__;M.setMode('twthesis');await Promise.all([...document.fonts].filter(f=>/EKdelta|TW_THESIS .* Embedded/.test(f.family)).map(f=>f.load()));M.setMode('markdown');}); // 內嵌字型先全部載入
    const work=p.evaluate(async({part})=>{
      const wait=ms=>new Promise(r=>setTimeout(r,ms)),M=window.__CP170B_THEME_MODE__,res={};
      /* 長文件加速的標記不影響外觀，由 tests/browser/long-document.test.mjs 另外驗證 */
      const norm=h=>h.replace(/ offscreen(?=[ "])/g,'').replace(/ ?--offscreen-(?:height|before|after): ?-?[\d.e-]+(?:px)?;?/g,'').replace(/ style="\s*"/g,'').replace(/data-ll-[a-z-]+="[^"]*"/g,'').replace(/cp162n\d+/g,'N').replace(/\s+/g,' ');
      for(const d of part){
        const r=res[d.id]={},at=s=>{window.parityAt=d.id+' / '+s;};at('掛載');M.setMode('markdown');files.push({id:'x-'+d.id,name:'x.md',content:d.raw});switchFile('x-'+d.id);
        /* 清單投影與缺圖標記是非同步的：連續三次相同才算穩定。 */
        await wait(90);for(let prev='',same=0,n=0;same<3&&n<40;n++){await wait(16);const now=editor.innerHTML;same=now===prev?same+1:0;prev=now;}
        window.__EKD_OFFSCREEN__?.resumeAll?.();r.dom=norm(editor.innerHTML);r.raw=window.__CP98_LOSSLESS_CORE__.activeSource();r.serialize=serialize();
        const K=window.__CP171__;try{r.tex=K.need('emit').mainTex(d.raw,{settings}).tex;}catch(e){r.tex='ERR '+e.message;}
        /* 走真正的匯出指令，攔下要下載的內容，不落地存檔。 */
        for(const [k,name] of [['html','exportHTML'],['texFile','exportTex'],['md','exportMD']]){
          const got=[],make=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
          URL.createObjectURL=b=>{got.push(b);return 'blob:captured';};HTMLAnchorElement.prototype.click=function(){};
          at(name);try{await globalThis[name]();await wait(0);r[k]=got.length?(await Promise.all(got.map(b=>b.text()))).join('\n---\n').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'TIME'):'(沒有輸出)';}
          catch(e){r[k]='ERR '+e.message;}finally{URL.createObjectURL=make;HTMLAnchorElement.prototype.click=click;}
        }
        if(d.raw.length>1500||/twthesis|refs/.test(d.id))for(const mode of ['paper','twthesis','twthesis-en']){
          at(mode);M.setMode(mode);await document.fonts.ready;await wait(60);clearTimeout(paperTimer);paginatePaper();
          const top=editor.getBoundingClientRect().top;
          r[mode]=document.querySelectorAll('#paper-bg .sheet').length+'|'+[...editor.children].map(e=>{const b=e.getBoundingClientRect();return Math.round((b.top-top)*10)/10+','+Math.round(b.height*10)/10;}).join(';');
        }
        if(d.raw.length>1500||/revtex\.0\.(?:[0-9]*0)\./.test(d.id)){
          at('期刊頁面');M.setMode('revtex');await document.fonts.ready;for(let prev='',same=0,n=0;same<3&&n<40;n++){await wait(40);const h=document.querySelector('#revtex-wysiwyg');const now=h?h.innerHTML:'';same=now===prev?same+1:0;prev=now;}
          const host=document.querySelector('#revtex-wysiwyg');r.journalPages=norm(host?host.innerHTML:'(沒有期刊頁面)').replace(/20\d\d年\d+月\d+日/g,'DATE');
          M.setMode('markdown');await wait(0);const K2=window.__CP171__;at('國際論文');try{K2.enterIntlMode();await wait(120);for(let n=0;n<40&&!document.body.classList.contains('cp171-split');n++)await wait(50);/* 右半邊由計時器輪詢後才打開，等它出現；兩秒後還沒有就照實記錄 */for(let n=0;n<60&&document.body.classList.contains('dirty');n++)await wait(50);r.intl=document.body.className.replace(/\s+/g,' ')+'|'+norm((document.querySelector('#editor')||{}).innerHTML||'').length+'|'+(document.querySelectorAll('[class*=cp171]').length>0);}catch(e){r.intl='ERR '+e.message;}try{(K2.exitIntlMode||(()=>M.setMode('markdown')))();}catch(_){}await wait(30);
        }
        M.setMode('markdown');files.splice(files.findIndex(f=>f.id==='x-'+d.id),1);activeId=null;
      }
      return res;
    },{part});
    /* 卡住時說出停在哪一份文件、哪一步，不要無聲地等下去 */
    const limit=Number(process.env.EKDELTA_PARITY_LIMIT||90)*1000;let timer;
    const out=await Promise.race([work,new Promise((_,no)=>{timer=setTimeout(async()=>no(Error('對照逾時，停在 '+await Promise.race([p.evaluate(()=>window.parityAt),new Promise(r=>setTimeout(r,2000,'（頁面沒有回應）'))])+'：'+path.basename(html))),limit);})]).finally(()=>clearTimeout(timer));
    return {out,errors};
  }finally{await ctx.close();}
}
(async()=>{
  const [a,b]=process.argv.slice(2);if(!a||!b){console.error('需要兩個 HTML 路徑');process.exit(2);}
  const N=+(process.env.EKDELTA_WORKERS||5),parts=Array.from({length:N},(_,k)=>docs.filter((_,i)=>i%N===k));
  const run=async h=>{const r=await Promise.all(parts.map(x=>collect(h,x)));return{out:Object.assign({},...r.map(x=>x.out)),errors:r.flatMap(x=>x.errors)};};
  const [A,B]=await Promise.all([run(a),run(b)]);let checks=0;const diff=[];
  for(const id of Object.keys(A.out))for(const k of Object.keys(A.out[id])){checks++;const x=A.out[id][k],y=(B.out[id]||{})[k];if(x!==y){let i=0;while(i<String(x).length&&x[i]===(y||'')[i])i++;diff.push({id,k,at:i,old:String(x).slice(Math.max(0,i-50),i+90),new:String(y).slice(Math.max(0,i-50),i+90)});}}
  /* 圖片載入與忙碌時的計時會造成偶發差異：有差異的文件單獨再比，最多三次，仍不同才算。 */
  for(let round=0;round<3&&diff.length;round++){
    const again=docs.filter(d=>diff.some(x=>x.id===d.id));if(again.length>60)break;
    const [x,y]=await Promise.all([collect(a,again),collect(b,again)]);
    for(let i=diff.length-1;i>=0;i--)if(x.out[diff[i].id][diff[i].k]===y.out[diff[i].id][diff[i].k])diff.splice(i,1);
  }
  const skip=(process.env.EKDELTA_PARITY_KNOWN||'').split(',').filter(Boolean);const real=diff.filter(d=>!skip.includes(d.id+':'+d.k));
  const empty={};for(const o of Object.values(A.out))for(const [k,v] of Object.entries(o))if(!v||/^(ERR|\(沒有輸出)/.test(v))empty[k]=(empty[k]||0)+1;
  console.log(JSON.stringify({docs:docs.length,checks,emptyOrError:empty,different:real.length,errorsOld:A.errors.length,errorsNew:B.errors.length}));
  for(const d of real.slice(0,Number(process.env.SHOW||8)))console.log(JSON.stringify(d));
  if(B.errors.length)console.log(B.errors.slice(0,5));
  process.exitCode=real.length||B.errors.length>A.errors.length?1:0;
  /* 結果已經印出；瀏覽器偶爾關不掉，最多等五秒，不讓整個測試卡住 */
  await Promise.race([(await browser).close(),new Promise(r=>setTimeout(r,5000))]);process.exit();
})().catch(e=>{console.error(e);process.exit(1);});
