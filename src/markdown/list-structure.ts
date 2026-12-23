/* 清單的縮排與層級判斷。純文字計算。 */
import { Markdown } from './engine.ts';
import { structuredBlockParts, structuredIndentColumns, structuredInlineHTML } from './structured-lines.ts';

/* CP161：清單容器相容投影。Markdown 預設（非 Strict Mode）會容忍部分
   不足縮排，也會把 list item 內容開頭的 ATX marker 視為 item 內 heading。
   這裡只改 renderer projection，不重寫 Markdown、不合併 canonical blocks[]。 */
export function listHeadingParts(text){
  const raw = String(text == null ? '' : text);
  let m = raw.match(/^(#{1,6})[ \t]+([\s\S]*)$/);
  if (m) return { level:m[1].length, content:m[2], lenient:false };
  /* 非嚴格相容：#Title 亦可在 list item 內視為 heading；連續 7 個以上 # 不誤判。 */
  m = raw.match(/^(#{1,6})(?=[^#\s])([\s\S]*)$/);
  return m ? { level:m[1].length, content:m[2], lenient:true } : null;
}
export function structuredListInlineHTML(text){
  const h = listHeadingParts(text);
  if (!h) return structuredInlineHTML(text);
  return `<h${h.level} class="md-h md-list-heading" data-md-list-heading="${h.level}"` +
         ` data-md-list-heading-lenient="${h.lenient ? '1' : '0'}">${structuredInlineHTML(h.content)}</h${h.level}>`;
}
export function structuredListHeadingInfo(raw, part){
  const p = part || structuredBlockParts(raw);
  if (!p || !p.isList || p.type === 'task') return null;
  const h = listHeadingParts(p.content);
  if (!h) return null;
  const markerLength = Math.max(0,p.content.length-h.content.length);
  return { level:h.level, lenient:h.lenient, markerLength,
           rawContentStart:p.contentStart+markerLength, content:h.content };
}
export function listCompatLeadingIndent(raw){
  const m = String(raw == null ? '' : raw).match(/^([ \t]*)/);
  return { raw:m ? m[1] : '', columns:structuredIndentColumns(m ? m[1] : '') };
}
export function listCompatAnalyze(sourceBlocks){
  const srcs = Array.isArray(sourceBlocks) ? sourceBlocks : [];
  const hints = new Array(srcs.length).fill(null);
  const stack = [];
  let blankRun = 0;
  for (let i=0;i<srcs.length;i++){
    const raw = String(srcs[i] == null ? '' : srcs[i]);
    const part = structuredBlockParts(raw);
    if (part && part.isList){
      const indentColumns = structuredIndentColumns(part.indent);
      while (stack.length && stack[stack.length-1].indentColumns >= indentColumns) stack.pop();
      stack.push({
        index:i, type:part.type, depth:part.depth, indentColumns,
        contentColumns:structuredIndentColumns(part.prefix)
      });
      blankRun = 0;
      continue;
    }
    if (Markdown.blockType(raw) === 'empty'){
      blankRun++;
      /* Markdown 允許一個空白行後以足夠縮排續接同一個 list item，
         但兩個以上連續空白行會關閉該清單容器。 */
      if (blankRun > 1) stack.length=0;
      continue;
    }
    if (raw.includes('\n')){ stack.length=0; blankRun=0; continue; }
    const lead = listCompatLeadingIndent(raw);
    const prose = raw.slice(lead.raw.length);
    if (stack.length && Markdown.blockType(raw) === 'p' && prose.trim()){
      let hit = null, mode = '';
      for (let j=stack.length-1;j>=0;j--){
        const item = stack[j];
        if (lead.columns >= item.contentColumns){ hit=item; mode='standard'; break; }
        /* Markdown 非 Strict Mode 的容錯邊界：ordered marker 較寬時，
           允許至少兩欄內容縮排，不要求補足整個 marker 寬度。 */
        if (lead.columns >= item.indentColumns + 2){ hit=item; mode='lenient'; break; }
      }
      /* CommonMark lazy continuation：緊接清單且沒有空白分隔的普通文字仍屬 item。 */
      if (!hit && blankRun === 0){ hit=stack[stack.length-1]; mode='lazy'; }
      if (hit){
        hints[i]={ kind:'continuation', anchorIndex:hit.index, anchorType:hit.type,
                   anchorDepth:hit.depth, mode, indentColumns:lead.columns };
        blankRun=0;
        continue;
      }
    }
    stack.length=0;
    blankRun=0;
  }
  return hints;
}
