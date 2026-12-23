import { TT, toast } from '../core/i18n.ts';
import { activeIndex, blocks, editor, settings, srcview } from '../core/state.ts';
import { getRawText, serialize } from '../document/current-text.ts';
import { cp162SelectionRawRange } from '../editor/containers/projection.ts';
import { multiBlockSelection } from '../editor/cross-block.ts';
import { blockElOf, blockIndexOf, offsetInBlock, visibleToRaw } from '../editor/rendered-mapping.ts';
import { sanitizeURL } from '../markdown/html-sanitize.ts';
import { markdownDirectTokens } from '../markdown/inline-syntax.ts';

/* ============================================================
   CP55(T16)— 複製為 LaTeX / HTML(Word 可貼)
   使用既有 右鍵 copy-as 家族(main.formatted.js:copyAsTex /
   copyAsSemanticHTML / setClipboard 多 flavor)概念:
   - 數學式「直接取 $ 內源碼」(copyAsTex 剝定界思路,零轉譯零損);
   - Word 走 text/html flavor + text/plain(Markdown 源碼)雙軌;
   - 複製瞬間攔截 copy 事件自寫 clipboardData + preventDefault
     (setClipboard 同技),於 document 捕獲層攔截並 stopPropagation,
     故 CP47 的 editor copy 保真管線不會覆寫我們的 flavor;全程零
     焦點移動 → 不觸發 editor blur→deactivate(選取/編輯態保全)。
   轉換核心為純函式家族(ca* 前綴),行內掃描順序與 inlineMD 嚴格
   同序(跳脫→行內碼→$$→$→\(\)→反斜跳脫→註解→HTML 標籤→實體→
   註腳→圖→連結→粗斜→粗→斜→刪→標),方言零分歧;t16_test.js
   離線迴歸。
   已知取捨(v1):行內圖 → \includegraphics(alt 捨棄,figure 環境
   屬 v2);\sout / \hl 需 ulem / soul 套件;同 id 註腳多次引用會展開
   多個 \footnote;Word flavor 數學保留 $…$ 源碼字面(無 MathML
   引擎,寧可無損);程式圍欄 → verbatim(零套件依賴)。
   ============================================================ */
export function caTexEsc(s){
  return String(s).replace(/[\\{}$&#%_^~]/g, ch => (
    ch === '\\' ? '\\textbackslash{}' :
    ch === '^'  ? '\\textasciicircum{}' :
    ch === '~'  ? '\\textasciitilde{}' : '\\' + ch));
}
export function caTexUrl(s){
  return String(s).replace(/[%#]/g, ch => '\\' + ch);
}

export function caHtmlImgSpec(tag){
  const q = String(tag == null ? '' : tag).trim();
  if (!/^<img\b[\s\S]*\/?>$/i.test(q)) return null;
  const attrs = Object.create(null), body = q.replace(/^<img\b/i, '').replace(/\/?>\s*$/, '');
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(body))) attrs[String(m[1] || '').toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '')
    .replace(/&quot;/gi,'"').replace(/&apos;|&#39;/gi,"'").replace(/&amp;/gi,'&');
  if (!attrs.src) return null;
  const style = String(attrs.style || '');
  let z = style.match(/(?:^|;)\s*zoom\s*:\s*([0-9]*\.?[0-9]+)\s*(%)?/i);
  let scale = 1, explicit = false;
  if (z) { scale = z[2] ? parseFloat(z[1]) / 100 : parseFloat(z[1]); explicit = Number.isFinite(scale) && scale > 0; }
  if (!explicit) {
    z = style.match(/(?:^|;)\s*width\s*:\s*([0-9]*\.?[0-9]+)\s*%/i)
      || String(attrs.width || '').match(/^\s*([0-9]*\.?[0-9]+)\s*%\s*$/);
    if (z) { scale = parseFloat(z[1]) / 100; explicit = Number.isFinite(scale) && scale > 0; }
  }
  if (explicit) scale = Math.max(.05, Math.min(4, scale));
  return { alt:attrs.alt || '', url:attrs.src, title:attrs.title || '', wide:/\*\s*$/.test(attrs.title || ''), scale, scaleExplicit:explicit };
}
export function caImgWidth(scale, base, explicit){
  if (!explicit || !Number.isFinite(scale) || Math.abs(scale - 1) < 1e-9) return base;
  return String(Math.round(Math.max(.05, Math.min(4, scale))*1000)/1000) + base;
}

export function caEscHtml(s){
  return String(s).replace(/[&<>"']/g, ch => (
    { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
}
export function caSplitCells(line){
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !/(^|[^\\])(\\\\)*\\\|$/.test(s)) s = s.slice(0, -1);
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++){
    const c = s[i];
    if (c === '\\' && i + 1 < s.length){ cur += c + s[i + 1]; i++; }
    else if (c === '|'){ cells.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  cells.push(cur.trim());
  return cells;
}
export function caCellAlign(cell){
  const c = String(cell).trim();
  if (/^:-+:$/.test(c)) return 'c';
  if (/^-+:$/.test(c))  return 'r';
  return 'l';
}
export function caCollectFootnotes(md){
  const defs = {}, used = new Set();
  if (!/^\[\^/m.test(String(md))) return { defs, used };   // 沒有註腳定義，不必拆行，也不必找誰引用
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const rest = [];
  const RD = /^\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]:\s?(.*)$/;
  lines.forEach(l => {
    const m = l.match(RD);
    if (m) defs[m[1]] = m[2];
    else rest.push(l);
  });
  /* 引用偵測前先剝除圍欄與行內碼:碼內字面 [^id] 不算引用(不消耗定義) */
  const body = rest.join('\n')
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/`[^`\n]*`/g, '');
  Object.keys(defs).forEach(id => {
    if (body.indexOf('[^' + id + ']') >= 0) used.add(id);
    defs[id] = caInlineToTex(defs[id], { defs: {}, used: new Set() });
  });
  return { defs, used };
}
export function caDirectTokenReplace(raw,render){
  if(typeof markdownDirectTokens!=='function'||!raw.includes('['))return raw;   // 連結與圖片一定有「[」
  const tokens=markdownDirectTokens(raw).slice().sort((a,b)=>a.start-b.start||b.end-a.end);
  let text='',end=0;
  for(const token of tokens){
    if(token.start<end)continue;
    text+=raw.slice(end,token.start)+render(token);end=token.end;
  }
  return text+raw.slice(end);
}
export function caInlineToTex(src, fx){
  const F = fx || { defs: {}, used: new Set() };
  const stash = [];
  const keep = t => '\uE000' + (stash.push(t) - 1) + '\uE001';
  let s = String(src).replace(/[\uE000\uE001]/g, '');
  s=caDirectTokenReplace(s,t=>keep(t.kind==='image'
    ?'\\includegraphics{'+caTexUrl(t.destination.value)+'}'
    :'\\href{'+caTexUrl(t.destination.value)+'}{'+caInlineToTex(s.slice(t.label.start,t.label.end),F)+'}'));
  /* 每一組規則都從某個符號開始；那個符號不在這一行，整組就不可能有作用，先看有沒有再套。
     換上的代號只有數字，不會多出這些符號。 */
  if (s.includes('\\')){
    s = s.replace(/\\`/g, () => keep('`'));
    s = s.replace(/\\\$/g, () => keep('\\$'));
  }
  if (s.includes('`')) s = s.replace(/`([^`\n]+)`/g, (_, c) => keep('\\texttt{' + caTexEsc(c) + '}'));
  if (s.includes('$')){
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => keep('\\[ ' + tex.trim() + ' \\]'));
    s = s.replace(/\$(?=\S)([^$\n]+?)(?<=\S)\$/g, (_, tex) => keep('$' + tex + '$'));
  }
  if (s.includes('\\')){
    s = s.replace(/\\\((.+?)\\\)/g, (_, tex) => keep('\\(' + tex + '\\)'));
    s = s.replace(/\\([\\`*_{}\[\]#+\-.!~=<>|$])/g, (_, ch) => keep(caTexEsc(ch)));
  }
  if (s.includes('<')){
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<br\s*\/?>/gi, () => keep('\\\\'));
    s = s.replace(/<img\b[^>]*\/?>/gi, tag => {
      const im = caHtmlImgSpec(tag);
      if (!im) return '';
      const w = im.scaleExplicit ? '[width=' + caImgWidth(im.scale, '\\linewidth', true) + ']' : '';
      return keep('\\includegraphics' + w + '{' + caTexUrl(im.url) + '}');
    });
    s = s.replace(/<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi,
      (_, q, d, sg, inner) => keep('\\href{' + caTexUrl(d != null ? d : sg) + '}{') + inner + keep('}'));
    s = s.replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, t, c) => keep('\\textbf{') + c + keep('}'));
    s = s.replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1>/gi,     (_, t, c) => keep('\\textit{') + c + keep('}'));
    s = s.replace(/<(u)\b[^>]*>([\s\S]*?)<\/\1>/gi,        (_, t, c) => keep('\\underline{') + c + keep('}'));
    s = s.replace(/<(sub)\b[^>]*>([\s\S]*?)<\/\1>/gi,      (_, t, c) => keep('\\textsubscript{') + c + keep('}'));
    s = s.replace(/<(sup)\b[^>]*>([\s\S]*?)<\/\1>/gi,      (_, t, c) => keep('\\textsuperscript{') + c + keep('}'));
    s = s.replace(/<(del|s)\b[^>]*>([\s\S]*?)<\/\1>/gi,    (_, t, c) => keep('\\sout{') + c + keep('}'));
    s = s.replace(/<(mark)\b[^>]*>([\s\S]*?)<\/\1>/gi,     (_, t, c) => keep('\\hl{') + c + keep('}'));
    s = s.replace(/<\/?[a-zA-Z][^<>]*>/g, '');
  }
  if (s.includes('&')){
    s = s.replace(/&nbsp;/gi, () => keep('~'));
    s = s.replace(/&(amp|lt|gt|quot|#39|apos);/gi, (_, e) => (
      { amp:'&', lt:'<', gt:'>', quot:'"', '#39':"'", apos:"'" }[e.toLowerCase()]));
    s = s.replace(/&#(\d{1,7});/g, (m, n) => (+n <= 0x10FFFF ? String.fromCodePoint(+n) : m));
    s = s.replace(/&#x([\da-fA-F]{1,6});/g, (m, h) => {
      const n = parseInt(h, 16); return n <= 0x10FFFF ? String.fromCodePoint(n) : m;
    });
  }
  if (s.includes('[^')) s = s.replace(/\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]/g, (m, id) =>
    F.defs[id] != null ? (F.used.add(id), keep('\\footnote{' + F.defs[id] + '}'))
                       : keep(caTexEsc(m)));
  if(typeof markdownDirectTokens!=='function'){
  s = s.replace(/!\[([^\]]*)\]\(([^)]+?)(?:\s+"(.*?)")?\)/g,
    (_, alt, url) => keep('\\includegraphics{' + caTexUrl(url.trim()) + '}'));
  s = s.replace(/\[([^\]]+)\]\(([^)]+?)(?:\s+"(.*?)")?\)/g,
    (_, t, url) => keep('\\href{' + caTexUrl(url.trim()) + '}{') + t + keep('}'));
  }
  if (s.includes('*') || s.includes('_')){
    s = s.replace(/(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/g, (_, d, c) => keep('\\textbf{\\textit{') + c + keep('}}'));
    s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g,   (_, d, c) => keep('\\textbf{') + c + keep('}'));
    s = s.replace(/(\*|_)(?=\S)([^*_\n]*?\S)\1/g,     (_, d, c) => keep('\\textit{') + c + keep('}'));
  }
  if (s.includes('~~')) s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g,          (_, c) => keep('\\sout{') + c + keep('}'));
  if (s.includes('==')) s = s.replace(/==(?=\S)([\s\S]*?\S)==/g,          (_, c) => keep('\\hl{') + c + keep('}'));
  s = caTexEsc(s);
  let out = s, guard = 0;
  while (/\uE000\d+\uE001/.test(out) && guard++ < 8)
    out = out.replace(/\uE000(\d+)\uE001/g, (_, i) => stash[+i] ?? '');
  return out;
}
/* ===== CP60:copy-as v2 — 整行單圖 → figure 環境 =====
   CP55 已知取捨補完:alt 非空的「整行只有一張圖」升級為
   \begin{figure}[htbp] + \centering + width=\linewidth + \caption{alt};
   alt 空 → 維持 v1 行內 \includegraphics(零行為變化);行內夾雜文字的圖、
   清單/引言內的圖亦維持 v1(float 不進行內與清單,LaTeX 語意使然)。
   caption 走 caInlineToTex(alt 可帶粗斜/跳脫,方言與行內層嚴格同源);
   caUsedPkgs 以 \includegraphics 子字串偵測 graphicx,帶 [width=…] 選項
   仍命中(CP58 契約不動)。Word HTML 側刻意不動(figure/figcaption 在
   Word 貼上支援度差,<img alt> 已保留資訊)。純函式 caImgOnly/caFigureTex
   行式抽取,t21 離線測。 */
export function caImgOnly(line){
  const raw = String(line).trim();
  const hi = caHtmlImgSpec(raw);
  if (hi) return hi;
  if(typeof markdownDirectTokens==='function'){
    const t=markdownDirectTokens(raw).find(x=>x.kind==='image'&&x.start===0&&x.end===raw.length);
    if(!t)return null;
    const title=t.title?t.title.value:'';
    return {alt:raw.slice(t.label.start,t.label.end),url:t.destination.value,title,wide:/\*\s*$/.test(title),scale:1,scaleExplicit:false};
  }
  const m = raw.match(/^!\[([^\]]*)\]\(([^)]+?)(?:\s+"(.*?)")?\)\s*$/);
  if (!m) return null;
  return { alt:m[1], url:m[2].trim(), title:m[3] || '', wide:/\*\s*$/.test(m[3] || ''), scale:1, scaleExplicit:false };
}
export function caFigureTex(alt, url, fx, spec){
  const cap = caInlineToTex(alt, fx), o = spec || {};
  const star = o.wide ? '*' : '';
  const base = o.wide ? '\\textwidth' : '\\linewidth';
  const width = caImgWidth(o.scale, base, !!o.scaleExplicit);
  return ['\\begin{figure' + star + '}[htbp]',
          '\\centering',
          '\\includegraphics[width=' + width + ']{' + caTexUrl(url) + '}',
          '\\caption{' + cap + '}',
          '\\end{figure' + star + '}'].join('\n');
}
export function caMdToTex(md, opt){
  const fx = caCollectFootnotes(md);
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const RF  = /^(```|~~~)\s*([\w-]*)\s*$/;
  const RT  = /^\s*\|.*\|\s*$/, RTS = /^\s*\|[\s:|-]+\|\s*$/;
  const RH  = /^(#{1,6})\s+(.*)$/, RHR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
  const RQ  = /^>\s?(.*)$/;
  const RTK = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
  const RUL = /^(\s*)[-*+]\s+(.*)$/, ROL = /^(\s*)(\d+)\.\s+(.*)$/;
  const RD  = /^\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]:\s?(.*)$/;
  /* 開頭不是任何區塊符號的，就是一般文字：後面十幾種區塊都不必一一試 */
  const PLAIN = /^\s*[^\s<>`~|#\-*_$\\\[!+0-9]/;
  const SEC = ['\\section','\\subsection','\\subsubsection','\\paragraph','\\subparagraph','\\subparagraph'];
  let i = 0;
  while (i < lines.length){
    let L = lines[i];
    if (PLAIN.test(L)){ out.push(caInlineToTex(L, fx)); i++; continue; }
    if (/^\s*<!--\s*(?:ekdeta|typora)-html-table\s*:/i.test(L)){ i++; continue; } // CP119:app 專屬版面 metadata 不輸出
    const niQuote = L.match(/^(>\s?)<!--\s*noindent\s*-->[ \t]*/i);
    const niMark = niQuote ? null : L.match(/^<!--\s*noindent\s*-->[ \t]*/i);
    const noIndent = !!(niQuote || niMark);
    if (niQuote) L = niQuote[1] + L.slice(niQuote[0].length);
    else if (niMark) L = L.slice(niMark[0].length);
    let m;
    if ((m = L.match(RF))){
      const lang = m[2] || '';
      const buf = []; i++;
      while (i < lines.length && !RF.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      if (opt && opt.listings){                                    // CP64:listings(語言標註,程式碼慣用)
        out.push(lang ? '\\begin{lstlisting}[language=' + lang + ']' : '\\begin{lstlisting}');
        buf.forEach(b => out.push(b));
        out.push('\\end{lstlisting}');
      } else {
        out.push('\\begin{verbatim}');
        buf.forEach(b => out.push(b));
        out.push('\\end{verbatim}');
      }
      continue;
    }
    if ((m = L.match(/^\s*\$\$(.*)$/))){
      const rest = m[1].trim();
      if (rest && /\$\$\s*$/.test(rest)){
        out.push('\\[ ' + rest.replace(/\$\$\s*$/, '').trim() + ' \\]'); i++; continue;
      }
      const buf = []; if (rest) buf.push(rest);
      i++;
      while (i < lines.length && !/\$\$\s*$/.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length){
        const tail = lines[i].replace(/\$\$\s*$/, '');
        if (tail.trim()) buf.push(tail);
        i++;
      }
      out.push('\\[');
      buf.forEach(b => out.push(b));
      out.push('\\]');
      continue;
    }
    if (/^\s*\\\[\s*$/.test(L)){
      const buf = []; i++;
      while (i < lines.length && !/^\s*\\\]\s*$/.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push('\\[');
      buf.forEach(b => out.push(b));
      out.push('\\]');
      continue;
    }
    if (RT.test(L) && i + 1 < lines.length && RTS.test(lines[i + 1])){
      const head = caSplitCells(L);
      const spec = caSplitCells(lines[i + 1]).map(caCellAlign);
      i += 2;
      const rows = [];
      while (i < lines.length && RT.test(lines[i])){ rows.push(caSplitCells(lines[i])); i++; }
      const n = Math.max(head.length, spec.length);
      while (spec.length < n) spec.push('l');
      const row = cs => {
        const c = cs.slice(); while (c.length < n) c.push('');
        return c.slice(0, n).map(x => caInlineToTex(x, fx)).join(' & ') + ' \\\\';
      };
      if (opt && opt.booktabs){                                    // CP62:三線表(期刊慣例,無縱線)
        out.push('\\begin{tabular}{' + spec.join('') + '}');
        out.push('\\toprule');
        out.push(row(head));
        out.push('\\midrule');
        rows.forEach(r => out.push(row(r)));
        out.push('\\bottomrule');
      } else {
        out.push('\\begin{tabular}{|' + spec.join('|') + '|}');
        out.push('\\hline');
        out.push(row(head));
        out.push('\\hline');
        rows.forEach(r => out.push(row(r)));
        out.push('\\hline');
      }
      out.push('\\end{tabular}');
      continue;
    }
    if ((m = L.match(RD))){
      if (!fx.used.has(m[1]))
        out.push(caTexEsc('[^' + m[1] + ']: ') + caInlineToTex(m[2], fx));
      i++; continue;
    }
    if ((m = L.match(RH))){
      out.push(SEC[m[1].length - 1] + '{' + caInlineToTex(m[2], fx) + '}');
      i++; continue;
    }
    if (RHR.test(L)){ out.push('\\noindent\\rule{\\linewidth}{0.4pt}'); i++; continue; }
    if (noIndent && (m = L.match(RQ))){
      out.push('\\begin{quote}');
      out.push('\\noindent ' + caInlineToTex(m[1], fx));
      out.push('\\end{quote}');
      i++; continue;
    }
    if (RQ.test(L)){
      const buf = [];
      while (i < lines.length && (m = lines[i].match(RQ))){ buf.push(caInlineToTex(m[1], fx)); i++; }
      out.push('\\begin{quote}');
      buf.forEach(b => out.push(b));
      out.push('\\end{quote}');
      continue;
    }
    if (RTK.test(L) || RUL.test(L) || ROL.test(L)){
      const st = [];
      while (i < lines.length){
        let it = null, mm;
        if ((mm = lines[i].match(RTK)))      it = { ind: mm[1].length, env: 'itemize',   pre: mm[2] === ' ' ? '$\\square$ ' : '$\\blacksquare$ ', txt: mm[3] };
        else if ((mm = lines[i].match(RUL))) it = { ind: mm[1].length, env: 'itemize',   pre: '', txt: mm[2] };
        else if ((mm = lines[i].match(ROL))) it = { ind: mm[1].length, env: 'enumerate', pre: '', txt: mm[3] };
        if (!it) break;
        if (!st.length || it.ind > st[st.length - 1].ind){
          st.push({ ind: it.ind, env: it.env });
          out.push('\\begin{' + it.env + '}');
        } else {
          while (st.length > 1 && it.ind < st[st.length - 1].ind)
            out.push('\\end{' + st.pop().env + '}');
          if (st[st.length - 1].env !== it.env){
            out.push('\\end{' + st.pop().env + '}');
            st.push({ ind: it.ind, env: it.env });
            out.push('\\begin{' + it.env + '}');
          }
        }
        out.push('\\item ' + it.pre + caInlineToTex(it.txt, fx));
        i++;
      }
      while (st.length) out.push('\\end{' + st.pop().env + '}');
      continue;
    }
    if (L.trim() === ''){ out.push(''); i++; continue; }
    if ((m = caImgOnly(L)) && m.alt){ out.push(caFigureTex(m.alt, m.url, fx, m)); i++; continue; }   // CP60
    out.push((noIndent ? '\\noindent ' : '') + caInlineToTex(L, fx));
    i++;
  }
  return out.join('\n');
}
export function caInlineToHtml(src){
  const stash = [];
  const keep = h => '\uE000' + (stash.push(h) - 1) + '\uE001';
  let s = String(src).replace(/[\uE000\uE001]/g, '');
  s=caDirectTokenReplace(s,t=>{
    const value=t.destination.value,url=typeof sanitizeURL==='function'?sanitizeURL(value,t.kind==='image'):value;
    const title=t.title?' title="'+caEscHtml(t.title.value)+'"':'';
    return keep(t.kind==='image'?'<img src="'+caEscHtml(url)+'" alt="'+caEscHtml(t.label.value??s.slice(t.label.start,t.label.end))+'"'+title+'>':
      '<a href="'+caEscHtml(url)+'"'+title+'>'+caInlineToHtml(s.slice(t.label.start,t.label.end))+'</a>');
  });
  s = s.replace(/\\`/g, () => keep('`'));
  s = s.replace(/\\\$/g, () => keep('$'));
  s = s.replace(/`([^`\n]+)`/g, (_, c) =>
    keep('<code style="font-family:Consolas,\'Courier New\',monospace;background:#f2f2f2;padding:0 3px;">' + caEscHtml(c) + '</code>'));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => keep(caEscHtml('$$' + tex + '$$')));
  s = s.replace(/\$(?=\S)([^$\n]+?)(?<=\S)\$/g, (_, tex) => keep(caEscHtml('$' + tex + '$')));
  s = s.replace(/\\\((.+?)\\\)/g, (_, tex) => keep(caEscHtml('\\(' + tex + '\\)')));
  s = s.replace(/\\([\\`*_{}\[\]#+\-.!~=<>|$])/g, (_, ch) => keep(caEscHtml(ch)));
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\/?[a-zA-Z][^<>]*>/g, tag =>
    /^<\/?(b|strong|i|em|u|s|del|sub|sup|br|code|mark|span|a|img)\b/i.test(tag) ? keep(tag) : '');
  s = s.replace(/&(#\d{1,7}|#x[\da-fA-F]{1,6}|[a-zA-Z][\da-zA-Z]{1,31});/g, m => keep(m));
  s = caEscHtml(s);
  s = s.replace(/\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]/g, (_, id) => '<sup>[' + id + ']</sup>');
  if(typeof markdownDirectTokens!=='function'){
  s = s.replace(/!\[([^\]]*)\]\(([^)]+?)(?:\s+&quot;(.*?)&quot;)?\)/g,
    (_, alt, url) => keep('<img src="' + url.trim() + '" alt="' + alt + '">'));
  s = s.replace(/\[([^\]]+)\]\(([^)]+?)(?:\s+&quot;(.*?)&quot;)?\)/g,
    (_, t, url) => keep('<a href="' + url.trim() + '">') + t + keep('</a>'));
  }
  s = s.replace(/(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/g, (_, d, c) => '<b><i>' + c + '</i></b>');
  s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<b>$2</b>');
  s = s.replace(/(\*|_)(?=\S)([^*_\n]*?\S)\1/g, '<i>$2</i>');
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  s = s.replace(/==(?=\S)([\s\S]*?\S)==/g, '<span style="background:#ffff00;">$1</span>');
  let out = s, guard = 0;
  while (/\uE000\d+\uE001/.test(out) && guard++ < 8)
    out = out.replace(/\uE000(\d+)\uE001/g, (_, i) => stash[+i] ?? '');
  return out;
}
export function caMdToHtml(md){
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const RF  = /^(```|~~~)\s*([\w-]*)\s*$/;
  const RT  = /^\s*\|.*\|\s*$/, RTS = /^\s*\|[\s:|-]+\|\s*$/;
  const RH  = /^(#{1,6})\s+(.*)$/, RHR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
  const RQ  = /^>\s?(.*)$/;
  const RTK = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
  const RUL = /^(\s*)[-*+]\s+(.*)$/, ROL = /^(\s*)(\d+)\.\s+(.*)$/;
  const RD  = /^\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]:\s?(.*)$/;
  const TD  = 'border:1px solid #444;padding:3px 8px;';
  const AL  = { l:'left', c:'center', r:'right' };
  let i = 0;
  while (i < lines.length){
    let L = lines[i];
    if (/^\s*<!--\s*(?:ekdeta|typora)-html-table\s*:/i.test(L)){ i++; continue; } // CP119:app 專屬版面 metadata 不輸出
    const niQuote = L.match(/^(>\s?)<!--\s*noindent\s*-->[ \t]*/i);
    const niMark = niQuote ? null : L.match(/^<!--\s*noindent\s*-->[ \t]*/i);
    const noIndent = !!(niQuote || niMark);
    if (niQuote) L = niQuote[1] + L.slice(niQuote[0].length);
    else if (niMark) L = L.slice(niMark[0].length);
    let m;
    if (RF.test(L)){
      const buf = []; i++;
      while (i < lines.length && !RF.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push('<pre style="font-family:Consolas,\'Courier New\',monospace;background:#f5f5f5;border:1px solid #ddd;padding:8px;">' +
               caEscHtml(buf.join('\n')) + '</pre>');
      continue;
    }
    if ((m = L.match(/^\s*\$\$(.*)$/))){
      const rest = m[1].trim();
      if (rest && /\$\$\s*$/.test(rest)){
        out.push('<p style="text-align:center;">' + caEscHtml(L.trim()) + '</p>'); i++; continue;
      }
      const buf = [L]; i++;
      while (i < lines.length && !/\$\$\s*$/.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length){ buf.push(lines[i]); i++; }
      out.push('<p style="text-align:center;">' + caEscHtml(buf.join('\n')).replace(/\n/g, '<br>') + '</p>');
      continue;
    }
    if (/^\s*\\\[\s*$/.test(L)){
      const buf = [L]; i++;
      while (i < lines.length && !/^\s*\\\]\s*$/.test(lines[i])){ buf.push(lines[i]); i++; }
      if (i < lines.length){ buf.push(lines[i]); i++; }
      out.push('<p style="text-align:center;">' + caEscHtml(buf.join('\n')).replace(/\n/g, '<br>') + '</p>');
      continue;
    }
    if (RT.test(L) && i + 1 < lines.length && RTS.test(lines[i + 1])){
      const head = caSplitCells(L);
      const spec = caSplitCells(lines[i + 1]).map(caCellAlign);
      i += 2;
      const rows = [];
      while (i < lines.length && RT.test(lines[i])){ rows.push(caSplitCells(lines[i])); i++; }
      const n = Math.max(head.length, spec.length);
      while (spec.length < n) spec.push('l');
      const cellRow = (cs, tag, extra) => {
        const c = cs.slice(); while (c.length < n) c.push('');
        return '<tr>' + c.slice(0, n).map((x, k) =>
          '<' + tag + ' style="' + TD + extra + 'text-align:' + AL[spec[k]] + ';">' +
          caInlineToHtml(x) + '</' + tag + '>').join('') + '</tr>';
      };
      out.push('<table style="border-collapse:collapse;border:1px solid #444;">');
      out.push(cellRow(head, 'th', 'background:#f0f0f0;'));
      rows.forEach(r => out.push(cellRow(r, 'td', '')));
      out.push('</table>');
      continue;
    }
    if ((m = L.match(RD))){
      out.push('<p><sup>[' + caEscHtml(m[1]) + ']</sup> ' + caInlineToHtml(m[2]) + '</p>');
      i++; continue;
    }
    if ((m = L.match(RH))){
      const lvl = m[1].length;
      out.push('<h' + lvl + '>' + caInlineToHtml(m[2]) + '</h' + lvl + '>');
      i++; continue;
    }
    if (RHR.test(L)){ out.push('<hr>'); i++; continue; }
    if (noIndent && (m = L.match(RQ))){
      out.push('<blockquote style="margin:4px 0 4px 8px;padding:2px 12px;border-left:3px solid #ccc;color:#555;text-indent:0;">' +
               caInlineToHtml(m[1]) + '</blockquote>');
      i++; continue;
    }
    if (RQ.test(L)){
      const buf = [];
      while (i < lines.length && (m = lines[i].match(RQ))){ buf.push(caInlineToHtml(m[1])); i++; }
      out.push('<blockquote style="margin:4px 0 4px 8px;padding:2px 12px;border-left:3px solid #ccc;color:#555;">' +
               buf.join('<br>') + '</blockquote>');
      continue;
    }
    if (RTK.test(L) || RUL.test(L) || ROL.test(L)){
      const st = [];
      const openEnv = (env, ind) => {
        out.push('<' + env + ' style="margin:4px 0 4px 24px;">');
        st.push({ ind, env, li: false });
      };
      const closeEnv = () => {
        const t = st.pop();
        if (t.li) out.push('</li>');
        out.push('</' + t.env + '>');
      };
      while (i < lines.length){
        let it = null, mm;
        if ((mm = lines[i].match(RTK)))      it = { ind: mm[1].length, env: 'ul', pre: mm[2] === ' ' ? '☐ ' : '☑ ', txt: mm[3] };
        else if ((mm = lines[i].match(RUL))) it = { ind: mm[1].length, env: 'ul', pre: '', txt: mm[2] };
        else if ((mm = lines[i].match(ROL))) it = { ind: mm[1].length, env: 'ol', pre: '', txt: mm[3] };
        if (!it) break;
        if (!st.length) openEnv(it.env, it.ind);
        else if (it.ind > st[st.length - 1].ind) openEnv(it.env, it.ind);
        else {
          while (st.length > 1 && it.ind < st[st.length - 1].ind) closeEnv();
          if (st[st.length - 1].env !== it.env){ closeEnv(); openEnv(it.env, it.ind); }
        }
        const top = st[st.length - 1];
        if (top.li) out.push('</li>');
        out.push('<li>' + it.pre + caInlineToHtml(it.txt));
        top.li = true;
        i++;
      }
      while (st.length) closeEnv();
      continue;
    }
    if (L.trim() === ''){ i++; continue; }
    out.push('<p' + (noIndent ? ' style="text-indent:0;"' : '') + '>' + caInlineToHtml(L) + '</p>');
    i++;
  }
  return out.join('\n');
}
/* --- DOM 膠合(非純函式區) --- */
/* 取「要轉換的 Markdown 源碼」:選取(跨塊/單塊)> 編輯中區塊 > 游標所在塊 > 整份文件。
   選取抽取邏輯與 cmdCopyMD 同族(multiBlockSelection / visibleToRaw / offsetInBlock);
   srcmode 直取 textarea 選取或全文。 */
export function caSourceForCopyBase(){
  if (settings.srcmode){
    const s = srcview.selectionStart, e = srcview.selectionEnd;
    return s !== e ? srcview.value.slice(s, e) : srcview.value;
  }
  const sel = getSelection();
  const multi = multiBlockSelection();
  if (multi){
    const sRaw = multi.si === activeIndex ? multi.so : visibleToRaw(blocks[multi.si], multi.so);
    const eRaw = multi.ei === activeIndex ? multi.eo : visibleToRaw(blocks[multi.ei], multi.eo);
    const mid = blocks.slice(multi.si + 1, multi.ei);
    return [blocks[multi.si].slice(sRaw), ...mid, blocks[multi.ei].slice(0, eRaw)].join('\n');
  }
  if (sel.rangeCount && !sel.isCollapsed){
    const el = blockElOf(sel.anchorNode);
    if (el){
      const i = blockIndexOf(el);
      const a = offsetInBlock(el, sel.anchorNode, sel.anchorOffset);
      const b = offsetInBlock(el, sel.focusNode, sel.focusOffset);
      let s = Math.min(a, b), e = Math.max(a, b);
      if (i !== activeIndex){ s = visibleToRaw(blocks[i], s); e = visibleToRaw(blocks[i], e); }
      return (i === activeIndex ? getRawText(editor.children[i]) : blocks[i]).slice(s, e);
    }
  }
  if (activeIndex >= 0 && editor.children[activeIndex])
    return getRawText(editor.children[activeIndex]);
  if (sel.rangeCount){
    const el = blockElOf(sel.anchorNode);
    if (el){
      const i = blockIndexOf(el);
      if (i >= 0) return blocks[i];
    }
  }
  return serialize();
}
/* 多 flavor 剪貼簿寫入(Markdown setClipboard 思路):document 捕獲層攔 copy、
   setData 後 preventDefault+stopPropagation(避免 CP47 editor copy 管線覆寫),
   execCommand 觸發 — 零焦點移動。失敗退 navigator.clipboard(write 雙 flavor →
   writeText 純文字),回傳 Promise<true|'plain'|false>。 */
export function caWriteClipboard(html, text){
  let ok = false;
  const onCopy = e => {
    try {
      e.clipboardData.setData('text/plain', text != null ? text : '');
      if (html != null) e.clipboardData.setData('text/html', html);
      e.preventDefault();
      e.stopPropagation();
      ok = true;
    } catch(_){}
  };
  document.addEventListener('copy', onCopy, true);
  try { document.execCommand('copy'); } catch(_){}
  document.removeEventListener('copy', onCopy, true);
  if (ok) return Promise.resolve(true);
  if (navigator.clipboard){
    if (html != null && window.ClipboardItem){
      try {
        return navigator.clipboard.write([new ClipboardItem({
          'text/html':  new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text != null ? text : ''], { type: 'text/plain' }),
        })]).then(() => true).catch(() =>
          navigator.clipboard.writeText(text != null ? text : '').then(() => 'plain').catch(() => false));
      } catch(_){}
    }
    return navigator.clipboard.writeText(text != null ? text : '').then(() => 'plain').catch(() => false);
  }
  return Promise.resolve(false);
}
export function cmdCopyTex(){
  const md = caSourceForCopy();
  if (!md || !md.trim()){ toast(TT('沒有可複製的內容','Nothing to copy')); return; }
  const tex = caMdToTex(md, { booktabs: !!settings.texBooktabs, listings: !!settings.texListings });
  caWriteClipboard(null, tex).then(r => {
    if (r) toast(TT('已複製 LaTeX（','Copied LaTeX (') + tex.length + TT(' 字元）',' chars)'));
    else toast(TT('複製失敗','Copy failed'));
  });
}
export function cmdCopyWordHtml(){
  const md = caSourceForCopy();
  if (!md || !md.trim()){ toast(TT('沒有可複製的內容','Nothing to copy')); return; }
  const html = caMdToHtml(md);
  caWriteClipboard(html, md).then(r => {
    if (r === 'plain') toast(TT('環境限制：僅複製了純文字','Environment limited: plain text only'));
    else if (r) toast(TT('已複製 HTML（Word 可貼）','Copied as HTML (Word-ready)'));
    else toast(TT('複製失敗','Copy failed'));
  });
}
export function caSourceForCopy(){const rr=cp162SelectionRawRange();return rr?(rr.text||''):caSourceForCopyBase();}
