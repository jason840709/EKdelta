/* Markdown 表格的讀與寫：拆格、欄寬設定、從試算表貼上。純文字計算，不碰畫面。 */
import { markdownCodeSpans } from './inline-syntax.ts';

/* CP49:跳脫感知斷欄(指南 §7.3「轉義儲存格中的 |」)。\|=字面 pipe 不斷欄且反跳脫;
   首尾框線剝除亦避開 \|。純函式,t10 測試行式抽取。 */
/* 1.2.6：表格切欄時「數學」只算真正成立的數學（Pandoc 規則：開頭 $ 後不是空白、
   收尾 $ 前不是空白且後面不接數字；$$ 要有同一行的收尾 $$）。舊版任何 $ 都翻轉狀態，
   「| cost $5 | price $6 |」整列併成一格（B-25）。國際論文解析器 17.js 的 splitRow 與
   06.js 的 cp162DScanTableLine 用同一個判斷。回傳數學區段結束的位置（不含），不成立回 -1。 */
export function tableMathSpanEnd(raw,k){
  raw=String(raw);
  if(raw[k]!=='$')return -1;
  if(raw[k+1]==='$'){
    for(let e=k+2;e<raw.length-1;e++){if(raw[e]==='\\'){e++;continue;}if(raw[e]==='$'&&raw[e+1]==='$')return e>k+2?e+2:-1;}
    return -1;
  }
  if(!raw[k+1]||/\s/.test(raw[k+1]))return -1;
  for(let e=k+1;e<raw.length;e++){
    if(raw[e]==='\\'){e++;continue;}
    if(raw[e]==='$'){if(/\s/.test(raw[e-1])||/[0-9]/.test(raw[e+1]||''))return -1;return e+1;}
  }
  return -1;
}
/* A dangling backtick is ordinary text, not a code span that consumes
   every following column. Use the same exact run pairs as inline Markdown. */
export function tableCodeEnds(raw, tableEscapes=false){
  if (!raw.includes('`')) return null;
  // The exact table writer can protect an unmatched delimiter when a
  // neighbour also has backticks. Do not let it close that neighbour's
  // code span either. Retain UTF-16 positions; decode only after scanning.
  const source = tableEscapes ? raw.replace(/\\\\|\\`/g, x => x[1] === '`' ? '  ' : x) : raw;
  return new Map(markdownCodeSpans(source).map(span => [span.start, span.end]));
}
export function scanTableRow(line){
  const raw = String(line), codes = tableCodeEnds(raw, true), pipes = [], values = [];
  let cur = '';
  for (let k = 0; k < raw.length; k++){
    const ch = raw[k];
    if (ch === '\\' && (raw[k+1] === '\\' || raw[k+1] === '|' || raw[k+1] === '`')){
      cur += raw[++k];
      continue;
    }
    const end = ch === '$' ? tableMathSpanEnd(raw,k) : codes?.get(k);
    if (end > k){
      // Keep the existing table-level slash/pipe decoding even in code;
      // the generic table writer escapes these before inline parsing.
      const span = raw.slice(k, end);
      cur += ch === '$' ? span : span.replace(/\\([\\|])/g, '$1');
      k = end - 1;
    } else if (ch === '|'){
      pipes.push(k);
      values.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  values.push(cur.trim());
  // In particular an escaped final pipe is payload, not a closing border.
  let outerLeft = pipes.length > 0 && !raw.slice(0, pipes[0]).trim();
  let outerRight = pipes.length > 0 && !raw.slice(pipes[pipes.length-1]+1).trim();
  if (pipes.length === 1){
    // With only one divider, whitespace on both sides of an otherwise
    // empty first field belongs to that field, not to a leading border.
    // Keep the existing ragged-row interpretation of "| x" and "x |".
    if (outerLeft && outerRight) outerLeft = outerRight = false;
    else if (outerLeft && pipes[0] > 0) outerLeft = false;
  }
  if (outerLeft) values.shift();
  if (outerRight) values.pop();
  return {pipes, values, outerLeft, outerRight};
}
export function splitTableRow(line){
  return scanTableRow(line).values;
}
export const TABLE_LAYOUT_MARK = 'ekdeta-html-table';   // 寫檔用這個；讀檔也認得 0.9.x 的 typora-html-table
export function tableLayoutClean(input, nc){
  const src = input && typeof input === 'object' ? input : {};
  const colsN = Math.max(1, Number(nc) || (Array.isArray(src.cols) ? src.cols.length : 1));
  const page = ['auto','keep','single'].includes(src.page) ? src.page : 'auto';
  const width0 = Number(src.width), font0 = Number(src.font), line0 = Number(src.line);
  const padX0 = Number(src.padX), padY0 = Number(src.padY);
  const width = width0 >= 25 && width0 <= 100 ? Math.round(width0) : 0;
  const font = font0 >= 70 && font0 <= 120 ? Math.round(font0) : 0;
  const line = line0 >= .85 && line0 <= 2.2 ? Math.round(line0 * 100) / 100 : 0;
  const padX = padX0 >= 0 && padX0 <= 30 ? Math.round(padX0 * 10) / 10 : -1;
  const padY = padY0 >= 0 && padY0 <= 20 ? Math.round(padY0 * 10) / 10 : -1;
  let cols = Array.isArray(src.cols) ? src.cols.slice(0, colsN).map(Number) : [];
  if (cols.length !== colsN || cols.some(v => !Number.isFinite(v) || v <= 0)) cols = [];
  if (cols.length){
    const sum = cols.reduce((a,b)=>a+b,0) || 1;
    cols = cols.map(v => Math.round(v / sum * 1000) / 10);
    cols[cols.length - 1] = Math.round((100 - cols.slice(0,-1).reduce((a,b)=>a+b,0)) * 10) / 10;
  }
  return { v:1, page, width, font, line, padX, padY, cols };
}
export function tableLayoutParts(raw){
  const source = String(raw == null ? '' : raw);
  const m = source.match(/^\s*<!--\s*(?:ekdeta|typora)-html-table\s*:\s*(\{[^\n]*\})\s*-->\s*(?:\n|$)/i);
  let obj = {}, body = source;
  if (m){
    try { obj = JSON.parse(m[1]); } catch(_){ obj = {}; }
    body = source.slice(m[0].length);
  }
  const first = body.split('\n').find(l => l.trim()) || '';
  const nc = Math.max(1, splitTableRow(first).length || 1);
  return { body, layout:tableLayoutClean(obj, nc), hasMeta:!!m };
}
export function tableLayoutIsDefault(layout, nc){
  const x = tableLayoutClean(layout, nc);
  return x.page === 'auto' && !x.width && !x.font && !x.line && x.padX < 0 && x.padY < 0 && !x.cols.length;
}
export function tableLayoutMeta(layout, nc){
  const x = tableLayoutClean(layout, nc), o: any = { v:1 };
  if (x.page !== 'auto') o.page = x.page;
  if (x.width) o.width = x.width;
  if (x.font) o.font = x.font;
  if (x.line) o.line = x.line;
  if (x.padX >= 0) o.padX = x.padX;
  if (x.padY >= 0) o.padY = x.padY;
  if (x.cols.length) o.cols = x.cols;
  return Object.keys(o).length > 1 ? '<!-- ' + TABLE_LAYOUT_MARK + ':' + JSON.stringify(o) + ' -->' : '';
}
export function tableLayoutAttrs(layout, nc){
  const x = tableLayoutClean(layout, nc);
  if (tableLayoutIsDefault(x, nc)) return '';
  const attrs = ['data-tlayout="1"','data-tpage="' + x.page + '"'];
  const styles = [];
  if (x.width){ attrs.push('data-twidth="' + x.width + '"'); styles.push('--tbl-width:' + x.width + '%'); }
  if (x.font){ attrs.push('data-tfont="' + x.font + '"'); styles.push('--tbl-font-scale:' + (x.font / 100)); }
  if (x.line){ attrs.push('data-tline="' + x.line + '"'); styles.push('--tbl-line:' + x.line); }
  if (x.padX >= 0){ attrs.push('data-tpadx="' + x.padX + '"'); styles.push('--tbl-pad-x:' + x.padX + 'px'); }
  if (x.padY >= 0){ attrs.push('data-tpady="' + x.padY + '"'); styles.push('--tbl-pad-y:' + x.padY + 'px'); }
  if (x.cols.length) attrs.push('data-tcols="1"');
  if (styles.length) attrs.push('style="' + styles.join(';') + '"');
  return ' ' + attrs.join(' ');
}
export function tableLayoutColgroup(layout, nc){
  const x = tableLayoutClean(layout, nc);
  if (!x.cols.length) return '';
  return '<colgroup>' + x.cols.map(v => '<col style="width:' + v + '%">').join('') + '</colgroup>';
}
export function parseTableModel(raw){
  const parts = tableLayoutParts(raw);
  const lines = String(parts.body).split('\n').filter(l => l.trim());
  const cells = splitTableRow;                     // CP49:model 內恆存未跳脫字面值
  const header = cells(lines[0] || '|  |');
  const alignRow = lines[1] ? cells(lines[1]) : [];
  const align = header.map((_, c) => {
    const a = alignRow[c] || '';
    const L = a.startsWith(':'), R = a.endsWith(':');
    return L && R ? 'center' : R ? 'right' : L ? 'left' : '';
  });
  const nc = header.length;
  const fix = r => { const x = r.slice(0, nc); while (x.length < nc) x.push(''); return x; };
  const body = lines.slice(2).map(cells).map(fix);
  return { align, rows: [fix(header), ...(body.length ? body : [Array(nc).fill('')])],
           layout:tableLayoutClean(parts.layout, nc) };
}
/* CP50:表格儲存格跳脫(與 splitTableRow 互為反函式)— | 一律前置 \;
   \ 只在後接 \ 或 | 時加倍(LaTeX 如 \alpha 原樣保留)。 */
export function escTableCell(c){
  return (c || '').replace(/\\(?=[\\|])/g, '\\\\').replace(/\|/g, '\\|');
}
export function buildTableRaw(m){
  const nc = m.rows[0].length;
  const line = r => '| ' + r.map(escTableCell).join(' | ') + ' |';
  const al = m.align.slice(0, nc); while (al.length < nc) al.push('');
  const aline = '| ' + al.map(a =>
    a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---').join(' | ') + ' |';
  const body = [line(m.rows[0]), aline, ...m.rows.slice(1).map(line)].join('\n');
  const meta = tableLayoutMeta(m.layout, nc);
  return meta ? meta + '\n' + body : body;
}
/* CP50:顯示寬度(CJK=2)— Markdown serializer 以 wcswidth 算 setext 底線的同款思路,
   用於「重新格式化」的欄寬對齊。涵蓋 East Asian Wide/Fullwidth 主要區段。 */
export function dispWidth(s){
  let w = 0;
  for (const ch of String(s)){
    const cp = ch.codePointAt(0);
    w += (cp >= 0x1100 && (cp <= 0x115F || cp === 0x2329 || cp === 0x232A ||
      (cp >= 0x2E80 && cp <= 0xA4CF && cp !== 0x303F) ||
      (cp >= 0xAC00 && cp <= 0xD7A3) || (cp >= 0xF900 && cp <= 0xFAFF) ||
      (cp >= 0xFE30 && cp <= 0xFE6F) || (cp >= 0xFF00 && cp <= 0xFF60) ||
      (cp >= 0xFFE0 && cp <= 0xFFE6) || (cp >= 0x20000 && cp <= 0x3FFFD))) ? 2 : 1;
  }
  return w;
}
/* CP50:重新格式化用 — 欄寬對齊的漂亮序列化(讀回模型與 buildTableRaw 完全等價,
   splitTableRow 會 trim;僅供一次性 reformat,常規操作仍寫緊湊形)。 */
export function buildTableRawPadded(m){
  const nc = m.rows[0].length;
  const fix = r => { const x = r.slice(0, nc).map(escTableCell); while (x.length < nc) x.push(''); return x; };
  const cells = m.rows.map(fix);
  const al = m.align.slice(0, nc); while (al.length < nc) al.push('');
  const w = Array(nc).fill(3);
  cells.forEach(r => r.forEach((c, i) => { w[i] = Math.max(w[i], dispWidth(c)); }));
  const pad = (c, i) => c + ' '.repeat(w[i] - dispWidth(c));
  const line = r => '| ' + r.map(pad).join(' | ') + ' |';
  const aline = '| ' + al.map((a, i) => {
    if (a === 'center') return ':' + '-'.repeat(w[i] - 2) + ':';
    if (a === 'right')  return '-'.repeat(w[i] - 1) + ':';
    if (a === 'left')   return ':' + '-'.repeat(w[i] - 1);
    return '-'.repeat(w[i]);
  }).join(' | ') + ' |';
  const body = [line(cells[0]), aline, ...cells.slice(1).map(line)].join('\n');
  const meta = tableLayoutMeta(m.layout, nc);
  return meta ? meta + '\n' + body : body;
}
/* CP50:CSV 單行切割 — 引號感知最小解析("…" 內逗號不斷欄,"" 為字面引號) */
export function csvSplitLine(l){
  const out = []; let cur = '', q = false;
  for (let k = 0; k < l.length; k++){
    const ch = l[k];
    if (q){
      if (ch === '"' && l[k + 1] === '"'){ cur += '"'; k++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else {
      if (ch === '"') q = true;
      else if (ch === ','){ out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}
/* CP50:試算表文字 → 表格模型(指南 §7.1)。TSV=每行含 tab(試算表複製標準形);
   CSV 較嚴:每行含逗號且欄數一致才轉,防一般多行文句誤判。首行視為表頭;
   已是 Markdown 表格(行首 |)不接手,交回一般貼上路徑。回 null=不轉換。 */
export function sheetTextToModel(text){
  const ls = String(text).replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim().length);
  if (ls.length < 2) return null;
  if (ls[0].trim().startsWith('|')) return null;
  let rows = null;
  if (ls.every(l => l.includes('\t'))) rows = ls.map(l => l.split('\t'));
  else if (ls.every(l => l.includes(','))){
    const rs = ls.map(csvSplitLine);
    if (rs[0].length >= 2 && rs.every(r => r.length === rs[0].length)) rows = rs;
  }
  if (!rows) return null;
  const nc = Math.max(...rows.map(r => r.length));
  if (nc < 2) return null;
  const fix = r => { const x = r.slice(0, nc).map(c => String(c ?? '').replace(/\s+/g, ' ').trim()); while (x.length < nc) x.push(''); return x; };
  return { align: Array(nc).fill(''), rows: rows.map(fix) };
}
