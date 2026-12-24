import {
  DEF_LINK_RE,
  INDENTED_CODE_OPEN_RE,
  markdownNestedItem,
  RE,
  TOC_RE,
  markdownFenceOpen,
  markdownHtmlBlockOpen,
  markdownIsFrontMatter,
  markdownIsHtmlBlock,
  markdownIsIndentedCode,
  markdownSetextLevel,
  markdownTableStart,
} from './code-highlight.ts';
import { Markdown } from './engine.ts';
import { markdownSoloImage } from './inline-render.ts';
import { isMathBlockCloseLine, mathSourceParts } from './math-render.ts';
import { tableLayoutParts } from './table-syntax.ts';

/* CP91/CP92:段落級首行縮排語意。一般段落把 marker 放在行首；
   引言則採標準 Markdown 相容形式「> <!-- noindent -->文字」，marker 位於 quote prefix 後。
   CP92 同時接受早期未交付測試稿的「<!-- noindent -->> 文字」，讀取後仍可無損還原。 */
export const NOINDENT_MARK = '<!-- noindent -->';
export const NOINDENT_RE = /^<!--\s*noindent\s*-->[ \t]*/i;
export const NOINDENT_QUOTE_RE = /^(>\s?)<!--\s*noindent\s*-->[ \t]*/i;
export function noIndentParts(src){
  const raw = String(src == null ? '' : src);
  const qm = raw.match(NOINDENT_QUOTE_RE);
  if (qm){
    const markerStart = qm[1].length;
    const markerLength = qm[0].length - markerStart;
    return {
      on:true, raw,
      body:raw.slice(0, markerStart) + raw.slice(markerStart + markerLength),
      prefix:qm[0].slice(markerStart), markerStart, markerLength, kind:'quote'
    };
  }
  const m = raw.match(NOINDENT_RE);
  if (m){
    return {
      on:true, raw, body:raw.slice(m[0].length), prefix:m[0],
      markerStart:0, markerLength:m[0].length, kind:'leading'
    };
  }
  return { on:false, raw, body:raw, prefix:'', markerStart:-1, markerLength:0, kind:'' };
}
export function noIndentRawToBody(parts, off){
  const p = parts || noIndentParts('');
  const n = Math.max(0, Math.min(Number(off) || 0, p.raw.length));
  if (!p.on) return n;
  const z = p.markerStart + p.markerLength;
  if (n < p.markerStart) return n;
  if (n <= z) return p.markerStart;
  return n - p.markerLength;
}
export function noIndentBodyToRaw(parts, off){
  const p = parts || noIndentParts('');
  const n = Math.max(0, Math.min(Number(off) || 0, p.body.length));
  if (!p.on) return n;
  return n < p.markerStart ? n : n + p.markerLength;
}
export function noIndentToggleRaw(src){
  const p = noIndentParts(src);
  if (p.on) return p.body;
  const qm = p.raw.match(/^(>\s?)/);
  return qm ? qm[1] + NOINDENT_MARK + p.raw.slice(qm[1].length)
            : NOINDENT_MARK + p.raw;
}
export function noIndentable(src){
  const body = noIndentParts(src).body;
  const kind = Markdown.blockType(body);
  if (!body.trim() || (kind !== 'p' && kind !== 'quote')) return false;
  /* CP92:引用區塊仍包含真正的 p.md-p；適用性檢查要看 > 後的內文，
     不能因外層 blockType 是 quote 就拒絕，也不能因此放行引用中的圖片等非文字內容。 */
  const prose = kind === 'quote' ? ((body.match(RE.quote) || [])[1] || '') : body;
  if (!prose.trim() || (kind === 'quote' && Markdown.blockType(prose) !== 'p')) return false;
  if (/^\s*\[\^[A-Za-z0-9_.\-\u4e00-\u9fff]+\]:/.test(prose)) return false;      // footnote definition
  if (/^\s*\[\d{1,3}\]\s+/.test(prose)) return false;                              // TW_THESIS reference entry
  if (/^\s*\*\*(?:圖|表|Figure|Table)\s+[^*]+\*\*/i.test(prose)) return false;    // TW_THESIS caption
  if (/^\s*\*\*(?:關鍵字|Keywords?)\s*[：:]/i.test(prose)) return false;             // abstract keywords
  if (markdownSoloImage(prose) || /^\s*<img\s[^>]*>\s*$/i.test(prose)) return false;
  if (/^\s*<(?:div|figure|table|pre|blockquote|details|hr)\b/i.test(prose)) return false;
  return true;
}

export function blockTypeBase(src){
  const raw=String(src==null?'':src),lines=raw.split('\n'),first=lines[0]||'';
  const nested=markdownNestedItem(raw);
  if(!nested&&INDENTED_CODE_OPEN_RE.test(first))return 'code';
  if(raw.includes('\n')){
    if(markdownIsFrontMatter(raw))return 'meta';
    if(markdownFenceOpen(first)||markdownIsIndentedCode(raw))return 'code';
    if(/^\s*\$\$/.test(first))return mathSourceParts(raw,'block').closed&&isMathBlockCloseLine(lines[lines.length-1])?'math':'p';
    if(/^\s*\\\[\s*$/.test(first))return 'math';
    const tableBodyLines=tableLayoutParts(raw).body.split('\n');
    if(markdownTableStart(tableBodyLines,0))return 'table';
    if(markdownSetextLevel(raw))return 'h';
    if(markdownIsHtmlBlock(raw))return 'html';
    return 'p';
  }
  if(/^\s*\$\$.*\$\$[ \t]*(?:\{[^{}\n]*\}[ \t]*)*$/.test(raw)&&raw.trim().length>4)return 'math';
  if(raw.trim()==='')return 'empty';
  if(TOC_RE.test(raw))return 'toc';
  if(DEF_LINK_RE.test(raw))return 'def_link';
  /* Markdown checks indented-code M before heading x/C. This is observable for
     `    #Heading` and `\t#Heading`, which must remain code. */
  if(!nested&&INDENTED_CODE_OPEN_RE.test(raw))return 'code';
  if(RE.h.test(raw))return 'h';
  if(RE.hr.test(raw))return 'hr';
  if(RE.quote.test(raw))return 'quote';
  if(RE.task.test(raw))return 'task';
  if(RE.ul.test(raw))return 'ul';
  if(RE.ol.test(raw))return 'ol';
  if(markdownHtmlBlockOpen(raw))return 'html';
  return 'p';
}
