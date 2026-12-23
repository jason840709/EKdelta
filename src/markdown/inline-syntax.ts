/* 找出一段文字裡的粗體、程式碼、連結等範圍。純文字計算。 */
import { inlineSyntax as EKInlineSyntax } from './inline/scanner.ts';
import { settings } from '../core/state.ts';

/* CP114(0.9.103.1 整合,取 GPT5.6 線):T8 v2 的有效主題閘門。一般 Markdown 主題可顯形;Paper、TW_THESIS、TW_THESIS2
   三種分頁主題一律停用,避免定界符顯形改變行高/頁高並與浮動編輯框競態;同步修正舊版只排除 paper、
   卻讓 twthesis/twthesis2 產生休眠 md-il 的不一致。全部 gate 收斂至此二函式。 */
export function mdMetaThemeEligible(theme){
  return theme !== 'paper' && theme !== 'twthesis' && theme !== 'twthesis-en' && theme !== 'twthesis2' && theme !== 'revtex';
}
export function mdMetaEnabledHere(){
  if(typeof markdownParagraphContext!=='undefined'&&markdownParagraphContext?.export)return false;
  return settings.mdMetaPilot === true && mdMetaThemeEligible(settings.theme);
}
/* Shared inline-code contract: exact delimiter runs, visible body and raw
   UTF-16 insertion boundaries. The metadata pilot requests a literal body to
   retain its existing textContent === canonical-source invariant. */
export function markdownCodeSpanInfo(raw,at=0,options?){
  try{return EKInlineSyntax.codeSpanInfo(String(raw==null?'':raw),at,options);}
  catch(e){if(e instanceof EKInlineSyntax.LimitError)return null;throw e;}
}
export function markdownCodeSpans(raw,options?){
  const source=String(raw==null?'':raw);if(!source.includes('`'))return [];
  try{return EKInlineSyntax.codeSpans(source,options);}
  catch(e){if(e instanceof EKInlineSyntax.LimitError)return [];throw e;}
}
/* 1.2.6：強調規則（左邊畫面、樣式定位、格式工具列共用）。* 依舊；_ 加上
   「開頭前、結尾後不能是字母數字」的條件，所以 snake_case 不會變斜體。 */
export const EMPH_RE_TRIPLE = /\*\*\*(?=\S)([\s\S]*?\S)\*\*\*|(?<![\p{L}\p{N}])___(?=\S)([\s\S]*?\S)___(?![\p{L}\p{N}])/gu;
export const EMPH_RE_DOUBLE = /\*\*(?=\S)([\s\S]*?\S)\*\*|(?<![\p{L}\p{N}])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}])/gu;
export const EMPH_RE_SINGLE = /\*(?=\S)([^*_\n]*?\S)\*|(?<![\p{L}\p{N}])_(?=\S)([^*_\n]*?\S)_(?![\p{L}\p{N}])/gu;
export function markdownInlineSyntax(raw){
  const core=EKInlineSyntax;
  return core?core.scanMarkdown(String(raw==null?'':raw)):{tokens:[],fallback:true,status:'unavailable'};
}
export function markdownDirectPlanTokens(plan){
  const out=[];let imageEnd=-1;
  for(const t of plan.tokens||[]){
    if(t.kind!=='link'&&t.kind!=='image')continue;
    if(t.start<imageEnd)continue;
    out.push(t);if(t.kind==='image')imageEnd=t.end;
  }
  return out;
}
export function markdownDirectTokens(raw){
  return markdownDirectPlanTokens(markdownInlineSyntax(raw));
}
export function markdownDirectMask(raw,tokens){
  const chars=String(raw).split('');
  for(const t of tokens){
    const mask=(a,b)=>{for(let i=a;i<b;i++)chars[i]='\u0001';};
    if(t.kind==='image')mask(t.start,t.end);
    else{mask(t.start,t.label.start);mask(t.label.end,t.end);}
  }
  return chars.join('');
}
/* One confirmed paragraph has one inline registry. Canonical rows stay separate;
   this scoped context adds source pieces to cross-row code without rescanning
   fragments or normalizing their padding more than once. */
export let markdownParagraphContext=null;

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setMarkdownParagraphContext(value) { markdownParagraphContext = value; return value; }
