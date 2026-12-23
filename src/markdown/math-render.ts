import { escapeHtml } from '../core/settings-rules.ts';
import { sanitizeTag } from './html-sanitize.ts';
import {
  EMPH_RE_DOUBLE,
  EMPH_RE_SINGLE,
  EMPH_RE_TRIPLE,
  markdownCodeSpans,
  markdownDirectMask,
  markdownDirectPlanTokens,
  markdownInlineSyntax,
  mdMetaEnabledHere,
} from './inline-syntax.ts';

/* §2b Math rendering: the embedded KaTeX engine is the sole renderer. */
/* 對外包裝:成功回 .mjx span;失敗回 .math-error(顯示原始碼與訊息) */
export const CP176_MATH_CACHE = new Map();
export const CP176_MATH_CACHE_LIMIT = 2048; // 公式多於上限的稿子，每次重畫都會整份重排公式
/* 剛畫好的公式內文，canonical-html.ts 用來整段跳過。 */
export const recentFormulas: string[] = [];
export let mathSeq = 0;   // 區塊內行內公式序號(renderBlockHTML 開頭重設,與 data-mi 對應)
export let styleSeq = 0;  // 區塊內「行內樣式」序號(粗體/斜體/刪除/行內碼/連結/圖片,與 data-si 對應)
/* CP20:改用內嵌 KaTeX 渲染(取代自製 texToHTML);保留 .mjx/data-mi 外框供逐一編輯。
   throwOnError:false → 語法錯誤由 KaTeX 以紅字就地標示,不整段失敗。 */
export function mathHTML(tex, display, seq?, blockInline?){
  const tag = seq === undefined ? '' : ` data-mi="${seq}" contenteditable="false"`;
  const cls = 'mjx' + (display ? ' mjx-d' : '') + (blockInline ? ' mjx-bd' : '');
  try {
    const cacheKey = (display ? 'D|' : 'I|') + String(tex);
    let inner = CP176_MATH_CACHE.get(cacheKey);
    if (inner === undefined) {
      inner = katex.renderToString(String(tex), {
      displayMode: !!display, throwOnError: false, strict: false, output: 'html'
      });
      if (CP176_MATH_CACHE.size >= CP176_MATH_CACHE_LIMIT) CP176_MATH_CACHE.delete(CP176_MATH_CACHE.keys().next().value);
      CP176_MATH_CACHE.set(cacheKey, inner);
    }
    if (recentFormulas.length > 63) recentFormulas.length = 0;
    recentFormulas.push(inner);
    return `<span class="${cls}"${tag}>${inner}</span>`;
  } catch (err){
    const raw = (display || blockInline) ? '$$' + tex + '$$' : '$' + tex + '$';
    return `<span class="math-error"${tag} title="LaTeX 錯誤:${escapeHtml((err && err.message) || '')}">${escapeHtml(raw)}</span>`;
  }
}
/* 1.1.7.9 / CP171:公式 delimiter→payload 的單一事實來源。
   既有 mathRangesOf／inline regex／blockType 只負責辨識 token 或 block 邊界；
   一旦辨識為公式，inline/block renderer 與所有浮動預覽都只能取得這個
   結構化結果，不得再自行 trim／strip／rewrap。CP5 的第二套 parser 到此退場。 */
/* 公式收尾可接多個屬性（例如 {#eq:name} {-}）；與 REVTeX parser 的邊界一致。 */
export function isMathClose(line){ return /\$\$[ \t]*(?:\{[^{}\n]*\}[ \t]*)*$/.test(String(line)); }
/* A later self-contained $$x$$ line is another equation, not this block's
   closing line. The first $$ on a closing line must be followed only by attrs. */
export function isMathBlockCloseLine(line){
  return /^(?:(?!\$\$)[^\r\n])*\$\$[ \t]*(?:\{[^{}\r\n]*\}[ \t]*)*$/.test(String(line));
}
export function mathSourceParts(source, context){
  const raw = String(source == null ? '' : source);
  const text = raw.trim();
  const block = context === 'block';
  const forcedDisplay = block || context === 'display';
  const pairs = block
    ? [['$$', '$$', true], ['\\[', '\\]', true]]
    : [['$$', '$$', true], ['\\[', '\\]', true], ['\\(', '\\)', false], ['$', '$', false]];
  let open = '', close = '', display = forcedDisplay;
  for (const p of pairs){
    if (text.startsWith((p[0] as any))){ open = (p[0] as any); close = (p[1] as any); display = (p[2] as any); break; }
  }
  let tex = text, closed = false;
  let attr = '';
  if (open){
    tex = text.slice(open.length);
    /* 1.2.6：$$ … $$ {#eq:名稱}／{-}：屬性只給國際論文編號用，畫面上不排進公式。 */
    if (open === '$$'){ const m = tex.match(/\$\$[ \t]*((?:\{[^{}\n]*\}[ \t]*)+)$/); if (m){ attr = m[1].trim(); tex = tex.slice(0, m.index + 2); } }
    if (tex.endsWith(close)){ tex = tex.slice(0, -close.length); closed = true; }
  }
  return { raw, tex:tex.trim(), display:!!display, open, close, delimited:!!open, closed, attr };
}
/* 找出原始字串中「行內公式」的位置區間;順序與渲染 data-mi 完全一致:
   先等長遮罩跳脫符(\$ \`)與行內碼(保住索引),再依管線相同的兩趟正則掃描。 */
export function mathRangesOf(raw){
  const MASK = '\u0001';
  if(!String(raw).includes('$')&&!String(raw).includes('\\('))return [];
  const plan=markdownInlineSyntax(raw);if(plan.fallback)return [];
  let m = markdownDirectMask(String(raw),markdownDirectPlanTokens(plan));
  const codes=markdownCodeSpans(m),chars=m.split('');
  for(const code of codes)for(let i=code.start;i<code.end;i++)chars[i]=MASK;
  m=chars.join('').replace(/\\[`$]/g, MASK + MASK);
  const out = [];
  const scan = re => {
    m = m.replace(re, (s, _tex, idx) => {
      out.push({ start: idx, end: idx + s.length });
      return MASK.repeat(s.length);
    });
  };
  scan(/\$\$([\s\S]+?)\$\$/g);          // CP20:與 inlineMD 同序(行內 $$…$$ 先掃)
  scan(/\$(?=\S)([^$\n]+?)(?<=\S)\$(?!\d)/g);
  scan(/\\\((.+?)\\\)/g);
  return out;
}
/* 找出原始字串中「行內樣式」的位置區間;順序與渲染 data-si 完全一致:
   依 inlineMD 管線同序 — 跳脫遮罩 → 行內碼(記錄,整段遮罩)→ 數學(只遮罩)
   → HTML 註解/標籤/實體(遮罩)→ 圖片(記錄,整段遮罩)→ 連結(記錄,只遮結構)
   → 強調系列(記錄,只遮定界符 → 內文可續掃,巢狀順序與管線相同)。
   回傳 {start,end,open}；codeInfo 提供正規化後可見文字與精確 raw 游標對映。 */
export function styleRangesOf(raw){
  const M = '\u0001';
  const canonical=String(raw);if(!/[`*_~=<[]/.test(canonical))return []; // 每一種樣式都至少含有其中一個字元
  const plan=markdownInlineSyntax(canonical);if(plan.fallback)return [];
  const direct=markdownDirectPlanTokens(plan);
  let m = markdownDirectMask(canonical,direct);
  const out = [];
  const maskAll = re => { m = m.replace(re, s => M.repeat(s.length)); };
  const codeChars=m.split('');
  for(const code of markdownCodeSpans(m,{literalBody:mdMetaEnabledHere()})){
    out.push({start:code.start,end:code.end,open:code.contentStart-code.start,code:true,codeInfo:code});
    for(let i=code.start;i<code.end;i++)codeChars[i]=M;
  }
  m=codeChars.join('');
  maskAll(/\\[!"#$%&'*+,\-./:;<=>?@\[\\\]^_`{|}~]/g); // outside-code escapes only
  maskAll(/\$(?=\S)([^$\n]+?)(?<=\S)\$(?!\d)/g);                // 行內數學(另有 data-mi 系統)
  maskAll(/\\\((.+?)\\\)/g);
  maskAll(/<!--[\s\S]*?-->/g);
  /* CP173/1.1.9.1: scan all inline HTML in source order. data-si is assigned
     by inlineMD during the same pass; recording image/color ranges together
     prevents image tokens from shifting color span indices. */
  {
    const stacks = [], tagRe = /<\/?([A-Za-z][A-Za-z0-9]*)(?:(?:"[^"]*"|'[^']*'|[^"'<>])*)>/g;
    m = m.replace(tagRe, (tag, name, idx) => {
      const nm = String(name).toLowerCase(), a = idx, b = a + tag.length;
      if (nm === 'img' && typeof sanitizeTag === 'function' && sanitizeTag(tag) !== null){
        out.push({ start:a, end:b, open:0 });
      } else if (nm === 'span') {
        if (/^<\//.test(tag)) {
          /* Non-color spans use null sentinels, so nested presentation spans
             cannot accidentally close their color parent. */
          const op = stacks.pop();
          if (op) op.end = b;
        } else if (!/\/\s*>$/.test(tag)) {
          const isColor = /\bstyle\s*=\s*["'][^"']*\bcolor\s*:/i.test(typeof sanitizeTag==='function'?(sanitizeTag(tag)||''):tag);
          if (isColor){
            const entry = { start:a, end:b, open:tag.length, html:true, color:true };
            out.push(entry); stacks.push(entry);
          } else stacks.push(null);
        }
      }
      return M.repeat(tag.length);
    });
  }
  maskAll(/&(#\d{1,7}|#x[\da-fA-F]{1,6}|[a-zA-Z][\da-zA-Z]{1,31});/g);
  for(const t of direct.filter(t=>t.kind==='image'))out.push({start:t.start,end:t.end,open:t.label.start-t.start,image:true,imageInfo:t});
  for(const t of direct.filter(t=>t.kind==='link'))out.push({start:t.start,end:t.end,open:t.label.start-t.start,link:true,linkInfo:t});
  const emph = [
    [new RegExp(EMPH_RE_TRIPLE.source, 'gu'), () => 3],
    [new RegExp(EMPH_RE_DOUBLE.source, 'gu'), () => 2],
    [new RegExp(EMPH_RE_SINGLE.source, 'gu'), () => 1],
    [/~~(?=\S)([\s\S]*?\S)~~/g,              () => 2],
    [/==(?=\S)([\s\S]*?\S)==/g,              () => 2],
  ];
  for (const [re, dlen] of emph){
    const cs = m.split('');
    let x;
    while ((x = (re as any).exec(m))){
      const L = (dlen as any)(x);
      out.push({ start: x.index, end: x.index + x[0].length, open: L });
      for (let k = 0; k < L; k++){
        cs[x.index + k] = M;
        cs[x.index + x[0].length - 1 - k] = M;
      }
    }
    m = cs.join('');
  }
  return out;
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setMathSeq(value) { mathSeq = value; return value; }
export function setStyleSeq(value) { styleSeq = value; return value; }
