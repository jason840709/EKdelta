/* 畫面上的游標位置與原文位置互相換算。 */
import { inlineSyntax as EKInlineSyntax } from '../markdown/inline/scanner.ts';
import { blocks, editor, isTwThesis2Theme, isTwThesisTheme } from '../core/state.ts';
import { paragraphBindingCall } from './paragraph-binding.ts';
import { RE, markdownIsIndentedCode, markdownSetextLevel } from '../markdown/code-highlight.ts';
import { cp162DNormRef } from '../markdown/definitions.ts';
import { inlineBodyBounds } from '../markdown/format/delimiters.ts';
import { sanitizeTag } from '../markdown/html-sanitize.ts';
import { noIndentBodyToRaw, noIndentParts } from '../markdown/indent.ts';
import {
  markdownCodeSpanInfo,
  markdownCodeSpans,
  markdownDirectTokens,
  mdMetaEnabledHere,
} from '../markdown/inline-syntax.ts';
import { structuredListHeadingInfo } from '../markdown/list-structure.ts';
import { mathRangesOf, styleRangesOf } from '../markdown/math-render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';

/* ============================================================
   Checkpoint 3 — 應用層
   §7 格式/段落指令  §8 快捷鍵  §9 選單列  §10 側邊欄
   §11 狀態列  §12 檔案/儲存/匯入匯出  §13 初始化
   ============================================================ */

/* ---------- §7 指令:行內格式 ---------- */
/* ---------- CP36:格式快捷鍵的選取範圍定位 ----------
   舊病根:wrapSelection 先 activate()(textContent 重建 DOM + 游標移行尾)
   「再」讀選取 — 選取錨定的節點已亡:塌縮行尾 → 行尾多 ****;被夾成整塊
   → 整句前後包星號。編輯宿主(純文字段 span / 表格格 / 論文浮動框)開啟時
   更會被 activate 蓋掉:殘留 stale mathEditEl 觸發舊提交 + activeIndex 指
   著「渲染態」區塊,後續 deactivate(true) 以 getRawText(渲染 DOM) 回寫 →
   Markdown 定界符被靜默剝除(資料毀損)。論文模式則因 activate 改道
   openPaperEdit、activeIndex 仍 -1 → editor.children[-1] 拋例外。
   新法:一律「先定位、後動作」。
   (A) 選取在編輯宿主內 → 宿主顯示即 raw,原地包夾,不碰區塊層。
   (B) 渲染態區塊 → renderedPointToRaw() 以 startPlainEdit 同款 token 探索
       + CP34 plainSegVisMap 把端點換算 raw(端點落在 token 上吸附整個
       token → 選取粗體字再 ⌘B = 自然反轉),再自行進入啟用態。
   (C) 論文模式 → 直接改 raw 重渲染,版面鐵律(永遠渲染態)不破。 */
export function renderedPointToRaw(el, raw, node, off){
  /* 頂層 token 聯集與 DOM 解析:與 startPlainEdit 同款(刻意同構,見開發筆記) */
  const rs = [];
  styleRangesOf(raw).forEach((r, idx) => rs.push({ start: r.start, end: r.end, attr: 'si', idx }));
  mathRangesOf(raw).forEach((r, idx) => rs.push({ start: r.start, end: r.end, attr: 'mi', idx }));
  rs.sort((a, b) => a.start - b.start || b.end - a.end);
  const top = [];
  for (const r of rs){
    const last = top[top.length - 1];
    if (last && r.start < last.end){ if (r.end > last.end) last.end = r.end; continue; }
    top.push({ start: r.start, end: r.end, attr: r.attr, idx: r.idx });
  }
  for (const t of top){
    let tn = el.querySelector('[data-' + t.attr + '="' + t.idx + '"]');
    if (!tn) return null;
    let p = tn.parentElement;
    while (p && p !== el){
      /* T8 v1.1(CP102):與 startPlainEdit 同構 — [data-il] 殼視為頂層 token 邊界 */
      if (p.dataset && (p.dataset.si !== undefined || p.dataset.mi !== undefined || p.dataset.il !== undefined)) tn = p;
      p = p.parentElement;
    }
    if (!el.contains(tn)) return null;
    t.el = tn;
  }
  let prev = null, next = null;
  try {
    for (const t of top){
      const pn = t.el.parentNode;
      const ci = Array.prototype.indexOf.call(pn.childNodes, t.el);
      if (node === pn && off === ci){ next = t; break; }          // 端點恰在 token 前緣
      if (node === pn && off === ci + 1){ prev = t; continue; }   // 端點恰在 token 後緣
      /* CP36v:同一個視覺邊界,瀏覽器可能表示成「token 文字節點的 0/尾端」,
         不一定表示成父節點 child index。舊版把這兩種邊界判成 token 內部,
         選取 token 後方普通文字時會誤把前一個 token 一起包住。 */
      if (t.el.contains(node)){
        const inside = document.createRange();
        inside.selectNodeContents(t.el);
        inside.setEnd(node, off);
        const v = inside.toString().length;
        const total = t.el.textContent.length;
        if (v <= 0) return { off: t.start };                      // token 可見文字前緣
        if (v >= total) return { off: t.end };                    // token 可見文字後緣
        return { tok: { start: t.start, end: t.end } };           // 真正在 token 內 → 吸附整個 token
      }
      const tr = document.createRange();
      tr.selectNode(t.el);
      const cmp = tr.comparePoint(node, off);
      if (cmp > 0) prev = t;
      else if (cmp < 0){ next = t; break; }
      else return { tok: { start: t.start, end: t.end } };        // 防禦性備援
    }
  } catch(_){ return null; }
  let runStart;
  if (prev) runStart = prev.end;
  else runStart=inlineBodyBounds(raw).s;
  const runEnd = next ? next.start : raw.length;
  if (runStart > runEnd) return null;
  const rg = document.createRange(), mr = document.createRange();
  try {
    if (prev){ rg.setStartAfter(prev.el); mr.setStartAfter(prev.el); }
    else { /* CP137：next token 可能巢狀於 HTML style；量測必須從 block root 起算。 */ rg.setStart(el, 0); mr.setStart(el, 0); }
    if (next) rg.setEndBefore(next.el);
    else rg.setEnd(el, el.childNodes.length);
    mr.setEnd(node, off);
  } catch(_){ return null; }
  const seg = raw.slice(runStart, runEnd);
  const visOff = mr.toString().length;
  const map = plainSegVisMap(seg, el);
  const rawOff = (map.total === rg.toString().length)
    ? map.toRaw(visOff)
    : Math.min(seg.length, Math.max(0, visOff));                  // 未建模構造 → CP31 式退回
  return { off: runStart + rawOff };
}

export function caretFromPoint(x, y){               // 座標 → {node, offset}(跨瀏覽器)
  if (document.caretRangeFromPoint){
    const r = document.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  if (document.caretPositionFromPoint){
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  return null;
}
export function offsetInBlock(el, node, off){
  const r = document.createRange();
  r.selectNodeContents(el); r.setEnd(node, off);
  return r.toString().length;
}
/** 編輯框裡的位置。空的框裡墊著一個看不見的字，不算在內。 */
export function offsetInEditBox(el, node, off){
  const r = document.createRange();
  r.selectNodeContents(el); r.setEnd(node, off);
  return r.toString().replace(/\u200b/g, '').length;
}
/* ---------- CP34:純文字段「可見位移 → raw 位移」映射 ----------
   段內(token 之間)會讓可見長度 ≠ raw 長度的構造,與 inlineMD 同一組規則:
   ‧ 反斜線跳脫 \X(raw 2 → 可見 1)      ‧ HTML 註解(→ 0)
   ‧ HTML 標籤:白名單 → 0;非白名單保留字面(1:1)
   ‧ 字元實體 &…;(→ 解碼後 UTF-16 長度)  ‧ TW_THESIS 引用 [[N…]](theme=twthesis 時壓縮)
   掃描一次建片段表;toRaw() 把 DOM 量到的可見位移換成 raw 位移。
   正則直接沿用渲染器的寫法,行為以建構保證一致。 */
export function plainSegVisMap(seg, host?: Element){
  // 只有實際畫成連結的括號才不可見。找不到定義時，整串中括號仍是使用者看得到的字。
  const hidden = host?.querySelectorAll && hiddenLinkMarks(host, seg)?.hidden;
  let mark = 0;
  const pieces = [];
  const RE_ESC = /^\\([\\`*_{}\[\]#+\-.!~=<>|$])/;
  const RE_CMT = /^<!--[\s\S]*?-->/;
  const RE_TAG = /^<\/?[a-zA-Z][a-zA-Z0-9]*(?:(?:"[^"]*"|'[^']*'|[^"'<>])*)>/;
  const RE_ENT = /^&(#\d{1,7}|#x[\da-fA-F]{1,6}|[a-zA-Z][\da-zA-Z]{1,31});/;
  const RE_TW_THESIS = /^\[\[\s*([0-9][0-9\s,，、．.·–—-]*?)\s*\]\]/;
  let i = 0;
  while (i < seg.length){
    const h = hidden?.[mark];
    if (h && i === h.from){ pieces.push({ raw: h.to - i, vis: 0 }); i = h.to; mark++; continue; }
    const rest = seg.slice(i);
    let m;
    if ((m = rest.match(RE_ESC))){ pieces.push({ raw: 2, vis: 1 }); i += 2; continue; }
    if ((m = rest.match(RE_CMT))){ pieces.push({ raw: m[0].length, vis: 0 }); i += m[0].length; continue; }
    if ((m = rest.match(RE_TAG))){
      const safe = (typeof sanitizeTag === 'function') ? sanitizeTag(m[0]) : null;
      pieces.push({ raw: m[0].length, vis: safe === null ? m[0].length : 0 });
      i += m[0].length; continue;
    }
    if ((m = rest.match(RE_ENT))){
      const decoder=EKInlineSyntax;
      const value=decoder&&typeof decoder.decodeEntities==='function'?decoder.decodeEntities(m[0]):null;
      pieces.push({raw:m[0].length,vis:value&&value.ok?value.value.length:1});i+=m[0].length;continue;
    }
    if ((m = rest.match(/^\[\^[A-Za-z0-9_.\-\u4e00-\u9fff]+\]/))){   // CP48:註腳 [^id]→[id](藏 ^)
      pieces.push({ raw: m[0].length, vis: m[0].length - 1 }); i += m[0].length; continue; }
    if (isTwThesisTheme() && (m = rest.match(RE_TW_THESIS))){
      const parts = m[1].split(/\s*[,，、]\s*/).filter(Boolean);
      let v = 2;                                            // 前後的 [ 與 ]
      parts.forEach((tok, k) => {
        if (k) v += 2;                                      // ', '
        const rng = tok.match(/^\s*(\d+)\s*[–—-]\s*(\d+)\s*$/);
        if (rng) v += rng[1].length + 1 + rng[2].length;    // a–b
        else { const t = tok.trim(); v += /^\d+$/.test(t) ? t.length : tok.length; }
      });
      pieces.push({ raw: m[0].length, vis: v }); i += m[0].length; continue;
    }
    pieces.push({ raw: 1, vis: 1 }); i += 1;
  }
  return {
    pieces,
    total: pieces.reduce((a, p) => a + p.vis, 0),
    toVisible(raw){
      const maxRaw = pieces.reduce((a, p) => a + p.raw, 0);
      const want = Math.max(0, Math.min(maxRaw, Number(raw) || 0));
      let r = 0, v = 0;
      for (const p of pieces){
        const re = r + p.raw, ve = v + p.vis;
        if (want <= re){
          if (p.raw === p.vis) return v + Math.max(0, want - r);
          if (!p.vis) return v;
          const k = Math.max(0, Math.min(p.raw, want - r));
          return v + Math.max(0, Math.min(p.vis, Math.round(k * p.vis / p.raw)));
        }
        r = re; v = ve;
      }
      return v;
    },
    toRaw(vis){
      let r = 0, v = 0;
      for (const p of pieces){
        if (v + p.vis <= vis){ r += p.raw; v += p.vis; continue; }   // 含零寬片段:貪婪吞入 → 游標落在標記之內
        const k = vis - v;                                           // 邊界落在片段內部
        if (p.raw === p.vis) return r + k;                           // 1:1 片段
        return (k * 2 >= p.vis) ? r + p.raw : r;                     // 壓縮片段:就近吸附
      }
      return r;
    }
  };
}
export function blockElOf(node){
  while (node && node !== editor){
    if (node.nodeType === 1 && node.classList.contains('block')) return node;
    node = node.parentNode;
  }
  return null;
}
export const blockIndexOf = el => [...editor.children].indexOf(el);
export function visibleToRaw(src, v){
  if (src.includes('\n')){                     // 程式碼/數學區塊:略過第一行定界
    const bt = blockType(src);
    if (bt === 'code' || bt === 'math'){
      const first = src.indexOf('\n') + 1;
      return Math.min(first + v, src.length);
    }
    return src.length;                         // 表格:退回區塊尾端
  }
  const np = noIndentParts(src);
  const body = np.body;
  let i = 0;
  const part=structuredBlockParts(body),heading=part?structuredListHeadingInfo(body,part):null;
  if(part)i=heading?heading.rawContentStart:part.contentStart;
  else{const pre=body.match(/^[ \t]*#{1,6}(?:[ \t]+|(?=[^#\s]))/);if(pre)i=pre[0].length;}
  let vis = 0;
  const jumps=new Map();
  if(typeof markdownDirectTokens==='function')for(const token of markdownDirectTokens(body)){
    if(token.kind==='image')jumps.set(token.start,token.end);
    else if(token.label){jumps.set(token.start,token.label.start);jumps.set(token.label.end,token.end);}
  }
  const codes=typeof markdownCodeSpans==='function'?new Map(markdownCodeSpans(body,
    {literalBody:typeof mdMetaEnabledHere==='function'&&mdMetaEnabledHere()}).map(info=>[info.start,info])):null;
  while (i < body.length){
    const jump=jumps.get(i);
    if(jump>i){i=jump;continue;}
    if(body.charCodeAt(i)===96&&codes){
      const code: any=codes.get(i);
      if(code){
        if(v-vis<=code.text.length)return noIndentBodyToRaw(np,code.toRaw(v-vis));
        vis+=code.text.length;i=code.end;continue;
      }
    }
    if(vis>=v)break;
    const rest = body.slice(i);
    const escaped=rest.match(/^\\([!"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~])/);
    if(escaped){i+=escaped[0].length;vis++;continue;}
    const entity=rest.match(/^&(?:#\d{1,7}|#x[\da-fA-F]{1,6}|[A-Za-z][\dA-Za-z]{1,31});/);
    if(entity){i+=entity[0].length;vis++;continue;}
    /* 1.2.6：單字中間的底線（snake_case）現在照字面顯示（01.js EMPH_RE_*），是看得到的字元，
       不能當成 Markdown 記號跳過，否則點進來時游標會偏一格。 */
    if (rest[0] === '_') {
      let r = 0; while (rest[r] === '_') r++;
      if (/[\p{L}\p{N}]/u.test(body[i - 1] || '') && /[\p{L}\p{N}]/u.test(rest[r] || '')) {
        const take = Math.min(r, v - vis); i += take; vis += take; continue;
      }
    }
    if (/^(\*\*\*|___)/.test(rest)) { i += 3; continue; }
    if (/^(\*\*|__|~~|==|\$\$)/.test(rest)) { i += 2; continue; }
    if (/^[*_`$]/.test(rest)) { i += 1; continue; }
    if (rest.startsWith('![')) { i += 2; continue; }
    if (rest[0] === '[') { i += 1; continue; }
    const lm = rest.match(/^\]\([^)]*\)/);
    if (lm) { i += lm[0].length; continue; }
    if (rest[0] === ']') { i += 1; continue; }
    i++; vis++;
  }
  return noIndentBodyToRaw(np, i);
}

/* CP39:論文模式渲染點擊 → 浮動框 raw 游標精確映射。
   Claude 分支的 CP38 修正了「前方有格式 token 時,直接拿可見長度當 raw 位移」的偏移,
   但把整個 token 視為原子,點粗體文字內部只會跳到 token 前/後。此合併版改為:
   1) token 外沿用 CP36 renderedPointToRaw 的 DOM 端點映射(含標題/清單前綴與 CP34 隱形構造);
   2) 粗體/斜體/刪除線/標記/行內碼/連結內部,把可見位移映射到定界符內的原始文字;
   3) 公式與圖片無法可靠逐字對應,維持就近吸附 token 邊界;
   4) 任一解析失敗回退 visibleToRaw,不阻斷開啟浮動框。 */
/* Markdown code is literal payload, so its caret mapping must not recurse
   through the inline Markdown/HTML mapper or assume one-backtick delimiters. */
export function paperCodeTokenInfo(raw,r){
  if(!r)return null;
  let code=r.codeInfo;
  if(!code||typeof code.toRaw!=='function')code=typeof markdownCodeSpanInfo==='function'
    ?markdownCodeSpanInfo(raw,r.start,{literalBody:typeof mdMetaEnabledHere==='function'&&mdMetaEnabledHere()}):null;
  return code&&code.end===r.end?code:null;
}
export function paperCodeRawToDomPoint(token,code,offset){
  const host=token&&token.matches&&token.matches('code.md-code')?token:token&&token.querySelector&&token.querySelector('code.md-code');
  return host?paperLiteralRawToDomPoint(host,code.text,code.toVisible(offset)):null;
}
export function paperCodeDomToRaw(token,code,node,off){
  const host=token&&token.matches&&token.matches('code.md-code')?token:token&&token.querySelector&&token.querySelector('code.md-code');
  const n=host?paperLiteralDomToRaw(host,code.text,node,off):null;
  return n==null?null:code.toRaw(n);
}
export function paperStyleInnerBounds(raw, r){
  const x = raw.slice(r.start, r.end);
  if (!x) return null;
  if(r.imageInfo)return null;
  if(r.linkInfo&&r.linkInfo.kind==='link'){
    const label=r.linkInfo.label;
    if(label&&label.start>=r.start&&label.end<=r.end&&label.start<=label.end)
      return {start:label.start,end:label.end};
    return null;
  }
  /* CP174.4: HTML colour spans are renderable wrappers, not Markdown
     emphasis tokens.  Selection restoration used to fall back to the
     wrapper boundary (and Chromium could collapse that boundary at the
     paragraph end), so a freshly coloured selection lost its caret.  Expose
     only the bytes between the opening and closing tags; the existing mapped
     renderer then resolves plain text and inline math inside the span. */
  if (r.html && r.color && /^<span\b/i.test(x)){
    /* styleRangesOf records the complete opening-tag length in `open`; use
       that instead of indexOf('>') so quoted attribute values containing `>`
       cannot shift the caret map. */
    const openEnd = Number(r.open) > 0 ? Number(r.open) : x.indexOf('>') + 1;
    const closeStart = x.search(/<\/span\s*>\s*$/i);
    if (openEnd > 0 && closeStart > openEnd)
      return { start:r.start + openEnd, end:r.start + closeStart };
  }
  const code=paperCodeTokenInfo(raw,r);
  if(code)return {start:code.contentStart,end:code.contentEnd};
  if (/^!\[/.test(x) || /^<img\b/i.test(x)) return null;
  if (x[0] === '['){
    const m = x.match(/^\[([^\]]+)\]\(/);
    if (m) return { start:r.start + 1, end:r.start + 1 + m[1].length };
  }
  const pairs = [['***','***'],['___','___'],['**','**'],['__','__'],['~~','~~'],['==','=='],['*','*'],['_','_']];
  for (const [a,b] of pairs){
    if (x.startsWith(a) && x.endsWith(b) && x.length >= a.length + b.length)
      return { start:r.start + a.length, end:r.end - b.length };
  }
  return null;
}
/* 參照式連結 [文字][名稱] 和 <網址>，畫面上只看得到中間的字。換算位置時先把看不到的括號拿掉，算完再加回來。 */
interface HiddenLinkMarks { shown: string; hidden: { from: number; to: number; opening: boolean; link: Element }[] }
function hiddenLinkMarks(el: Element, raw: string): HiddenLinkMarks | null {
  if (!/\]\[|<[^\s<>]+>/.test(raw)) return null;
  const links = [...el.querySelectorAll('a.md-ref-a,a.md-autolink')] as HTMLElement[], hidden: HiddenLinkMarks['hidden'] = [];
  if (!links.length) return null;
  let next = 0;
  for (const m of raw.matchAll(/\[([^\]\n]+)\]\[([^\]\n]*)\]|<([^\s<>]+)>/g)) {
    const label = m[1] ?? m[3], at = links.findIndex((a, k) => k >= next && (m[1] ? a.dataset.ref === cp162DNormRef(m[2] || m[1]) : a.textContent === label && !a.dataset.ref));
    if (at < 0) continue;
    next = at + 1;
    const from = m.index + 1, to = from + label.length;
    hidden.push({ from: m.index, to: from, opening: true, link: links[at] }, { from: to, to: m.index + m[0].length, opening: false, link: links[at] });
  }
  let shown = '', done = 0;
  for (const h of hidden) { shown += raw.slice(done, h.from); done = h.to; }
  return hidden.length ? { shown: shown + raw.slice(done), hidden } : null;
}
/** 畫面上的一點在原稿的哪裡；算不出來是 null。 */
export function paperPointToRaw(el, raw, node, off, clientX?, clientY?){
  if (!node || !el.contains(node)) return null;
  // 容器的段落已經換算成原稿座標，不能再加一次隱藏標記的長度。
  const bound = typeof paragraphBindingCall === 'function' && paragraphBindingCall('pointToSource', node, off);
  if (bound?.handled) return !bound.stale && bound.point?.i === blockIndexOf(el) ? bound.point.off : null;
  const marks = hiddenLinkMarks(el, raw);
  let at = shownPointToRaw(el, marks?.shown ?? raw, node, off, clientX);
  if (!Number.isFinite(at)) return at;
  /* 剛好在括號旁邊時，看那一點在不在連結裡面 */
  for (const h of marks?.hidden ?? []) if (h.from < at || (h.from === at && h.opening === h.link.contains(node))) at += h.to - h.from;
  /* 換行標籤 <br> 前面那一行的最後面，和下一行的最前面，看得到的字數一樣 */
  if (node.nodeType === Node.TEXT_NODE && off === node.data.length) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_ALL); walk.currentNode = node;
    const br = raw.slice(0, at).match(/<br\s*\/?>$/i);
    if (br && (walk.nextNode() as Element | null)?.nodeName === 'BR') at -= br[0].length;
  }
  return at;
}
function shownPointToRaw(el, raw, node, off, clientX?){
  try {
    if (!node || !el.contains(node)) return null;
    const special = paperSpecialDomToRaw(el, raw, node, off, clientX);
    if (special.handled) return special.off;
    /* 最終整合校訂:多行區塊(程式碼/數學)顯式沿用 CP38 驗證過的首行定界路徑,
       不再依賴「token 落空 → null → 外層回退」的隱式鏈(styleRangesOf 對含換行
       raw 的行為未定義,顯式短路最穩)。表格已在點擊路由更上游分流,不會進到這裡。 */
    if (raw.includes('\n')){
      const vr0 = document.createRange(); vr0.selectNodeContents(el); vr0.setEnd(node, off);
      return visibleToRaw(raw, vr0.toString().length);
    }
    const host = node.nodeType === 1 ? node : node.parentElement;
    const tok = host && host.closest ? host.closest('[data-si],[data-mi]') : null;
    if (tok && el.contains(tok)){
      const isMath = tok.dataset.mi !== undefined;
      const idx = +(isMath ? tok.dataset.mi : tok.dataset.si);
      const ranges = isMath ? mathRangesOf(raw) : styleRangesOf(raw);
      const rr = ranges[idx];
      if (rr){
        const inside = document.createRange();
        inside.selectNodeContents(tok); inside.setEnd(node, off);
        const vis = inside.toString().length, total = tok.textContent.length;
        if (isMath){
          const b = paperMathInnerBounds(raw, rr);
          return b ? paperMathApproxRaw(tok, b.start, b.end, clientX) : ((vis * 2 >= total) ? rr.end : rr.start);
        }
        if (!isMath){
          const code=paperCodeTokenInfo(raw,rr);
          if(code){const q=paperCodeDomToRaw(tok,code,node,off);return q==null?(vis*2>=total?code.contentEnd:code.contentStart):q;}
          const b = paperStyleInnerBounds(raw, rr);
          if (b){
            const inner=raw.slice(b.start,b.end),bases=paperNestedTokenBases(raw,b,0,0,idx);
            const q=paperMappedDomToRaw(tok,inner,node,off,bases.si,bases.mi,clientX);
            if(q!=null)return b.start+q;
            return (vis * 2 >= total) ? b.end : b.start;
          }
        }
        return (vis * 2 >= total) ? rr.end : rr.start;
      }
    }
    const p = renderedPointToRaw(el, raw, node, off);
    if (p){
      if (p.off != null) return p.off;
      if (p.tok) return p.tok.start;
    }
    const vr = document.createRange(); vr.selectNodeContents(el); vr.setEnd(node, off);
    return visibleToRaw(raw, vr.toString().length);
  } catch(_){ return null; }
}
/* textarea raw 位移 → 壓縮後可見位移。plainSegVisMap 的權威方向是 visible→raw；
   這裡只在目前段落游標投影時，對有限可見長度找最接近的反向點，避免改動既有映射契約。 */
export function paperRawToVisible(map, rawOff){
  const want = Math.max(0, Number(rawOff) || 0);
  if (map && typeof map.toVisible === 'function') return map.toVisible(want);
  let best = 0, dist = Infinity;
  for (let v = 0; v <= map.total; v++){
    const d = Math.abs(map.toRaw(v) - want);
    if (d < dist){ best = v; dist = d; if (!d) break; }
  }
  return best;
}
export function paperTextPoint(nodes, vis){
  let remain = Math.max(0, Number(vis) || 0), last = null;
  for (const n of nodes){
    last = n;
    const len = n.data.length;
    if (remain <= len) return { node:n, off:remain };
    remain -= len;
  }
  return last ? { node:last, off:last.data.length } : null;
}
/* CP132.1：特殊渲染區塊的 raw↔DOM 投影。
   標題會隱藏 Markdown # 與手寫章節號；TW_THESIS 圖／表說會把粗體標籤和正文拆成
   grid 兩欄；程式碼與公式也不是一般 paragraph DOM。舊版仍以整段可見字數對 raw
   做單一換算，遇到這些「渲染文字不是 raw 的直接子序列」時只能退到區塊前緣。
   下列 descriptor 將真正送進 inlineMD／literal renderer 的 raw span 與對應 host 綁定，
   供點 A4 與頁面閃爍游標雙向共用；不改 blocks、selection 或 PDF 資料模型。 */
export function paperVisibleTextNodes(root, skipTokenRoots = []){
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())){
    if (!n.data.length) continue;
    if (skipTokenRoots.some(x => x && x.contains(n))) continue;
    const p = n.parentElement;
    if (p){
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (p.closest('.katex-mathml,annotation')) continue;
    }
    out.push(n);
  }
  return out;
}
export function paperLiteralRawToDomPoint(host, raw, rawOff){
  const nodes = paperVisibleTextNodes(host), total = nodes.reduce((a,n) => a + n.data.length, 0);
  if (total !== raw.length) return null;
  return paperTextPoint(nodes, Math.max(0, Math.min(raw.length, Number(rawOff) || 0)));
}
export function paperLiteralDomToRaw(host, raw, node, off){
  try {
    if (!host || !node || !host.contains(node)) return null;
    const all = document.createRange(), part = document.createRange();
    all.selectNodeContents(host); part.selectNodeContents(host); part.setEnd(node, off);
    if (all.toString().length !== raw.length) return null;
    return Math.max(0, Math.min(raw.length, part.toString().length));
  } catch(_){ return null; }
}
export function paperMathInnerBounds(raw, r){
  if (!r) return null;
  const x = raw.slice(r.start, r.end);
  if (x.startsWith('$$') && x.endsWith('$$') && x.length >= 4) return {start:r.start+2,end:r.end-2};
  if (x.startsWith('$') && x.endsWith('$') && x.length >= 2) return {start:r.start+1,end:r.end-1};
  if (x.startsWith('\\(') && x.endsWith('\\)') && x.length >= 4) return {start:r.start+2,end:r.end-2};
  return {start:r.start,end:r.end};
}
export function paperMathApproxPoint(tokEl, start, end, rawOff){
  const r = tokEl && tokEl.getBoundingClientRect();
  if (!r || !Number.isFinite(r.left) || r.width <= 0) return null;
  const span = Math.max(1, end - start), f = Math.max(0, Math.min(1, (rawOff - start) / span));
  return { peApprox:'math', peRect:{left:r.left + r.width*f, right:r.left + r.width*f,
    top:r.top, bottom:r.bottom, width:0, height:Math.max(10,r.height)} };
}
export function paperMathApproxRaw(tokEl, start, end, clientX){
  const r = tokEl && tokEl.getBoundingClientRect();
  if (!r || !Number.isFinite(r.left) || r.width <= 0) return start;
  const f = Math.max(0, Math.min(1, ((Number(clientX) || r.left) - r.left) / r.width));
  return Math.max(start, Math.min(end, Math.round(start + (end-start)*f)));
}
export function paperNestedTokenBases(raw,b,siBase=0,miBase=0,parentSi=-1){
  /* 1.3.2: style IDs are grouped by kind, so a label's child IDs need not
     be contiguous in its parent. Match source intervals before descending. */
  const sr=styleRangesOf(raw),mr=mathRangesOf(raw),inner=raw.slice(b.start,b.end);
  const map=(children,parents,base,skip=-1)=>{
    const indices=new Map();
    parents.forEach((x,k)=>{const key=x.start+':'+x.end;if(k!==skip&&!indices.has(key))indices.set(key,k);});
    return children.map(child=>{
      const j=indices.get((b.start+child.start)+':'+(b.start+child.end));
      return j==null?null:paperTokenDomIndex(base,j);
    });
  };
  return {si:map(styleRangesOf(inner),sr,siBase,parentSi),mi:map(mathRangesOf(inner),mr,miBase)};
}
export function paperTokenDomIndex(base,idx){
  if(Array.isArray(base))return Number.isInteger(base[idx])?base[idx]:null;
  return idx+(Number(base)||0);
}
export function paperMappedTopTokens(host, raw, siBase = 0, miBase = 0){
  const rs = [];
  styleRangesOf(raw).forEach((r, idx) => rs.push({start:r.start,end:r.end,attr:'si',idx,domIdx:paperTokenDomIndex(siBase,idx)}));
  mathRangesOf(raw).forEach((r, idx) => rs.push({start:r.start,end:r.end,attr:'mi',idx,domIdx:paperTokenDomIndex(miBase,idx)}));
  rs.sort((a,b) => a.start-b.start || b.end-a.end);
  const top = [];
  for (const r of rs){
    const last = top[top.length-1];
    if (last && r.start < last.end){ if (r.end > last.end) last.end = r.end; continue; }
    top.push({...r});
  }
  for (const t of top){
    if(t.domIdx==null)return [];
    let tn = host.querySelector('[data-' + t.attr + '="' + t.domIdx + '"]');
    if (!tn) return [];
    let p = tn.parentElement;
    while (p && p !== host){
      if (p.dataset && (p.dataset.si !== undefined || p.dataset.mi !== undefined || p.dataset.il !== undefined)) tn = p;
      p = p.parentElement;
    }
    if (!host.contains(tn)) return [];
    t.el = tn;
  }
  return top;
}
export function paperMappedPlainNodesBetween(host, top, prev, next){
  const out = [], w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())){
    if (!n.data.length || top.some(t => t.el && t.el.contains(n))) continue;
    if (prev && !(prev.el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (next && !(n.compareDocumentPosition(next.el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const p = n.parentElement;
    if (p){ const cs=getComputedStyle(p); if (cs.display==='none'||cs.visibility==='hidden'||p.closest('.katex-mathml,annotation')) continue; }
    out.push(n);
  }
  return out;
}
export function paperMappedRawToDomPoint(host, raw, rawOff, siBase = 0, miBase = 0, options = null){
  raw = String(raw ?? '');
  const want = Math.max(0, Math.min(raw.length, Number(rawOff) || 0));
  const top = paperMappedTopTokens(host, raw, siBase, miBase);
  let runStart = 0, prev = null;
  const pointInRun = (a,b,next) => {
    const seg=raw.slice(a,b), map=(options&&options.plainMap||plainSegVisMap)(seg), nodes=paperMappedPlainNodesBetween(host,top,prev,next);
    const total=nodes.reduce((n,x)=>n+x.data.length,0);
    if (map.total !== total) return null;
    return paperTextPoint(nodes,paperRawToVisible(map,want-a));
  };
  for (const t of top){
    if (want <= t.start){
      const p=pointInRun(runStart,t.start,t);
      return p || paperBoundaryPoint(t,false) || {node:host,off:0};
    }
    if (want < t.end){
      if (t.attr === 'mi'){
        const rr=mathRangesOf(raw)[t.idx], b=paperMathInnerBounds(raw,rr);
        if (b) return paperMathApproxPoint(t.el,b.start,b.end,want) || paperBoundaryPoint(t,want*2>=t.start+t.end);
      }
      const rr=styleRangesOf(raw)[t.idx],code=paperCodeTokenInfo(raw,rr),b=rr&&paperStyleInnerBounds(raw,rr);
      if(code)return paperCodeRawToDomPoint(t.el,code,want)||paperBoundaryPoint(t,want*2>=code.contentStart+code.contentEnd);
      if (b && want >= b.start && want <= b.end){
        const inner=raw.slice(b.start,b.end),bases=paperNestedTokenBases(raw,b,siBase,miBase,t.idx);
        const p=paperMappedRawToDomPoint(t.el,inner,want-b.start,bases.si,bases.mi,options);
        if(p)return p;
      }
      return paperBoundaryPoint(t,want*2>=t.start+t.end) || {node:host,off:0};
    }
    prev=t; runStart=t.end;
  }
  const p=pointInRun(runStart,raw.length,null);
  return p || (prev && paperBoundaryPoint(prev,true)) || {node:host,off:host.childNodes.length};
}
export function paperMappedDomToRaw(host, raw, node, off, siBase = 0, miBase = 0, clientX?, options = null){
  raw=String(raw ?? '');
  if (!node || !host.contains(node)) return null;
  const top=paperMappedTopTokens(host,raw,siBase,miBase);
  let prev=null,next=null;
  try {
    for (const t of top){
      const pn=t.el.parentNode, ci=Array.prototype.indexOf.call(pn.childNodes,t.el);
      if (node===pn && off===ci){ next=t; break; }
      if (node===pn && off===ci+1){ prev=t; continue; }
      if (t.el.contains(node)){
        const inside=document.createRange(); inside.selectNodeContents(t.el); inside.setEnd(node,off);
        const vis=inside.toString().length,total=t.el.textContent.length;
        if (t.attr==='mi'){
          const rr=mathRangesOf(raw)[t.idx], b=paperMathInnerBounds(raw,rr);
          return b ? paperMathApproxRaw(t.el,b.start,b.end,clientX) : (vis*2>=total?t.end:t.start);
        }
        const rr=styleRangesOf(raw)[t.idx],code=paperCodeTokenInfo(raw,rr),b=rr&&paperStyleInnerBounds(raw,rr);
        if(code){const q=paperCodeDomToRaw(t.el,code,node,off);return q==null?(vis*2>=total?code.contentEnd:code.contentStart):q;}
        if (b){
          const inner=raw.slice(b.start,b.end),bases=paperNestedTokenBases(raw,b,siBase,miBase,t.idx);
          const q=paperMappedDomToRaw(t.el,inner,node,off,bases.si,bases.mi,clientX,options);
          if(q!=null)return b.start+q;
          return vis*2>=total ? b.end : b.start;
        }
        return vis*2>=total ? t.end : t.start;
      }
      const tr=document.createRange(); tr.selectNode(t.el); const cmp=tr.comparePoint(node,off);
      if (cmp>0) prev=t; else if (cmp<0){ next=t; break; }
    }
  } catch(_){ return null; }
  const runStart=prev?prev.end:0, runEnd=next?next.start:raw.length;
  if (runStart>runEnd) return null;
  const rg=document.createRange(),mr=document.createRange();
  try {
    if (prev){rg.setStartAfter(prev.el);mr.setStartAfter(prev.el);}
    else {rg.setStart(host,0);mr.setStart(host,0);}
    if (next) rg.setEndBefore(next.el); else rg.setEnd(host,host.childNodes.length);
    mr.setEnd(node,off);
  } catch(_){return null;}
  const seg=raw.slice(runStart,runEnd),map=(options&&options.plainMap||plainSegVisMap)(seg),vis=mr.toString().length;
  const rel=(map.total===rg.toString().length)?map.toRaw(vis):Math.min(seg.length,Math.max(0,vis));
  return runStart+rel;
}
// 用第二個擷取群組的實際起訖位置，避免把結尾的「 ##」算成前綴。
const headingBounds = new RegExp(RE.h.source, 'd');
export function paperHeadingProjection(raw){
  raw=String(raw ?? '');
  const m=raw.match(headingBounds), lvl=m ? m[1].length : markdownSetextLevel(raw);
  if (!lvl) return null;
  const [bodyStart, end] = m ? m.indices[2] : [0, raw.indexOf('\n')];
  let txt=raw.slice(bodyStart,end), removed=0;
  const isFM=isTwThesisTheme()&&lvl===1&&/^\s*(中文摘要|英文摘要|Chinese Abstract(?:\s*\(Optional\))?|摘要|Abstract|誌\s*謝|致\s*謝|Acknowledge?ments?|目錄|Contents|Table of Contents|參考文獻|參考書目|References?|Bibliography)\s*$/i.test(txt.trim());
  const strip = re => { const before=txt; txt=txt.replace(re,''); removed += before.length-txt.length; };
  if (isTwThesisTheme()&&!isFM){
    if (lvl===1){
      strip(/^\s*(第\s*[〇零一二三四五六七八九十百千\d]+\s*章|Chapter\s+[\dIVXLC]+)\s*[：:：.．、,，\s　]*/i);
      const loneAppendix=isTwThesis2Theme()&&/^\s*(附錄|Appendix)\s*$/i.test(txt);
      if (!loneAppendix) strip(/^\s*(附錄|Appendix)\s*[A-Za-z]?\s*[：:：.．、,，\s　]*/i);
    }
    strip(/^\s*(\d+(\.\d+)*|[A-Za-z]\.\d+(\.\d+)*)\s*[：:.．、\s　]*/);
  }
  return {lvl,start:bodyStart+removed,end,text:txt};
}
export function paperCaptionProjection(raw){
  raw=String(raw ?? '');
  const m=raw.match(/^(\s*\*\*\s*(圖|表|Figure|Table)\s*([0-9A-Za-z]+(?:[.\-][0-9A-Za-z]+)*)\s*[：:]\s*\*\*)(\s*)([\s\S]*)$/);
  if (!m) return null;
  const open=raw.indexOf('**')+2, close=m[1].lastIndexOf('**');
  let ls=open,le=close; while(ls<le&&/\s/.test(raw[ls]))ls++; while(le>ls&&/\s/.test(raw[le-1]))le--;
  return {labelStart:ls,labelEnd:le,bodyStart:m[1].length+m[4].length,bodyEnd:raw.length};
}
export function paperFenceProjection(raw, type){
  raw=String(raw ?? '');
  if (type==='code'){
    if (markdownIsIndentedCode(raw)) {
      // 和 block-render 相同，每行各去掉一次縮排。記住每一行的原稿與畫面起點。
      let source = 0, visible = 0;
      const lines = raw.split('\n').map(line => {
        const text = line.replace(/^(?: {4}| {0,3}\t)/, '');
        const row = { text, start: source + line.length - text.length, visible };
        source += line.length + 1; visible += text.length + 1;
        return row;
      });
      const toRaw = (at: number) => {
        const row = lines.findLast(line => line.visible <= at);
        return row.start + at - row.visible;
      };
      const toVisible = (at: number) => {
        const row = lines.findLast(line => line.start <= at);
        return row.visible + Math.min(row.text.length + 1, at - row.start);
      };
      return { start: lines[0].start, end: raw.length, text: lines.map(line => line.text).join('\n'), toRaw, toVisible };
    }
    const first=raw.indexOf('\n'), last=raw.lastIndexOf('\n');
    const start=first<0?raw.length:first+1;
    const tail=last>=0?raw.slice(last+1):'';
    const end=last>=0&&RE.fence.test(tail)?last:raw.length;
    return {start,end};
  }
  if (type==='math'){
    const om=raw.match(/^\s*(\$\$|\\\[)/); if(!om)return null;
    let start=om[0].length,end=raw.length;
    const cm=raw.match(/(\$\$|\\\])\s*$/); if(cm)end=cm.index;
    while(start<end&&/\s/.test(raw[start]))start++;
    while(end>start&&/\s/.test(raw[end-1]))end--;
    return {start,end};
  }
  return null;
}
export function paperSpecialRawToDomPoint(el,raw,rawOff){
  const hp=paperHeadingProjection(raw),h=el.querySelector(':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6');
  if (hp&&h){ const o=Math.max(hp.start,Math.min(hp.end,Number(rawOff)||0)); return {handled:true,point:paperMappedRawToDomPoint(h,raw.slice(hp.start,hp.end),o-hp.start)}; }
  const cp=paperCaptionProjection(raw),cap=el.querySelector(':scope > p.twthesis-cap');
  if(cp&&cap){
    const o=Math.max(0,Math.min(raw.length,Number(rawOff)||0)),num=cap.querySelector('.twthesis-capnum'),txt=cap.querySelector('.twthesis-captext');
    if(o>=cp.bodyStart&&txt) return {handled:true,point:paperMappedRawToDomPoint(txt,raw.slice(cp.bodyStart,cp.bodyEnd),o-cp.bodyStart,1,0)};
    if(num){ const rr=raw.slice(cp.labelStart,cp.labelEnd),rel=Math.max(0,Math.min(rr.length,o-cp.labelStart)); return {handled:true,point:paperLiteralRawToDomPoint(num,rr,rel)||{node:num,off:0}}; }
    return {handled:true,point:{node:cap,off:0}};
  }
  const type=blockType(raw),fp=paperFenceProjection(raw,type);
  if(type==='code'&&fp){ const host=el.querySelector(':scope > pre.md-pre code'); if(host){const o=Math.max(fp.start,Math.min(fp.end,Number(rawOff)||0));return{handled:true,point:paperLiteralRawToDomPoint(host,fp.text ?? raw.slice(fp.start,fp.end),fp.toVisible ? fp.toVisible(o) : o-fp.start)};} }
  if(type==='math'&&fp){ const host=el.querySelector(':scope > .md-math-block .mjx,:scope > .md-math-block'); if(host){const o=Math.max(fp.start,Math.min(fp.end,Number(rawOff)||0));return{handled:true,point:paperMathApproxPoint(host,fp.start,fp.end,o)};} }
  return {handled:false,point:null};
}
export function paperSpecialDomToRaw(el,raw,node,off,clientX){
  const hp=paperHeadingProjection(raw),h=el.querySelector(':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6');
  if(hp&&h&&h.contains(node)){const q=paperMappedDomToRaw(h,raw.slice(hp.start,hp.end),node,off,0,0,clientX);return{handled:true,off:q==null?hp.start:hp.start+q};}
  const cp=paperCaptionProjection(raw),cap=el.querySelector(':scope > p.twthesis-cap');
  if(cp&&cap){
    const num=cap.querySelector('.twthesis-capnum'),txt=cap.querySelector('.twthesis-captext');
    if(txt&&txt.contains(node)){const q=paperMappedDomToRaw(txt,raw.slice(cp.bodyStart,cp.bodyEnd),node,off,1,0,clientX);return{handled:true,off:q==null?cp.bodyStart:cp.bodyStart+q};}
    if(num&&num.contains(node)){const rr=raw.slice(cp.labelStart,cp.labelEnd),q=paperLiteralDomToRaw(num,rr,node,off);return{handled:true,off:cp.labelStart+(q==null?0:q)};}
    return {handled:true,off:cp.bodyStart};
  }
  const type=blockType(raw),fp=paperFenceProjection(raw,type);
  if(type==='meta'){   // 文件設定：畫面上只有兩條 --- 之間的內容
    const host=el.querySelector(':scope > pre code'),start=raw.indexOf('\n')+1,end=Math.max(start,raw.lastIndexOf('\n'));
    return{handled:true,off:Math.min(end,start+(host&&host.contains(node)?paperLiteralDomToRaw(host,raw.slice(start,end),node,off)??0:0))};
  }
  if(type==='code'&&fp){const host=el.querySelector(':scope > pre.md-pre code');if(host&&host.contains(node)){const q=paperLiteralDomToRaw(host,fp.text ?? raw.slice(fp.start,fp.end),node,off) ?? 0;return{handled:true,off:fp.toRaw ? fp.toRaw(q) : fp.start+q};}}
  if(type==='math'&&fp){const host=el.querySelector(':scope > .md-math-block .mjx,:scope > .md-math-block');if(host&&host.contains(node))return{handled:true,off:paperMathApproxRaw(host,fp.start,fp.end,clientX)};}
  return {handled:false,off:null};
}
export function paperTopRenderTokens(el, raw){
  const rs = [];
  styleRangesOf(raw).forEach((r, idx) => rs.push({ start:r.start, end:r.end, attr:'si', idx }));
  mathRangesOf(raw).forEach((r, idx) => rs.push({ start:r.start, end:r.end, attr:'mi', idx }));
  rs.sort((a,b) => a.start - b.start || b.end - a.end);
  const top = [];
  for (const r of rs){
    const last = top[top.length - 1];
    if (last && r.start < last.end){ if (r.end > last.end) last.end = r.end; continue; }
    top.push({ start:r.start, end:r.end, attr:r.attr, idx:r.idx });
  }
  for (const t of top){
    let tn = el.querySelector('[data-' + t.attr + '="' + t.idx + '"]');
    if (!tn) return [];
    let p = tn.parentElement;
    while (p && p !== el){
      if (p.dataset && (p.dataset.si !== undefined || p.dataset.mi !== undefined || p.dataset.il !== undefined)) tn = p;
      p = p.parentElement;
    }
    if (!el.contains(tn)) return [];
    t.el = tn;
  }
  return top;
}
export function paperBoundaryPoint(tok, after){
  if (!tok || !tok.el || !tok.el.parentNode) return null;
  const p = tok.el.parentNode, i = Array.prototype.indexOf.call(p.childNodes, tok.el);
  return { node:p, off:i + (after ? 1 : 0) };
}
export function paperPlainNodesBetween(el, top, prev, next){
  const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())){
    if (!n.data.length) continue;
    if (top.some(t => t.el && t.el.contains(n))) continue;
    if (prev && !(prev.el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (next && !(n.compareDocumentPosition(next.el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const p = n.parentElement;
    if (p){
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    }
    out.push(n);
  }
  return out;
}
/* raw 插入點 → 渲染 DOM 插入點。Markdown 定界符、圖片與公式沒有可見字元時，
   依前後半吸附 token 邊界；普通文字與粗／斜／連結內文則逐字映射。 */
export function paperRawToDomPoint(el, raw, rawOff){
  const sourceIndex=typeof editor!=='undefined'&&editor.children?Array.prototype.indexOf.call(editor.children,el):-1;
  if(sourceIndex>=0&&raw===String(blocks[sourceIndex]??'')){
    const bound=typeof paragraphBindingCall==='function'?paragraphBindingCall('sourceToPoint',sourceIndex,rawOff):null;
    if(bound&&bound.handled)return bound.stale||!bound.point?null:bound.point;
  }
  const marks = hiddenLinkMarks(el, raw);
  if (!marks) return shownRawToDomPoint(el, raw, rawOff);
  let at = Number(rawOff) || 0;
  for (const h of [...marks.hidden].reverse()) if (at > h.from) at -= Math.min(at, h.to) - h.from;
  return shownRawToDomPoint(el, marks.shown, at);
}
function shownRawToDomPoint(el, raw, rawOff){
  raw = String(raw ?? '');
  const special = paperSpecialRawToDomPoint(el, raw, rawOff);
  if (special.handled) return special.point;
  const want = Math.max(0, Math.min(raw.length, Number(rawOff) || 0));
  const top = paperTopRenderTokens(el, raw);
  const pm = raw.match(/^(#{1,6}\s+|>\s?|\s*[-*+]\s+(?:\[[ xX]\]\s+)?|\s*\d+\.\s+)/);
  let runStart = pm ? pm[0].length : 0, prev = null;
  const pointInRun = (a,b,next) => {
    const seg = raw.slice(a,b), map = plainSegVisMap(seg);
    const nodes = paperPlainNodesBetween(el, top, prev, next);
    const total = nodes.reduce((n,x) => n + x.data.length, 0);
    if (map.total !== total) return null;
    return paperTextPoint(nodes, paperRawToVisible(map, want - a));
  };
  if (want < runStart){
    if (top[0]) return paperBoundaryPoint(top[0], false);
    const nodes = paperPlainNodesBetween(el, top, null, null);
    return paperTextPoint(nodes, 0) || { node:el, off:0 };
  }
  for (const t of top){
    if (want <= t.start){
      const p = pointInRun(runStart, t.start, t);
      return p || paperBoundaryPoint(t, false) || { node:el, off:0 };
    }
    if (want < t.end){
      if (t.attr === 'mi'){
        const rr = mathRangesOf(raw)[t.idx], b = paperMathInnerBounds(raw, rr);
        if (b) return paperMathApproxPoint(t.el, b.start, b.end, want) || paperBoundaryPoint(t, want * 2 >= t.start + t.end);
      }
      if (t.attr === 'si'){
        const rr=styleRangesOf(raw)[t.idx],code=paperCodeTokenInfo(raw,rr),b=rr&&paperStyleInnerBounds(raw,rr);
        if(code)return paperCodeRawToDomPoint(t.el,code,want)||paperBoundaryPoint(t,want*2>=code.contentStart+code.contentEnd);
        if (b && want >= b.start && want <= b.end){
          const inner=raw.slice(b.start,b.end),bases=paperNestedTokenBases(raw,b,0,0,t.idx);
          const p=paperMappedRawToDomPoint(t.el,inner,want-b.start,bases.si,bases.mi);
          if(p)return p;
        }
      }
      return paperBoundaryPoint(t, want * 2 >= t.start + t.end) || { node:el, off:0 };
    }
    prev = t; runStart = t.end;
  }
  const p = pointInRun(runStart, raw.length, null);
  return p || (prev && paperBoundaryPoint(prev, true)) || { node:el, off:el.childNodes.length };
}
export function paperClientPoint(x,y){
  if (document.caretPositionFromPoint){
    const p = document.caretPositionFromPoint(x,y);
    if (p) return { node:p.offsetNode, off:p.offset };
  }
  if (document.caretRangeFromPoint){
    const r = document.caretRangeFromPoint(x,y);
    if (r) return { node:r.startContainer, off:r.startOffset };
  }
  return null;
}
