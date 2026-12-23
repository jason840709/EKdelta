import { escapeHtml } from '../core/settings-rules.ts';
import { inPaperMode, settings } from '../core/state.ts';
import { cp191ExportContext } from './containers/parse.ts';
import { Markdown } from './engine.ts';
import { mathHTML } from './math-render.ts';
import { markdownOptions } from './profile-options.ts';
import { blockTypeLayer2, inlineMDLayer4, renderBlockHTMLLayer4 } from './profiles.ts';

/* CP163C Markdown profiles and options: end */

/* CP164 — Markdown-compatible Unicode punctuation, smart typography and math edges.
   Ordinary rendered Markdown only. Paper/TW_THESIS pagination, TW_THESIS custom tables,
   source mode and thesis export continue to use their established paths. */

function ordinary(){return !!cp191ExportContext||!settings.srcmode&&!(typeof inPaperMode==='function'&&inPaperMode());}
function options(){return markdownOptions()||{};}
function unicodeSyntax(raw){
  let s=String(raw==null?'':raw);
  const o=options();if(!o.remapUnicodePunctuation)return s;
  /* Extended inline grammar remaps only syntax-shaped punctuation on
     parse. Standalone 〉, 【toc】, Unicode task brackets and Unicode rules stay
     literal, matching the original reset/load pathway. */
  s=s.replace(/<![—–]([\s\S]*?)[—–]>/g,'<!--$1-->');
  s=s.replace(/<([A-Za-z][^<>]*?)>/g,m=>m.replace(/[“”„‟«»]/g,'"').replace(/[‘’‚‛‹›]/g,"'"));
  s=s.replace(/!【([^】\n]*)】[（(]([\s\S]*?)[）)]/g,'![$1]($2)');
  s=s.replace(/【([^】\n]+)】[（(]([\s\S]*?)[）)]/g,'[$1]($2)');
  return s;
}
function smartDashText(text,o){
  if(!o.convertSmartOnRender||!o.smartDash)return [{text}];
  const out=[];let i=0,buf='';
  const flush=()=>{if(buf){out.push({text:buf});buf='';}};
  while(i<text.length){
    if(text.startsWith('---',i)){flush();out.push({text:'—',source:'---',kind:'em-dash'});i+=3;continue;}
    if(text.startsWith('--',i)){flush();out.push({text:o.twoHyphensToEm?'—':'–',source:'--',kind:o.twoHyphensToEm?'em-dash':'en-dash'});i+=2;continue;}
    if(text.startsWith('...',i)&&text[i+3]!=='.'){flush();out.push({text:'…',source:'...',kind:'ellipsis'});i+=3;continue;}
    buf+=text[i++];
  }
  flush();return out;
}
function quoteParts(text,o){
  if(!o.convertSmartOnRender||!o.smartQuote)return [{text}];
  const out=[];let buf='',openDouble=true,openSingle=true;
  const flush=()=>{if(buf){out.push({text:buf});buf='';}};
  const before=i=>i?text[i-1]:'';const after=i=>i+1<text.length?text[i+1]:'';
  for(let i=0;i<text.length;i++){
    const ch=text[i];if(ch!=="'"&&ch!=='"'){buf+=ch;continue;}
    flush();const p=before(i),n=after(i),word=/[\p{L}\p{N}]/u;
    if(ch==="'"){
      let rep;
      if(word.test(p)&&word.test(n))rep='’';
      else if(!p||/[\s([{\-\/“]/.test(p)){rep='‘';openSingle=false;}
      else if(!n||/[\s)\]}.，。；：！？!?;:,]/.test(n)){rep='’';openSingle=true;}
      else {rep=openSingle?'‘':'’';openSingle=!openSingle;}
      out.push({text:rep,source:"'",kind:rep==='‘'?'open-single':'close-single'});
    }else{
      let rep;
      if(!p||/[\s([{\-\/‘]/.test(p)){rep='“';openDouble=false;}
      else if(!n||/[\s)\]}.，。；：！？!?;:,]/.test(n)){rep='”';openDouble=true;}
      else {rep=openDouble?'“':'”';openDouble=!openDouble;}
      out.push({text:rep,source:'"',kind:rep==='“'?'open-double':'close-double'});
    }
  }
  flush();return out;
}
function smartHTML(html){
  const o=options();if(!o.convertSmartOnRender||(!o.smartDash&&!o.smartQuote))return String(html||'');
  const t=document.createElement('template');t.innerHTML=String(html||'');const w=document.createTreeWalker(t.content,NodeFilter.SHOW_TEXT),nodes=[];
  while(w.nextNode()){
    const n=w.currentNode,p=n.parentElement;
    if(p&&p.closest('code,pre,script,style,textarea,.katex,.mjx,.mjx-container,.md-math-block,.md-code,.md-meta,a.md-autolink,[data-autolink]'))continue;
    if((o.smartDash&&/(---|--|\.\.\.)/.test(n.nodeValue||''))||(o.smartQuote&&/["']/.test(n.nodeValue||'')))nodes.push(n);
  }
  for(const n of nodes){
    let parts=smartDashText(n.nodeValue||'',o),all=[];
    for(const p of parts){
      if(p.source){all.push(p);continue;}
      all.push(...quoteParts(p.text,o));
    }
    if(parts.length===1&&all.length===1&&!all[0].source)continue;
    const f=document.createDocumentFragment();for(const p of all){if(!p.source){f.append(p.text);continue;}const s=document.createElement('span');s.className='cp164-pants';s.dataset.source=p.source;s.dataset.kind=p.kind||'';s.textContent=p.text;f.append(s);}n.replaceWith(f);
  }
  return t.innerHTML;
}
/* 畫一段會連問好幾次「這是什麼區塊」。答案只看這段文字、是不是一般模式，以及語法選項
   （選項沒變時是同一個物件），三者都相同就不用重算。 */
let lastType={raw:null,options:null,type:''};
export function blockType(src){
  const raw=String(src==null?'':src),o=ordinary()?options():null;
  if(lastType.raw===raw&&lastType.options===o)return lastType.type;
  const type=o&&o.noLegacyMath&&/^\s*\\\[\s*\n[\s\S]*\n\s*\\\]\s*$/.test(raw)?'p':blockTypeLayer2(raw);
  lastType={raw,options:o,type};return type;
}
export function renderBlockHTMLLayer5(src){
  const raw=String(src==null?'':src);
  if((raw.includes('$$')||raw.includes('\\['))&&ordinary()){
    const o=options();
    if(o.noLegacyMath&&/^\s*\\\[\s*\n[\s\S]*\n\s*\\\]\s*$/.test(raw))return `<p class="md-p">${Markdown.inlineMD(raw)}</p>`;
    const ls=raw.split('\n'),m=ls[0]?.match(/^\s*\$\$\s*\{([^{}\n]+)\}\s*$/);
    if(m&&ls.length>=2){
      const close=ls[ls.length-1].match(/^\s*\$\$\s*(?:\{([^{}\n]+)\})?\s*$/);if(close){const body=ls.slice(1,-1).join('\n');return `<div class="md-math-block cp164-tagged-math" data-equation-tag="${escapeHtml(m[1])}">${mathHTML(body.trim(),true)}</div>`;}
    }
  }
  return renderBlockHTMLLayer4(src);
}
export function inlineMDLayer5(src){
  if(!ordinary())return inlineMDLayer4(src);
  const html=inlineMDLayer4(unicodeSyntax(src));return smartHTML(html);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP164_UNICODE_MATH_SMART__=Object.freeze({
  checkpoint:'CP164',version:'1.0.13',build:'CP164-EKDETA-UNICODE-SMART-MATH-EDGES',
  policy:'ordinary-markdown-only-render-remap-smart-typography-math-options-paper-twthesis-isolated',
  unicodeSyntax,smartHTML,options:()=>({...options()}), // 外面的人可能會改它，內部共用的那一份不能給出去
  knownExactRawDifference:'Ekdeta normalizes tagged display-math spacing; this product intentionally preserves exact raw bytes.',
  get nativeMacAcceptance(){return false;}
});
}
