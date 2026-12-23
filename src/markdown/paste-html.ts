/* 把網頁或 Word 貼上的 HTML 轉成 Markdown。 */
import { inlineSyntax as EKInlineSyntax } from './inline/scanner.ts';
import { inlineLinkLabelSource } from './format/delimiters.ts';
import { markdownInlineSyntax } from './inline-syntax.ts';

/* ---------- CP74:智慧貼上(HTML→Markdown) ----------
   Markdown 的 ⌘V 語意:剪貼簿含 text/html 時把結構(粗/斜/碼/連結/標題/清單/引言/程式碼塊/圖)
   還原成 Markdown;⇧⌘V 走純文字。零依賴字串掃描(不用 DOMParser)— 供 t35 離線抽測。
   v1 文件化限制:不轉 HTML 表格(含 <table> 一律讓位給既有純文字/TSV 路徑,CP50 試算表貼上已優);
   文字不做 Markdown 特殊字元跳脫。 */
export function htmlUnescape(s){
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/gi, '&');
}
/* ============ CP82:行內 HTML → Markdown 記號(單一真相源) ============ */
/* 自 htmlToMd 行內段原樣搬出共用:code 先鎖、再粗/斜/刪、連結、圖(迭代替換涵蓋跨標籤巢狀)。
   輸入=HTML 片段;輸出=行內標籤已轉 MD 記號、其餘標籤原樣留給呼叫端處置(htmlToMd 走
   區塊掃描、htmlTableToModel 儲存格路徑走剝除)。CP78「成對功能共用單一真相源」慣例;
   t35 行為釘 htmlToMd 零變化、t43 釘本函式單元與兩呼叫端 wiring。 */
/* Code payloads stay outside HTML whitespace/tag cleanup until serialization. */
export function pasteMarkdownCodeSpan(value){
  const text=String(value==null?'':value).replace(/\r\n?|\n/g,' ');
  if(!text)return '';
  const tick=String.fromCharCode(96),runs: string[]=text.match(new RegExp(tick+'+','g'))||[];
  const mark=tick.repeat(runs.reduce((n,s)=>Math.max(n,s.length),0)+1);
  const pad=text.startsWith(tick)||text.endsWith(tick)||(text.startsWith(' ')&&text.endsWith(' ')&&!/^ +$/.test(text));
  return mark+(pad?' ':'')+text+(pad?' ':'')+mark;
}
export function pasteMarkdownCodeFence(value,language=''){
  const text=String(value==null?'':value).replace(/\r\n?/g,'\n');
  const tick=String.fromCharCode(96),runs: string[]=text.match(new RegExp(tick+'+','g'))||[];
  const mark=tick.repeat(Math.max(3,runs.reduce((n,s)=>Math.max(n,s.length),0)+1));
  const lang=String(language||'').match(/^[A-Za-z0-9_+.-]+$/)?language:'';
  return mark+lang+'\n'+text+(text.endsWith('\n')?'':'\n')+mark;
}
export function restorePasteCodeTokens(text,stash){
  return String(text).replace(/\x00C(\d+)\x00/g,(m,i)=>stash[+i]??m);
}
export function pasteMarkdownDirectToken(kind,label,destination,title,stash){
  const api=EKInlineSyntax;
  if(!api||typeof api.encodeField!=='function')return null;
  let encoded;
  if(kind==='image')encoded=api.encodeImage({label,destination,title});
  else{
    const target=api.encodeField('destination',destination),caption=title==null?null:api.encodeField('title',title);
    if(!target.ok||(caption&&!caption.ok))return label;
    const sourceLabel=typeof inlineLinkLabelSource==='function'?inlineLinkLabelSource(label):null;
    if(sourceLabel==null)encoded=api.encodeLink({label,destination,title});
    else encoded={ok:true,text:'['+sourceLabel+']('+target.text+(caption?' '+(caption as { text: string }).text:'')+')'};
  }
  if(!encoded.ok)return label;
  const checked=typeof markdownInlineSyntax==='function'?markdownInlineSyntax(encoded.text):api.scan(encoded.text,{spaceDestination:true});
  if(!checked.tokens.some(t=>t.kind===kind&&t.start===0&&t.end===encoded.text.length))return label;
  // Keep generated Markdown angle destinations and literal label/code payloads
  // outside the remaining HTML tag/entity/whitespace cleanup.
  const i=stash.push(encoded.text)-1;return '\x00C'+i+'\x00';
}
export function pasteHTMLAttributes(source){
  const attrs=Object.create(null),re=/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while((m=re.exec(source))){
    const name=m[1].toLowerCase();
    if(!Object.prototype.hasOwnProperty.call(attrs,name))attrs[name]=htmlUnescape(m[2]??m[3]??m[4]??'');
  }
  return attrs;
}
export function htmlInlineToMd(s,codeStash){
  s = String(s == null ? '' : s);
  const rinl = (tag, mark) => {
    const rx = new RegExp('<' + tag + '(?:\\s[^>]*)?>([^]*?)</' + tag + '>', 'gi');
    let prev; do { prev = s; s = s.replace(rx, (m, t) => mark + t.replace(/^\s+|\s+$/g, '') + mark); } while (s !== prev);
  };
  const ownStash=!codeStash;codeStash=codeStash||[];
  s=s.replace(/<code(?:\s[^>]*)?>([^]*?)<\/code>/gi,(m,body)=>{
    const text=htmlUnescape(body.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,''));
    const i=codeStash.push(pasteMarkdownCodeSpan(text))-1;return '\x00C'+i+'\x00';
  });

  rinl('strong', '**'); rinl('b', '**');
  rinl('em', '*'); rinl('i', '*');
  rinl('del', '~~'); rinl('s', '~~'); rinl('strike', '~~');
  s = s.replace(/<a\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>([^]*?)<\/a\s*>/gi,
    (m, opening, t) => {
      const attrs=pasteHTMLAttributes(opening);
      if(!Object.prototype.hasOwnProperty.call(attrs,'href'))return t;
      const body=t.replace(/<[^>]+>/g, '').replace(/^\s+|\s+$/g, '');
      const label=restorePasteCodeTokens(htmlUnescape(body.replace(/[\r\n\t]+/g,' ').replace(/ {2,}/g,' ')),codeStash);
      const title=Object.prototype.hasOwnProperty.call(attrs,'title')?attrs.title:null;
      const direct=pasteMarkdownDirectToken('link',label,attrs.href,title,codeStash);
      return direct==null?'['+body+']('+attrs.href+')':direct;
    });
  s = s.replace(/<img\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi, (m,opening) => {
    const attrs=pasteHTMLAttributes(opening);
    if(!Object.prototype.hasOwnProperty.call(attrs,'src'))return '';
    const alt=attrs.alt||'',src=attrs.src,title=Object.prototype.hasOwnProperty.call(attrs,'title')?attrs.title:null;
    const direct=pasteMarkdownDirectToken('image',alt,src,title,codeStash);
    return direct==null?'!['+alt+']('+src+')':direct;
  });
  return ownStash?restorePasteCodeTokens(s,codeStash):s;
}
export function htmlToMd(html){
  let s = String(html || '');
  if (s.length > 2000000) return '';                       /* 巨量剪貼簿(Word 可達 MB 級)直接讓位純文字 */
  const fs = s.indexOf('<!--StartFragment-->'), fe = s.indexOf('<!--EndFragment-->');
  if (fs >= 0 && fe > fs) s = s.slice(fs + 20, fe);        /* Chrome/Edge 片段標記優先 */
  else { const bm = s.match(/<body[^>]*>([^]*?)<\/body>/i); if (bm) s = bm[1]; }
  s = s.replace(/<!--[^]*?-->/g, '');
  s = s.replace(/<(script|style|title)[^>]*>[^]*?<\/\1>/gi, '');
  /* pre 先擷取保護(內容不得再被行內規則/空白摺疊改寫) */
  const pres = [];
  s = s.replace(/<pre([^>]*)>([^]*?)<\/pre>/gi, (m,attrs,body) => {
    const cm=body.match(/<code\b([^>]*)>/i),allAttrs=attrs+' '+(cm?cm[1]:'');
    const lm=allAttrs.match(/\bclass\s*=\s*["'][^"']*\b(?:language|lang)-([A-Za-z0-9_+.-]+)/i)
      ||allAttrs.match(/\b(?:lang|data-language)\s*=\s*["']?([A-Za-z0-9_+.-]+)/i);
    const code=htmlUnescape(body.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,''));
    pres.push(pasteMarkdownCodeFence(code,lm?lm[1]:''));
    return '\x00P' + (pres.length - 1) + '\x00';
  });
  const codeSpans=[];s=htmlInlineToMd(s,codeSpans);         /* code payloads are stashed before HTML whitespace cleanup */
  s = s.replace(/[\r\n\t]+/g, ' ');                        /* HTML 原始換行無語意 */
  /* 區塊層:標籤流線性掃描 */
  let md = '';
  const lstack = [];
  const brk = () => { md = md.replace(/[ \t]+$/, ''); if (md && !/\n\n$/.test(md)) md += /\n$/.test(md) ? '\n' : '\n\n'; };
  const nl  = () => { md = md.replace(/[ \t]+$/, ''); if (md && !/\n$/.test(md)) md += '\n'; };
  for (const tk of s.split(/(<[^>]+>)/)){
    if (!tk) continue;
    if (tk[0] === '<'){
      const m = tk.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/);
      if (!m) continue;
      const close = m[1] === '/', tag = m[2].toLowerCase();
      if (tag === 'br'){ if (!close) nl(); continue; }
      if (tag === 'hr'){ if (!close){ brk(); md += '---'; brk(); } continue; }
      if (/^h[1-6]$/.test(tag)){ if (close) brk(); else { brk(); md += '#'.repeat(+tag[1]) + ' '; } continue; }
      if (tag === 'p'){ brk(); continue; }
      if (tag === 'div' || tag === 'section' || tag === 'article'){ nl(); continue; }
      if (tag === 'ul' || tag === 'ol'){
        if (close){ lstack.pop(); if (!lstack.length) brk(); }
        else { if (!lstack.length) brk(); lstack.push({ ord: tag === 'ol', n: 0 }); }
        continue;
      }
      if (tag === 'li'){
        if (!close && lstack.length){ nl(); const top = lstack[lstack.length - 1];
          md += '  '.repeat(lstack.length - 1) + (top.ord ? (++top.n) + '. ' : '- '); }
        continue;
      }
      if (tag === 'blockquote'){ brk(); md += close ? '\x01Q-' : '\x01Q+'; brk(); continue; }
      continue;                                            /* 其餘標籤(span/font/…)丟棄,內容自然流過 */
    }
    let t = htmlUnescape(tk).replace(/ {2,}/g, ' ');
    if ((md === '' || /\n$/.test(md)) && !t.trim()) continue;
    if (/\n$/.test(md)) t = t.replace(/^ +/, '');
    md += t;
  }
  /* blockquote 標記後處理:逐行加 > 前綴(支援巢狀深度) */
  let qd = 0;
  md = md.split('\n').map(line => {
    const l = line.trim();
    if (l === '\x01Q+'){ qd++; return null; }
    if (l === '\x01Q-'){ qd = Math.max(0, qd - 1); return null; }
    return (qd && line.trim()) ? ('> '.repeat(qd) + line).replace(/\s+$/, '') : line;   /* 空行不前綴(標記兩側 brk 產物交尾端整併) */
  }).filter(l => l !== null).join('\n');
  md=md.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/^\n+|\n+$/g,'').replace(/[ \t]+$/,'');
  md=md.replace(/\x00P(\d+)\x00/g,(m,i)=>'\n\n'+pres[+i]+'\n\n').replace(/^\n+|\n+$/g,'');
  return restorePasteCodeTokens(md,codeSpans);

}
