import { escapeHtml } from '../core/settings-rules.ts';
import { inPaperMode, settings } from '../core/state.ts';
import { markdownHtmlBlockOpen, markdownNestedItem } from './code-highlight.ts';
import {
  cp162MatchIndentedCode,
  cp190ProseReplace,
  cp190ReserveStash,
  cp190StashNext,
  cp191ExportContext,
} from './containers/parse.ts';
import { blockTypeLayer1, renderBlockHTMLLayer3 } from './definitions.ts';
import { Markdown } from './engine.ts';
import { noIndentParts } from './indent.ts';
import { inlineMDLayer3 } from './inline-tolerance.ts';
import { setMathSeq, setStyleSeq } from './math-render.ts';
import { BOOL_KEYS, PROFILES, markdownOptions, options } from './profile-options.ts';

/* CP163B common inline tolerance alignment: end */

/* CP163C — Markdown-compatible Markdown profiles and parser options.
   The persisted default is legacy-current to avoid silently changing existing
   documents. Markdown Loose and Strict profiles are explicit, ordinary-Markdown
   only projections; Paper/TW_THESIS retain their V123 parser/pagination contract. */

export function ordinary(){return !!cp191ExportContext||!settings.srcmode&&!(typeof inPaperMode==='function'&&inPaperMode());}
export function normalize(){
  if(!PROFILES[settings.markdownProfile])settings.markdownProfile='legacy-current';
  if(!settings.markdownOptions||typeof settings.markdownOptions!=='object'||Array.isArray(settings.markdownOptions))settings.markdownOptions={};
  const clean={};for(const k of BOOL_KEYS)if(typeof settings.markdownOptions[k]==='boolean')clean[k]=settings.markdownOptions[k];settings.markdownOptions=clean;return options();
}
/* 設定已經是 normalize() 整理完的樣子（只有布林值、順序固定）就不必每畫一段都重做一份。 */
function normalized(){
  const given=settings.markdownOptions;if(!PROFILES[settings.markdownProfile]||!given||typeof given!=='object'||Array.isArray(given))return false;
  let at=0;for(const key in given){at=BOOL_KEYS.indexOf(key,at)+1;if(!at||typeof given[key]!=='boolean')return false;}
  return true;
}
export function headingInfo(raw){
 const s=String(raw==null?'':raw),o=markdownOptions();if(/^( {4}| {0,3}\t)/.test(s))return null;
 let m;if(o.strictMarkdown){m=s.match(/^[ \t]*(#{1,6})(?:[ \t]+)([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/);return m?{level:m[1].length,text:m[2],strict:true}:null;}
 m=s.match(/^[ \t]*(#{1,})(?:[ \t]+|(?=[^#\s]))([\s\S]*?)(?:[ \t]+#+[ \t]*)?$/);
 if(!m)return null;const n=m[1].length;return {level:Math.min(6,n),text:(n>6?'#'.repeat(n-6)+(m[2]?' ':''):'')+m[2],strict:false};
}

export function blockTypeLayer2(src){
 if(!ordinary())return blockTypeLayer1(src);const raw=String(src==null?'':src),o=markdownOptions();
 if(raw.includes('\n'))return blockTypeLayer1(raw);
 /* Markdown block precedence: four spaces or a tab create indented code before
    loose ATX heading recognition.  Do not let the broad heading fallback turn
    `    #Heading` into a paragraph. */
 if(typeof cp162MatchIndentedCode==='function'&&!markdownNestedItem(raw)&&cp162MatchIndentedCode(raw))return 'code';
 if(!o.blockHTML&&typeof markdownHtmlBlockOpen==='function'&&markdownHtmlBlockOpen(raw))return 'p';
 const hi=headingInfo(raw);if(hi)return 'h';
 if(/^[ \t]*#+/.test(raw))return 'p';
 const om=raw.match(/^(\s*)(\d+)([.)])\s+/);if(o.strictNumberStartOnNewLine&&om&&Number(om[2])!==1)return 'p';
 return blockTypeLayer1(raw);
}
export function renderBlockHTMLLayer4(src){
 if(ordinary()&&Markdown.blockType(src)==='h'){
   const hi=headingInfo(noIndentParts(src).body);if(hi){setMathSeq(0);setStyleSeq(0);return `<h${hi.level} class="md-h">${Markdown.inlineMD(hi.text)}</h${hi.level}>`;}
 }
 return renderBlockHTMLLayer3(src);
}
const L='\uE350',R='\uE351';
function token(stash,html){cp190StashNext(stash);const i=stash.push(html)-1;return L+i+R;}
function restore(html,stash){return String(html).replace(new RegExp(L+'(\\d+)'+R,'g'),(m,i)=>stash[+i]??m);}
export function inlineMDLayer4(src){
 if(!ordinary())return inlineMDLayer3(src);if(!cp191ExportContext&&!normalized())normalize();const o=markdownOptions();
 /* 預設的選項沒有任何東西要換掉 */
 if(o.enableHighlight&&o.enableInlineMath&&!o.noLegacyMath&&!o.enableSubscript&&!o.enableSuperscript)return inlineMDLayer3(String(src==null?'':src));
 const stash=[];let raw=String(src==null?'':src);cp190ReserveStash(stash,raw,L,R);
 if(!o.enableHighlight)raw=cp190ProseReplace(raw,/==(?=\S)([\s\S]*?\S)==/g,m=>token(stash,escapeHtml(m)));
 if(!o.enableInlineMath){raw=cp190ProseReplace(raw,/\$\$(?:[\s\S]*?)\$\$|\$(?=\S)[^$\n]+?(?<=\S)\$(?!\d)|\\\([^\n]+?\\\)/g,m=>token(stash,escapeHtml(m)),true);}
 else if(o.noLegacyMath)raw=cp190ProseReplace(raw,/\\\([^\n]+?\\\)/g,m=>token(stash,escapeHtml(m)),true);
 if(o.enableSubscript)raw=cp190ProseReplace(raw,/(^|[^~])~(?=\S)([^~\n]*?\S)~(?!~)/g,(m,pre,c)=>pre+token(stash,`<sub class="md-subscript">${inlineMDLayer3(c)}</sub>`));
 if(o.enableSuperscript)raw=cp190ProseReplace(raw,/\^(?=\S)([^\^\n]*?\S)\^/g,(m,c)=>token(stash,`<sup class="md-superscript">${inlineMDLayer3(c)}</sup>`));
 let html=inlineMDLayer3(raw);return restore(html,stash);
}
