import {
  INDENTED_CODE_OPEN_RE,
  INDENTED_CODE_PREFIX_RE,
  SETEXT_RE,
  markdownFenceClose,
  markdownFenceOpen,
  markdownHtmlBlockOpen,
  markdownHtmlTagDelta,
  markdownTableRow,
  markdownTableStart,
} from './code-highlight.ts';
import { isMathBlockCloseLine, isMathClose } from './math-render.ts';

/* ---------- §3 區塊分割 ---------- */
/* 仍保留 blocks[] 作 canonical transaction adapter，但多行 block 的邊界改用 Markdown
   原版 state-machine 規則，而不是「任意同類 closing marker」或只認外框 pipe。 */
/* 多行區塊的開頭或第二行一定以空白或下列符號起首（縮排、圍欄、公式、HTML、表格、標題底線、文件設定）。
   自己和下一行都不是，就只能是單獨一行，不必逐一比對十幾條規則。 */
function ordinaryStart(line){
  const c=line.charCodeAt(0);
  if(c<128)return !(c<=32||c===96||c===126||c===36||c===92||c===60||c===45||c===124||c===58||c===61);
  return !/^\s/.test(line);
}

/* 縮排四格以上的「- 項目」在清單裡是下一層的項目，在別處才是縮排程式碼，所以要知道走到這裡是不是在清單裡。
   清單從一個項目開始；空白行之後遇到不縮排的一般文字，或遇到標題、引言、圍欄、表格這些，就結束。 */
const LIST_ITEM=/^[ \t]*(?:[-+*]|\d+[.)])[ \t]/;
export interface ListState { list: boolean; blank: boolean }
/** 走過一段之後的狀態。 */
export function passBlock(st: ListState, block: string): void {
  const c=block.charCodeAt(0);
  if(block===''||(c<=32&&!block.trim())){st.blank=true;return;}
  if(c<=32&&/^(?:  | ?\t)/.test(block)){st.blank=false;return;}                  // 縮排的，屬於前面的清單（有的話）
  if(c<128&&LIST_ITEM.test(block))st.list=true;
  else if(st.list)st.list=!st.blank&&!block.includes('\n')&&!/^ ?[#>`~|<$\\=:]/.test(block);   // 緊接在項目後面的一般文字，還是同一項
  st.blank=false;
}
/** 第 end 段之前的狀態：往回找到「空白行之後、不縮排」的那一段，再往前的都沒有影響。 */
export function listStateAt(blocks: string[], end: number): ListState {
  const st={list:false,blank:false};let from=end-1;
  while(from>0&&!(blocks[from].trim()&&!/^[ \t]/.test(blocks[from])&&!blocks[from-1].trim()))from--;
  for(let i=Math.max(0,from);i<end;i++)passBlock(st,blocks[i]);
  return st;
}
/** before：這段文字之前的狀態（只重切一部分時用）。 */
export function splitToBlocks(md,before: ListState={list:false,blank:false}){
  const st={...before};
  const text=String(md),lines=(text.includes('\r')?text.replace(/\r\n?/g,'\n'):text).split('\n');
  const out=[];let noDollarCloserFrom=Infinity;
  for(let i=0;i<lines.length;i++){
    const line=lines[i],below=lines[i+1];
    if(i)passBlock(st,out[out.length-1]);
    if(line===''||(ordinaryStart(line)&&(!below||ordinaryStart(below)))){out.push(line);continue;}
    /* Markdown block parser 先判斷 M（indented code），再進入 heading/table/HTML。
       opening 必須含非空內容；continuation 使用 L，只要求四空格或 Tab prefix。 */
    if(INDENTED_CODE_OPEN_RE.test(lines[i])){
      if(st.list&&LIST_ITEM.test(lines[i])){out.push(lines[i]);continue;}
      const more=l=>INDENTED_CODE_PREFIX_RE.test(l)&&!(st.list&&LIST_ITEM.test(l));
      const buf=[lines[i]];let j=i+1;
      while(j<lines.length){
        if(more(lines[j])){buf.push(lines[j]);j++;continue;}
        if(/^\s*$/.test(lines[j])){
          let k=j+1;while(k<lines.length&&/^\s*$/.test(lines[k]))k++;
          if(k<lines.length&&more(lines[k])){while(j<k)buf.push(lines[j++]);continue;}
        }
        break;
      }
      out.push(buf.join('\n'));i=j-1;continue;
    }

    /* 原版 meta block：只在文件起點，closing 可為 --- 或 ...。 */
    if(i===0&&/^\s*---\s*$/.test(lines[i])){
      let close=-1;
      for(let j=1;j<lines.length;j++)if(/^\s*(?:---|\.\.\.)\s*$/.test(lines[j])){close=j;break;}
      if(close>1){out.push(lines.slice(i,close+1).join('\n'));i=close;continue;}
    }

    const fo=markdownFenceOpen(lines[i]);
    if(fo){
      const buf=[lines[i]];let j=i+1;
      while(j<lines.length&&!markdownFenceClose(lines[j],fo)){buf.push(lines[j]);j++;}
      if(j<lines.length)buf.push(lines[j]);
      out.push(buf.join('\n'));i=Math.min(j,lines.length-1);continue;
    }

    const mm=lines[i].match(/^\s*\$\$(.*)$/);
    if(mm){
      const rest=mm[1].trim();
      if(rest&&isMathClose(rest)){out.push(lines[i]);continue;}
      if(i>=noDollarCloserFrom){out.push(lines[i]);continue;}
      let j=i+1;while(j<lines.length&&!isMathBlockCloseLine(lines[j]))j++;
      if(j>=lines.length){noDollarCloserFrom=i+1;out.push(lines[i]);continue;}
      out.push(lines.slice(i,j+1).join('\n'));i=j;continue;
    }
    if(/^\s*\\\[\s*$/.test(lines[i])){
      const buf=[lines[i]];let j=i+1;
      while(j<lines.length&&!/^\s*\\\]\s*$/.test(lines[j])){buf.push(lines[j]);j++;}
      if(j<lines.length)buf.push(lines[j]);
      out.push(buf.join('\n'));i=Math.min(j,lines.length-1);continue;
    }

    /* CP119 layout comment + Markdown table。無首尾 pipe 亦可；cell splitter 會先保護
       code span、inline math、escaped pipe，再按真正 delimiter 切欄。 */
    const layout=/^\s*<!--\s*(?:ekdeta|typora)-html-table\s*:\s*\{[^\n]*\}\s*-->\s*$/i.test(lines[i]);
    const tableAt=layout?i+1:i;
    const ts=markdownTableStart(lines,tableAt);
    if(ts){
      const buf=[];if(layout)buf.push(lines[i]);
      buf.push(lines[tableAt],lines[tableAt+1]);let j=tableAt+2;
      while(j<lines.length&&markdownTableRow(lines[j])){buf.push(lines[j]);j++;}
      out.push(buf.join('\n'));i=j-1;continue;
    }

    /* Setext 的判斷晚於 table，避免 ---|--- 被當成 H2 underline。 */
    if(lines[i].trim()&&i+1<lines.length&&SETEXT_RE.test(lines[i+1])){
      out.push(lines[i]+'\n'+lines[i+1]);i++;continue;
    }

    const ho=markdownHtmlBlockOpen(lines[i]);
    if(ho){
      const buf=[lines[i]];let depth=markdownHtmlTagDelta(lines[i],ho.tag),j=i+1;
      while(j<lines.length&&depth>0){
        if(!lines[j].trim())break;
        buf.push(lines[j]);depth+=markdownHtmlTagDelta(lines[j],ho.tag);j++;
      }
      out.push(buf.join('\n'));i=j-1;continue;
    }

    out.push(lines[i]);
  }
  return out.length?out:[''];
}
