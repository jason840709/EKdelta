import { EKParagraphView } from './paragraph-view.js';
import { inlineSyntax as EKInlineSyntax } from './inline/scanner.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { isTwThesisTheme } from '../core/state.ts';
import { Markdown } from './engine.ts';
import { normalizeImgPath, sanitizeTag, sanitizeURL } from './html-sanitize.ts';
import {
  EMPH_RE_DOUBLE,
  EMPH_RE_SINGLE,
  EMPH_RE_TRIPLE,
  markdownCodeSpans,
  markdownDirectPlanTokens,
  markdownDirectTokens,
  markdownInlineSyntax,
  markdownParagraphContext,
  mdMetaEnabledHere,
  setMarkdownParagraphContext,
} from './inline-syntax.ts';
import {
  mathHTML,
  mathRangesOf,
  mathSeq,
  mathSourceParts,
  setMathSeq,
  setStyleSeq,
  styleRangesOf,
  styleSeq,
} from './math-render.ts';

/* CP100B_UNDO_TXN_END */

/* ---------- §2 Markdown 解析器(行內) ---------- */
/* 解析順序(Checkpoint 4 重寫):
   1) 明確跳脫的 \` 與 \$(避免被當成程式碼/公式定界)
   2) 行內程式碼(內容 verbatim,不再解析)
   3) 行內公式 $…$ 與 \(…\)(交給迷你 LaTeX 引擎)
   4) 其餘反斜線跳脫字元
   5) HTML 註解(隱藏)、白名單標籤(消毒)、字元實體
   6) escape 其餘文字 → 一般 Markdown 置換
   受保護片段以私用區字元 \uE000 idx \uE001 佔位,結尾一次還原。 */
/* CP17:單一引用編號 → 指向參考文獻的錨連結(TW_THESIS 綠色引用樣式) */
export function citeLink(n){
  return '<a class="twthesis-citelink" data-ref="' + n + '" href="#twthesis-ref-' + n + '">' + n + '</a>';
}
export function markdownSoloImage(raw){
  const s=String(raw),token=!s.includes('![')?undefined:markdownDirectTokens(s).find(t=>t.kind==='image');
  return token&&!s.slice(0,token.start).trim()&&!s.slice(token.end).trim()?token:null;
}
export function markdownParagraphInline(parts,options: any={}){
  const neutral=EKParagraphView;
  if(!neutral)return null;
  const plan=neutral.createPlan(parts,options),syntax=markdownInlineSyntax(plan.text);plan.export=!!options.export;
  plan.tokens=syntax.tokens||[];plan.fallback=!!syntax.fallback;
  if(plan.fallback)return {plan,html:null};
  plan.styles=styleRangesOf(plan.text);plan.maths=mathRangesOf(plan.text);
  plan.hardbreaks=markdownParagraphHardbreaks(plan.text,plan.tokens);
  const previous=markdownParagraphContext;setMarkdownParagraphContext(plan);
  try{setMathSeq(0);setStyleSeq(0);return {plan,html:Markdown.inlineMD(plan.text)};}
  finally{setMarkdownParagraphContext(previous);}
}
export function markdownParagraphHardbreaks(raw,tokens?){
  if(!/[ \u00A0]{2}\n/.test(raw))return [];
  const spans=(tokens||markdownInlineSyntax(raw).tokens||[]).filter(t=>['code','math','html-tag','html-literal','comment','link','image'].includes(t.kind));
  const out=[];for(const m of raw.matchAll(/[ \u00A0]{2,}\n/g))if(!spans.some(t=>t.start<m.index+m[0].length&&t.end>m.index))out.push({start:m.index,end:m.index+m[0].length});return out;
}
export function markdownParagraphCodeAttrs(index){
  const plan=markdownParagraphContext,r=plan&&plan.styles[index];
  if(!r||!r.codeInfo||!plan.text.slice(r.start,r.end).includes('\n'))return '';
  const spec=plan.sourcePieces(r.start,r.end).map(p=>[p.i,p.localStart,p.localEnd]);
  return ' style="white-space:pre-wrap" data-cp190-inline-code="'+escapeHtml(JSON.stringify(spec))+'"';
}
export function inlineMDBase(src){
  /* T8(CP101/102/114):flag on 且位於一般 Markdown 主題時,粗/斜/行內碼/刪除線/連結的語法字
     以 .md-meta 常駐 DOM、CSS 隱藏;md-il 容器 textContent === 該 token 原始碼全文。
     flag off 與論文類主題(Paper/TW_THESIS/TW_THESIS2)走原輸出。 */
  /* meta 與容器標籤必須以 keep() 佔位藏出掃描串,否則明文 **／* 會被後續
     斜體等規則二次匹配打穿結構(t62 抓到);inner 留在串中供巢狀規則續掃。 */
  const ilWrap = (meta, inner) =>
    mdMetaEnabledHere()
      ? keep(`<span class="md-il" data-il><span class="md-meta">${escapeHtml(meta)}</span>`)
        + inner
        + keep(`<span class="md-meta">${escapeHtml(meta)}</span></span>`)
      : inner;
  const stash = [],reservedIds=String(src).includes('\uE000')?new Set([...String(src).matchAll(/\uE000(\d+)\uE001/g)].map(m=>String(Number(m[1])))):null;
  const keep = html => {while(reservedIds?.has(String(stash.length)))stash.push(null);return '\uE000'+(stash.push(html)-1)+'\uE001';};
  const given = String(src);let s = given;
  const plan=markdownInlineSyntax(s);if(plan.fallback)return escapeHtml(s);
  const direct=markdownDirectPlanTokens(plan),reserved=[];
  if(direct.length){
    let cursor=0;
    const reserve=(a,b)=>{
      let projected='',from=a;
      while(cursor<direct.length){
        const token=direct[cursor];if(token.start>=b)break;cursor++;
        if(token.start<from||token.end>b)continue;
        projected+=s.slice(from,token.start);
        const marker=keep(''),open=stash.length-1;projected+=marker;
        if(token.kind==='link'){
          projected+=reserve(token.label.start,token.label.end);
          const markerEnd=keep(''),close=stash.length-1;projected+=markerEnd;reserved.push({token,open,close});
        }else reserved.push({token,open});
        while(cursor<direct.length&&direct[cursor].start<token.end)cursor++;
        from=token.end;
      }
      return projected+s.slice(from,b);
    };
    s=reserve(0,s.length);reserved.sort((a,b)=>a.token.start-b.token.start);
  }

  // Protect code before outside-code backslash escapes. Within code, a
  // backslash is literal and cannot escape a closing delimiter run.
  {
    const codes=markdownCodeSpans(s,{literalBody:mdMetaEnabledHere()});let projected='',from=0;
    for(const code of codes){
      const mark='`'.repeat(code.markerLength);
      projected+=s.slice(from,code.start)+ilWrap(mark,keep(`<code class="md-code" data-si="${styleSeq}"${markdownParagraphCodeAttrs((setStyleSeq(styleSeq + 1) - 1))}>`+escapeHtml(code.text)+'</code>'));
      from=code.end;
    }
    s=projected+s.slice(from);
  }
  /* 以下每一步都是「找到某個符號才有事做」。先看整段出現過哪些符號，沒有的步驟直接略過；
     前面的步驟只會把內容換成佔位符或跳脫字，不會生出新的符號，所以看一次就夠。 */
  const has = source => given.includes(source), slash = has('\\'), dollar = has('$'), angle = has('<');
  if (slash) s = s.replace(/\\`/g, () => keep('`'));
  if (slash) s = s.replace(/\\\$/g, () => keep('$'));

  /* CP20:行內若出現 $$…$$(使用者把區塊公式寫在句中)→ 視為「獨立一行的置中公式」
     (display,不再殘留多餘錢字號、也不再把前導文字兩端對齊拉開)。必須排在單一 $…$
     之前掃描,且與 mathRangesOf 同序。 */
  if (dollar) s = s.replace(/\$\$([\s\S]+?)\$\$/g, token => {
    const math = mathSourceParts(token, 'auto');
    return keep(mathHTML(math.tex, math.display, (setMathSeq(mathSeq + 1) - 1), true));
  });
  /* 1.2.6：收尾的 $ 後面緊接數字就不是數學（Pandoc 規則：「$5,$10」是兩個價錢，B-31）。
     國際論文解析器（17.js）用同一條規則；mathRangesOf、styleRangesOf 也同步。 */
  if (dollar) s = s.replace(/\$(?=\S)([^$\n]+?)(?<=\S)\$(?!\d)/g, token => {
    const math = mathSourceParts(token, 'auto');
    return keep(mathHTML(math.tex, math.display, (setMathSeq(mathSeq + 1) - 1)));
  });
  if (slash) s = s.replace(/\\\((.+?)\\\)/g, token => {
    const math = mathSourceParts(token, 'auto');
    return keep(mathHTML(math.tex, math.display, (setMathSeq(mathSeq + 1) - 1)));
  });

  /* 1.2.6：反斜線後接任何 ASCII 標點都是跳脫（CommonMark；50\% 顯示成 50%，B-32）。 */
  if (slash) s = s.replace(/\\([!"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~])/g, (_, ch) => keep(escapeHtml(ch)));

  if (angle) s = s.replace(/<!--[\s\S]*?-->/g, () => keep(''));   // 註解:預覽中隱藏(原始碼保留)
  if (angle) s = s.replace(/<\/?[a-zA-Z][a-zA-Z0-9]*(?:(?:"[^"]*"|'[^']*'|[^"'<>])*)>/g, tag => {
    const safe = sanitizeTag(tag);
    if (safe === null) return tag;                     // 不在白名單 → 保留原文,稍後跳脫成字面顯示
    if (/^<img\b/i.test(safe))                         // HTML 圖片也納入逐一編輯/縮放(CP8)
      return keep(safe.replace(/^<img\b/i, `<img data-si="${(setStyleSeq(styleSeq + 1) - 1)}"`));
    /* CP173/1.1.9.1:色彩 span 是可定位的行內 token。若不掛 data-si，
       點擊其中文字時 styleRangesOf 無法建立 raw↔DOM 邊界，startPlainEdit
       會把半截 <span> 標籤混入可見文字。 */
    if (/^<span\b/i.test(safe) && /\bstyle\s*=\s*["'][^"']*\bcolor\s*:/i.test(safe))
      return keep(safe.replace(/^<span\b/i, `<span data-si="${(setStyleSeq(styleSeq + 1) - 1)}"`));
    return keep(safe);
  });
  if (has('&')) s = s.replace(/&(#\d{1,7}|#x[\da-fA-F]{1,6}|[a-zA-Z][\da-zA-Z]{1,31});/g, m => keep(m));

  s = escapeHtml(s);
  /* CP48(T11):行內註腳 [^id] → 上標可點連結(跳至定義);與 TW_THESIS [[N]] 樣式不相干。 */
  if (has('[^')) s = s.replace(/\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]/g, (_, id) =>
    `<sup class="fn-ref" id="fn-ref-${id}"><a class="fn-a" href="#fn-def-${id}">[${id}]</a></sup>`);
  /* CP17/18:明確引用記號 [[N]] / [[N, M]] / [[N–M]] → 綠色可點超連結,連到 #twthesis-ref-N。
     只認「純數字/逗號/破折號/空白」內容,故一般 [文字] 與單層 [N] 皆不受影響
     (參考文獻清單的 [N] 標籤也不會被誤轉)。範圍 a–b 連結兩端點。
     僅 TW_THESIS 模式生效;其餘主題 [[1]] 保持字面,不洩漏論文引用樣式。 */
  if (has('[[') && isTwThesisTheme())
    s = s.replace(/\[\[\s*([0-9][0-9\s,，、．.·–—-]*?)\s*\]\]/g, (whole, inner) => {
      const parts = inner.split(/\s*[,，、]\s*/).filter(Boolean);
      const body = parts.map(tok => {
        const rng = tok.match(/^\s*(\d+)\s*[–—-]\s*(\d+)\s*$/);
        if (rng) return citeLink(rng[1]) + '–' + citeLink(rng[2]);
        const n = tok.trim();
        return /^\d+$/.test(n) ? citeLink(n) : escapeHtml(tok);
      }).join(', ');
      return keep('<span class="twthesis-cite">[' + body + ']</span>');
    });
  // Direct targets were recognized before escaping/HTML/math. Keep existing
  // data-si grouping, including styled/code labels and metadata-pilot raw text.
  if(reserved.length)for(const item of reserved.filter(x=>x.token.kind==='image')){
    const t=item.token,alt=escapeHtml(t.label.value);
    const title=t.title?' title="'+escapeHtml(t.title.value)+'"':'';
    stash[item.open]=`<img class="md-img" data-si="${(setStyleSeq(styleSeq + 1) - 1)}" draggable="false" src="${escapeHtml(sanitizeURL(normalizeImgPath(t.destination.value),true))}" alt="${alt}"${title}>`;
  }
  if(reserved.length)for(const item of reserved.filter(x=>x.token.kind==='link')){
    const t=item.token,a=`<a class="md-a" data-si="${(setStyleSeq(styleSeq + 1) - 1)}" href="${escapeHtml(sanitizeURL(t.destination.value,false))}"${t.title?' title="'+escapeHtml(t.title.value)+'"':''}>`;
    if(!mdMetaEnabledHere()){stash[item.open]=a;stash[item.close]='</a>';}
    else{
      const original=String(src),head=original.slice(t.start,t.label.start),tail=original.slice(t.label.end,t.end);
      stash[item.open]='<span class="md-il" data-il><span class="md-meta">'+escapeHtml(head)+'</span>'+a;
      stash[item.close]='</a><span class="md-meta">](</span><span class="md-content">'+escapeHtml(original.slice(t.label.end+2,t.end-1))+'</span><span class="md-meta">)</span></span>';
    }
  }
  /* 1.2.6：單字中間的底線不是強調（snake_case、file_name、x_1；CommonMark，B-13）。
     底線版本要求開頭前、結尾後不是字母數字；星號版本不變。三條規則與 styleRangesOf、
     03.js inlineFormatRanges 同一組（EMPH_RE_*），國際論文解析器（17.js）也是同一規則。 */
  const star = has('*'), low = has('_');
  if (has('***') || has('___')) s = s.replace(EMPH_RE_TRIPLE, (m, c1, c2) => ilWrap(m.slice(0, 3), `<strong data-si="${(setStyleSeq(styleSeq + 1) - 1)}"><em>${c1 !== undefined ? c1 : c2}</em></strong>`));
  if (star || low) s = s.replace(EMPH_RE_DOUBLE, (m, c1, c2) => ilWrap(m.slice(0, 2), `<strong data-si="${(setStyleSeq(styleSeq + 1) - 1)}">${c1 !== undefined ? c1 : c2}</strong>`));
  if (star || low) s = s.replace(EMPH_RE_SINGLE, (m, c1, c2) => ilWrap(m.slice(0, 1), `<em data-si="${(setStyleSeq(styleSeq + 1) - 1)}">${c1 !== undefined ? c1 : c2}</em>`));
  if (has('~~')) s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, (_, c) => ilWrap('~~', `<del data-si="${(setStyleSeq(styleSeq + 1) - 1)}">${c}</del>`));   /* T8 v2(CP114):刪除線納入 md-il,與粗/斜/碼同構 */
  if (has('=')) s = s.replace(/==(?=\S)([\s\S]*?\S)==/g, (_, c) => `<mark class="md-mark" data-si="${(setStyleSeq(styleSeq + 1) - 1)}">${c}</mark>`);

  /* 迴圈還原:stash 值本身可能內含更早期的佔位符(如行內碼裡的 \`),
     單趟 replace 不會重掃替換文字,故重複至完全展開(上限防護) */
  let out = s, guard = 0;
  while (out.includes('\uE000') && /\uE000\d+\uE001/.test(out) && guard++ < 8)
    {const next=out.replace(/\uE000(\d+)\uE001/g, (m, i) => stash[+i] ?? m);if(next===out)break;out=next;}
  return out;
}

/* PDF 疊繪用:元素(y,h)與第 n 頁(頁高 H)的交集裁切。
   回傳 { sy:來源起點(顯示px), dy:頁內落點, dh:高度 } 或 null(無交集)。 */
export function pageSlice(y, h, n, H){
  const top = y - n * H;
  const bot = top + h;
  if (bot <= 0 || top >= H) return null;
  const sy = Math.max(0, -top);
  const dy = Math.max(0, top);
  const dh = Math.min(h - sy, H - dy);
  return dh > 0.5 ? { sy, dy, dh } : null;
}

/* 圖片縮放寫回:對「單一圖片 token 的原始碼片段」更新 zoom 百分比。
   HTML <img>:upsert style 的 zoom 屬性(100% 時移除);
   Markdown ![alt](src "title"):轉為帶 zoom 的 HTML 寫法(與 Markdown 相同),100% 維持原樣。 */
export function upsertImgZoom(seg, pct){
  seg = String(seg);
  if (/^\s*</.test(seg)){
    if (pct === 100){
      let t = seg.replace(/\s*\bstyle\s*=\s*"([^"]*)"/i, (m, v) => {
        const nv = v.replace(/zoom\s*:\s*[^;"]+;?\s*/ig, '').trim().replace(/;\s*$/, '');
        return nv ? ` style="${nv}"` : '';
      });
      return t;
    }
    if (/zoom\s*:/i.test(seg))
      return seg.replace(/zoom\s*:\s*[^;"]+/i, 'zoom:' + pct + '%');
    if (/\bstyle\s*=\s*"/i.test(seg))
      return seg.replace(/(\bstyle\s*=\s*")/i, `$1zoom:${pct}%; `);
    return seg.replace(/^<img\b/i, `<img style="zoom:${pct}%;"`);
  }
  const image=markdownSoloImage(seg);
  if(!image||pct===100)return seg;
  const alt=escapeHtml(image.label.value),ti=image.title;
  return `<img src="${escapeHtml(image.destination.value)}" alt="${alt}"`+
    (ti?' title="'+escapeHtml(ti.value)+'"':'')+` style="zoom:${pct}%;" />`;

}
/* CP45(T13):圖片語法切換 ![alt](src "title") ⇄ <img src alt title>(沿用一般編輯器操作
   右鍵 switch-img-syntax)。規則:HTML→MD 僅在無縮放(或 zoom:100)時允許 —
   Markdown 語法載不動 zoom,強轉會靜默遺失,寧可回 {err} 請使用者先還原 100%。
   回傳 { seg } 或 { err };無法辨識回 { err }。 */
export function toggleImgSyntax(seg){
  seg = String(seg).trim();
  if (/^</.test(seg)){                                       // HTML → MD
    const zm = seg.match(/zoom\s*:\s*(\d+)/i);
    if (zm && +zm[1] !== 100) return { err: 'zoom' };
    const at = n => { const m = seg.match(new RegExp('\\b' + n + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i'));
                      return m ? (m[2] !== undefined ? m[2] : m[3]) : undefined; };
    const src = at('src');
    if (!/^<img\b/i.test(seg) || !src) return { err: 'parse' };
    const decode=v=>EKInlineSyntax.decodeEntities(String(v??''));
    const url=decode(src),alt=decode(at('alt')),title=at('title')===undefined?null:decode(at('title'));
    if(!url.ok||!alt.ok||(title&&!title.ok))return {err:'parse'};
    const result=EKInlineSyntax.encodeImage({destination:url.value,label:alt.value,...(title?{title:(title as { value: string }).value}:{})});
    return result.ok?{seg:result.text}:{err:'parse'};

  }
  const image=markdownSoloImage(seg);
  if(!image)return {err:'parse'};
  return {seg:`<img src="${escapeHtml(image.destination.value)}" alt="${escapeHtml(image.label.value)}"`+
    (image.title?' title="'+escapeHtml(image.title.value)+'"':'')+' />'};

}
