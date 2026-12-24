import { escapeHtml } from '../core/settings-rules.ts';
import { splitTableRow, tableLayoutParts } from './table-syntax.ts';

/* ---------- §2c 程式碼語法上色(輕量 tokenizer,規格 §8) ---------- */
/* 三類引擎:generic(關鍵字表驅動)、html、css;輸出已 escape 的 HTML。
   未知語言 → 純文字降級。高亮只在渲染態套用;啟用態為等寬原始碼(既有行為)。 */
export const HL_KW = {
  javascript:'break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof interface let new of return static super switch this throw try typeof var void while with yield async await enum implements type as from null true false undefined NaN Infinity',
  python:'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls',
  clike:'auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false final float for friend goto if inline int long namespace new nullptr operator override private protected public return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while NULL size_t string',
  java:'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record sealed when data fun val is object companion',
  go:'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil string int int64 float64 bool byte error make new len cap append',
  rust:'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while Some None Ok Err String Vec Box',
  swift:'as break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate final for func guard if import in init inout internal is lazy let nil open operator override private protocol public repeat required return self static struct subscript super switch throw throws true try typealias var weak where while some any',
  sql:'select from where insert into values update set delete create table drop alter add primary key foreign references not null unique index view join inner left right outer full on as and or in is between like limit offset order by group having distinct union all case when then else end count sum avg min max exists cascade constraint default begin commit rollback',
  bash:'if then else elif fi for while until do done case esac function in echo exit return local export readonly declare source break continue true false shift unset trap set eval sudo cd rm cp mv mkdir cat grep sed awk curl git npm node python pip',
  json:'true false null',
  yaml:'true false null yes no on off',
  latex:'',
};
export const HL_ALIAS = {
  js:'javascript', jsx:'javascript', ts:'javascript', tsx:'javascript', mjs:'javascript', cjs:'javascript', node:'javascript', typescript:'javascript',
  py:'python', python3:'python',
  c:'clike', h:'clike', cpp:'clike', hpp:'clike', cc:'clike', cxx:'clike', 'c++':'clike', cs:'clike', csharp:'clike', objc:'clike', php:'clike',
  kt:'java', kotlin:'java', scala:'java',
  golang:'go', rs:'rust',
  sh:'bash', zsh:'bash', shell:'bash', console:'bash', terminal:'bash', makefile:'bash',
  mysql:'sql', postgres:'sql', postgresql:'sql', sqlite:'sql',
  htm:'html', xml:'html', svg:'html', vue:'html', jsp:'html',
  scss:'css', less:'css', sass:'css',
  yml:'yaml', jsonc:'json', json5:'json',
  tex:'latex',
};
export function hlLangOf(lang){
  const l = String(lang || '').toLowerCase().trim();
  if (!l) return null;
  if (HL_KW[l] !== undefined || l === 'html' || l === 'css') return l;
  return HL_ALIAS[l] || null;
}

export function highlight(code, lang){
  const L = hlLangOf(lang);
  if (!code) return '';
  if (!L) return escapeHtml(code);
  if (L === 'html') return hlHTML(code);
  if (L === 'css')  return hlCSS(code);
  return hlGeneric(code, L);
}

export function hlGeneric(code, L){
  const kw = new Set(HL_KW[L].split(' ').filter(Boolean));
  const py = L === 'python', sh = L === 'bash', tex = L === 'latex',
        sql = L === 'sql', yml = L === 'yaml';
  let out = '', i = 0;
  const n = code.length;
  const push = (cls, txt) => { out += cls ? `<span class="tok-${cls}">${escapeHtml(txt)}</span>` : escapeHtml(txt); };
  const lineCmt = tex ? '%' : (py || sh || yml) ? '#' : (sql ? '--' : '//');
  while (i < n){
    const c = code[i], c2 = code.slice(i, i + 2), c3 = code.slice(i, i + 3);
    // 區塊註解
    if (!py && !sh && !tex && !yml && (c2 === '/*' || (sql && c2 === '/*'))){
      const j = code.indexOf('*/', i + 2);
      const end = j < 0 ? n : j + 2;
      push('com', code.slice(i, end)); i = end; continue;
    }
    if (py && (c3 === '"""' || c3 === "'''")){
      const j = code.indexOf(c3, i + 3);
      const end = j < 0 ? n : j + 3;
      push('str', code.slice(i, end)); i = end; continue;
    }
    // 行註解
    if (code.startsWith(lineCmt, i)){
      let j = code.indexOf('\n', i); if (j < 0) j = n;
      push('com', code.slice(i, j)); i = j; continue;
    }
    // 字串
    if (c === '"' || c === "'" || (c === '`' && !tex)){
      let j = i + 1;
      while (j < n && code[j] !== c){
        if (code[j] === '\\') j++;
        if (c !== '`' && code[j] === '\n') break;           // 單行字串跨行即中止
        j++;
      }
      const end = Math.min(n, j + (code[j] === c ? 1 : 0));
      push('str', code.slice(i, end)); i = end; continue;
    }
    // shell 變數 / LaTeX 指令
    if (sh && c === '$'){
      const m = code.slice(i).match(/^\$(\{[^}\n]*\}|[A-Za-z_]\w*|[0-9@#?*!$])/);
      if (m){ push('var', m[0]); i += m[0].length; continue; }
    }
    if (tex && c === '\\'){
      const m = code.slice(i).match(/^\\([a-zA-Z]+\*?|.)/);
      if (m){ push('kw', m[0]); i += m[0].length; continue; }
    }
    // 數字
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))){
      /* CP88:小數可以從 .5 開始；檔名如 0.9.75.html 也不得讓 highlighter 因 null match 中斷整份文件。 */
      const m = code.slice(i).match(/^(0[xXbBoO][\da-fA-F_]+|\d[\d_]*(\.[\d_]+)?([eE][+-]?\d+)?|\.[\d_]+([eE][+-]?\d+)?)[a-zA-Z]*/);
      if (m){ push('num', m[0]); i += m[0].length; continue; }
    }
    // 識別字 / 關鍵字 / 函式
    if (/[A-Za-z_$]/.test(c)){
      const m = code.slice(i).match(/^[A-Za-z_$][\w$]*/);
      const w = m[0];
      const isKw = sql ? kw.has(w.toLowerCase()) : kw.has(w);
      if (isKw) push('kw', w);
      else if (/^\s*\(/.test(code.slice(i + w.length))) push('fn', w);
      else if (yml && /^\s*:/.test(code.slice(i + w.length))) push('attr', w);
      else push('', w);
      i += w.length; continue;
    }
    // 其他字元(標點、空白)原樣輸出
    let j = i + 1;
    while (j < n && !/[A-Za-z0-9_$"'`\\%#\/.-]/.test(code[j]) && code[j] !== '$') j++;
    push('', code.slice(i, j)); i = j;
  }
  return out;
}

export function hlHTML(code){
  let out = '', i = 0;
  const n = code.length;
  const push = (cls, txt) => { out += cls ? `<span class="tok-${cls}">${escapeHtml(txt)}</span>` : escapeHtml(txt); };
  while (i < n){
    if (code.startsWith('<!--', i)){
      let j = code.indexOf('-->', i); j = j < 0 ? n : j + 3;
      push('com', code.slice(i, j)); i = j; continue;
    }
    if (code[i] === '<'){
      const m = code.slice(i).match(/^<\/?[a-zA-Z][\w:-]*/);
      if (m){
        push('tag', m[0]); i += m[0].length;
        // 屬性區
        while (i < n && code[i] !== '>'){
          const am = code.slice(i).match(/^\s*([a-zA-Z_:][\w:.-]*)/);
          if (am){
            push('', am[0].slice(0, am[0].length - am[1].length));
            push('attr', am[1]); i += am[0].length;
            const vm = code.slice(i).match(/^\s*=\s*("[^"]*"?|'[^']*'?|[^\s>]+)/);
            if (vm){
              const eq = vm[0].slice(0, vm[0].length - vm[1].length);
              push('', eq); push('str', vm[1]); i += vm[0].length;
            }
          } else { push('', code[i]); i++; }
        }
        if (code[i] === '>'){ push('tag', '>'); i++; }
        continue;
      }
    }
    let j = code.indexOf('<', i + 1);
    if (j < 0) j = n;
    push('', code.slice(i, j)); i = j;
  }
  return out;
}

export function hlCSS(code){
  let out = '', i = 0, inBlock = false;
  const n = code.length;
  const push = (cls, txt) => { out += cls ? `<span class="tok-${cls}">${escapeHtml(txt)}</span>` : escapeHtml(txt); };
  while (i < n){
    const c = code[i];
    if (code.startsWith('/*', i)){
      let j = code.indexOf('*/', i + 2); j = j < 0 ? n : j + 2;
      push('com', code.slice(i, j)); i = j; continue;
    }
    if (c === '"' || c === "'"){
      let j = i + 1;
      while (j < n && code[j] !== c){ if (code[j] === '\\') j++; j++; }
      push('str', code.slice(i, Math.min(n, j + 1))); i = Math.min(n, j + 1); continue;
    }
    if (c === '{'){ inBlock = true; push('', c); i++; continue; }
    if (c === '}'){ inBlock = false; push('', c); i++; continue; }
    if (c === '@'){
      const m = code.slice(i).match(/^@[\w-]+/);
      push('kw', m ? m[0] : c); i += m ? m[0].length : 1; continue;
    }
    if (c === '#' && /[\da-fA-F]/.test(code[i + 1] || '')){
      const m = code.slice(i).match(/^#[\da-fA-F]{3,8}/);
      if (m){ push('num', m[0]); i += m[0].length; continue; }
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))){
      const m = code.slice(i).match(/^[\d.]+[a-z%]*/);
      push('num', m[0]); i += m[0].length; continue;
    }
    if (/[A-Za-z-]/.test(c)){
      const m = code.slice(i).match(/^-?[A-Za-z][\w-]*/);
      const w = m[0];
      if (inBlock && /^\s*:/.test(code.slice(i + w.length))) push('prop', w);
      else if (!inBlock) push('tag', w);
      else if (w === 'important') push('kw', w);
      else push('', w);
      i += w.length; continue;
    }
    push('', c); i++;
  }
  return out;
}

/* 行首語法判定 — CP162B1 起使用統一的 Markdown 區塊語法；CP162B2A 保持此 grammar。
   語法涵蓋：標題、有序清單、圍欄與縮排程式碼、
   D/R/P、O/I、H/U/j、BLOCK_OPEN_REG 與 list／blockquote container lifecycle。 */
export const RE = {
  /* Loose 模式允許 #Heading；尾端 closing hashes 只在前方有空白時移除。 */
  h:      /^[ \t]*(#{1,6})(?:[ \t]+|(?=[^#\s]))([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/,
  quote:  /^>\s?(.*)$/,
  task:   /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/,
  ul:     /^(\s*)[-*+]\s+(.*)$/,
  /* Markdown h.ol / m.ol / g.ol：`.` 與 `)` 都是合法 ordered marker。 */
  ol:     /^(\s*)(\d+)([.)])\s+(.*)$/,
  hr:     /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/,
  fence:  /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*$/,
  table:  /\|/
};
export const SETEXT_RE = /^ *(=|-){2,}[\s\u00A0]*$/;
export const TOC_RE = /^\s*(?:\[toc\]|\{:toc\}|\[\[_TOC_\]\])\s*$/i;
export const DEF_LINK_RE = /^\s*\[([^\]]+)\]:(\s*<?)([^\s>]+)(>?)((\s+)(["'(])([^\n]*)(["')]))?\s*$/;
export const INDENTED_CODE_OPEN_RE = /^( {4}|(?: {0,3}\t))(?:\s*\S.*)$/;
export const INDENTED_CODE_PREFIX_RE = /^( {4}|(?: {0,3}\t))/;
/** 單獨一行、縮排四格以上的「- 項目」，是切段時認出來的深層清單項目（block-split.ts）；真正的縮排程式碼會連成一塊。 */
export function markdownNestedItem(raw: string): boolean { return /^[ \t]*(?:[-+*]|\d+[.)])[ \t][^\n]*$/.test(raw); }
export const MD_HTML_BLOCK_TAGS = new Set(('address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul').split(/\s+/));
export const MD_HTML_BLOCK_VOID_TAGS = new Set(('area base basefont bgsound br col embed hr img input keygen link meta param source track wbr').split(/\s+/));

export function markdownFenceOpen(line){
  const m=String(line).match(RE.fence);
  return m?{run:m[1],char:m[1][0],length:m[1].length,lang:m[2]||''}:null;
}
export function markdownFenceClose(line,open){
  if(!open)return false;
  const esc=open.char==='`'?'`':'~';
  return new RegExp('^ {0,3}'+esc+'{'+open.length+',}[ \\t]*$').test(String(line));
}
export function markdownTableDelimiter(line){
  if(!/^[\s:|-]*$/.test(line)||!String(line).includes('|'))return null; // 其他字元都不可能組成分隔列
  const cells=splitTableRow(line);
  return cells.length>1&&cells.every(c=>/^:?-+:?$/.test(String(c).trim()))?cells:null;
}
export function markdownTableCandidateAllowed(line){
  const raw=String(line);
  if(INDENTED_CODE_OPEN_RE.test(raw)||markdownHtmlBlockOpen(raw))return false;
  if(/^\s*(?:[-+*]|\d+[.)])\s+/.test(raw)||/^\s*>/.test(raw)||/^\s*#{1,6}/.test(raw)||/^\s*```/.test(raw)||/^\s*---\s*$/.test(raw))return false;
  return true;
}
export function markdownTableStart(lines,i){
  if(i+1>=lines.length)return null;
  const align=markdownTableDelimiter(lines[i+1]);if(!align||!markdownTableCandidateAllowed(lines[i]))return null;
  const head=splitTableRow(lines[i]);
  if(head.length!==align.length||head.length<2)return null;
  return {head,align};
}
export function markdownTableRow(line){
  const raw=String(line);
  if(!raw.trim()||!markdownTableCandidateAllowed(raw)||markdownFenceOpen(raw))return false;
  /* Keep a one-cell row such as | x | in its existing table. Wrapping the
     probe in outer pipes prevents splitTableRow from discarding the row's
     own outer separators; code/math/escaped pipes still remain literal. */
  return splitTableRow('|'+raw+'|').length>1;
}
export function markdownHtmlBlockOpen(line){
  const m=String(line).match(/^\s{0,3}<([A-Za-z][A-Za-z0-9-]*)(?=\s|\/?>)/);
  if(!m)return null;
  const tag=m[1].toLowerCase();
  return MD_HTML_BLOCK_TAGS.has(tag)?{tag}:null;
}
export function markdownHtmlTagDelta(line,tag){
  const rx=new RegExp('<\\/?'+tag+'(?=\\s|/?>)[^>]*>','ig');let m,depth=0;
  while((m=rx.exec(String(line)))){
    const token=m[0];
    if(/^<\//.test(token))depth--;
    else if(!/\/>$/.test(token)&&!MD_HTML_BLOCK_VOID_TAGS.has(tag))depth++;
  }
  return depth;
}
export function markdownSetextLevel(raw){
  const lines=String(raw).split('\n');
  if(lines.length!==2||!lines[0].trim())return 0;
  const m=lines[1].match(SETEXT_RE);return m?(m[1]==='='?1:2):0;
}
export function markdownIsFrontMatter(raw){
  const lines=String(raw).split('\n');
  return lines.length>=3&&/^\s*---\s*$/.test(lines[0])&&/^\s*(?:---|\.\.\.)\s*$/.test(lines[lines.length-1]);
}
export function markdownIsHtmlBlock(raw){return !!markdownHtmlBlockOpen(String(raw).split('\n')[0]);}
export function markdownIsIndentedCode(raw){
  const lines=String(raw).split('\n');return !!lines.length&&INDENTED_CODE_OPEN_RE.test(lines[0]);
}

export function markdownTableHasOuterPipes(raw){
  const body=tableLayoutParts(String(raw)).body;
  const line=body.split('\n').find(x=>x.trim())||'';
  return /^\s*\|/.test(line)&&/\|\s*$/.test(line);
}
