import { tableEdit } from '../core/edit-state.ts';
import { $, editor, inPaperMode } from '../core/state.ts';
import { exact } from '../layout/pixel-ratio.ts';
import { twFirstRowCells } from '../tables/table-dom.ts';

/* 巨大表格逐列分頁:會跨頁尾的那一列,把整列儲存格的 padding-top 加高,
   將該列(與其後所有列)推到次頁頂 — booktabs 風無框線,視覺上即乾淨斷頁 */
/* CP77:表格跨頁重複表頭(提案 A 視覺複本浮層)。
   純函式(t38 抽取):pgthPush=跨頁列推移量(次頁頂 + 表頭槽);
   pgthPages(rows,STRIDE,headH)=需要浮動表頭的續頁 — 排除表格首頁、
   被單列高過一頁的巨列覆蓋頁頂者(該列未推移=straddle)、
   頁頂未預留 ≥headH−2 槽位者(如表頭列自身推移的新首頁)。
   複本全掛 #pgth-bg 裝飾層,blocks/serialize/游標/undo 零觸碰;每輪分頁重建。 */
export function pgthPush(top, pg, STRIDE, extra){
  return (pg + 1) * STRIDE - top + (extra || 0);
}
export function pgthPages(rows, STRIDE, headH){
  const arr = rows || [];
  if (!arr.length || !(STRIDE > 0)) return [];
  const pgOf = t => Math.floor((t + 0.5) / STRIDE);
  const first = pgOf(arr[0].top);
  const seen = new Set();
  for (const r of arr) seen.add(pgOf(r.top));
  const out = [];
  Array.from(seen).sort((a, b) => (a as any) - (b as any)).forEach(p => {
    if ((p as any) <= first) return;
    for (const r of arr)
      if ((pgOf(r.top) as any) < p && r.top + r.h > (p as any) * STRIDE + 1) return;   /* 巨列跨頁覆蓋頁頂 */
    let minTop = Infinity;
    for (const r of arr) if (pgOf(r.top) === p && r.top < minTop) minTop = r.top;
    if (minTop - (p as any) * STRIDE < (headH || 0) - 2) return;              /* 頁頂未留表頭槽 */
    out.push(p);
  });
  return out;
}
/* 首列各欄的寬度：複本要照抄，才會和表身對齊。 */
function pgthColumns(table){
  return twFirstRowCells(table).map(function(c){ return Math.round(exact(c.getBoundingClientRect().width)); });
}
export function pgthClone(table, w, cols = pgthColumns(table)){
  const t = document.createElement('table');
  t.className = table.className;                 /* 吃全域 table.md-table 樣式(選擇器非 #editor 作用域) */
  t.style.tableLayout = 'fixed';
  t.style.width = w + 'px';
  t.style.margin = '0';
  const cg = document.createElement('colgroup');
  cols.forEach(function(px){ const col = document.createElement('col'); col.style.width = px + 'px'; cg.appendChild(col); });
  t.appendChild(cg);                             /* twApply 同配方:fixed+逐欄寬 → ±1px 對齊 */
  const tr = table.querySelector('tr').cloneNode(true);
  tr.querySelectorAll('th,td').forEach(function(c){
    c.style.paddingTop = ''; delete c.dataset.ppush; delete c.dataset.ppushPx;   /* 表頭列自身被推移時,複本不得帶推移 */
    c.removeAttribute('contenteditable');
  });
  t.appendChild(tr);
  return t;
}
/* 分三步：先讀完所有表格，再一次量完需要的表頭高，最後一次換上。逐表「插入、量、移除」會讓整份版面重排一次。 */
export function pgthRender(STRIDE, USABLE, edTop, padTop){
  const layer = $('#pgth-bg');
  if (!layer) return;
  if (!inPaperMode()){ layer.innerHTML = ''; layer.style.display = 'none'; return; }
  const pb = $('#paper-bg');
  const fzPd = editor.style.getPropertyValue('--fz-pd');    /* CP21 字級變數掛 #editor 內聯,層外不繼承 → 手動承接 */
  const fzMd = editor.style.getPropertyValue('--fz-mdd');
  const frame = function(table, width, cols){
    const d = document.createElement('div');
    d.className = 'pgth';
    d.appendChild(pgthClone(table, width, cols));
    return d;
  };
  const spans = [];
  for (const table of editor.querySelectorAll('table.md-table')){
    let blockEl = table.parentElement;
    while (blockEl && blockEl.parentElement !== editor) blockEl = blockEl.parentElement;
    if (!blockEl || blockEl.style.display === 'none' || blockEl.querySelector('table.md-table') !== table) continue;  /* 每段只看第一個表格 */
    if (tableEdit && tableEdit.el === blockEl) continue;    /* 編輯中:列未分頁,亦不疊浮層 */
    const rows = Array.from(table.querySelectorAll('tr')).map(function(tr){
      const box = tr.getBoundingClientRect();
      const pushed = Array.from(tr.cells || []).reduce(function(px, cell){
        return Math.max(px, +(cell.dataset.ppushPx || 0));
      }, 0);
      /* CP90:padding-top 是分頁器人工加入的空槽，不是實際巨列內容。
         pgthPages 只看扣除該空槽後的可見列盒，續頁表頭才不會被誤抑制。 */
      return { top: box.top - edTop - padTop + pushed,
               h: Math.max(0, tr.offsetHeight - pushed) };
    });
    /* 表頭高只會再剔除幾頁：完全沒有跨頁的表格不必量。 */
    if (pgthPages(rows, STRIDE, 0).length) spans.push({ table, rows, rect: table.getBoundingClientRect(), cols: pgthColumns(table), probe: null });
  }
  layer.style.display = '';
  layer.style.top = pb.style.top;                /* 幾何鏡 paper-bg,座標空間一致 */
  layer.style.height = pb.style.height;
  if (!spans.length){ if (layer.firstChild) layer.innerHTML = ''; return; }
  const lyRect = layer.getBoundingClientRect();
  const edRect = editor.getBoundingClientRect();
  for (const span of spans){
    const probe = span.probe = frame(span.table, span.rect.width, span.cols);
    probe.style.visibility = 'hidden';
    probe.style.width = exact(span.rect.width) + 'px';
    if (fzPd) probe.style.setProperty('--fz-pd', fzPd);
    if (fzMd) probe.style.setProperty('--fz-mdd', fzMd);
    layer.appendChild(probe);
  }
  const heads = spans.map(function(span){ return span.probe.offsetHeight; });   /* 複本自身高=乾淨表頭高(不含任何推移) */
  const made = [];
  spans.forEach(function({ table, rows, rect, cols, probe }, k){
    probe.remove();
    pgthPages(rows, STRIDE, heads[k]).forEach(function(p){
      const d = frame(table, rect.width, cols);
      d.dataset.pg = String(p);
      d.dataset.xed = String(exact(rect.left - edRect.left));     /* PDF 注入用 editor-local x */
      d.style.left = exact(rect.left - lyRect.left) + 'px';     /* 對位=表本體 rect(twthesis 鏡像的紙張位移不套內容,複本隨內容) */
      d.style.top = (edRect.top + padTop + p * STRIDE - lyRect.top) + 'px';
      d.style.width = exact(rect.width) + 'px';
      if (fzPd) d.style.setProperty('--fz-pd', fzPd);
      if (fzMd) d.style.setProperty('--fz-mdd', fzMd);
      made.push(d);
    });
  });
  if (made.length !== layer.children.length || made.some(function(d, i){ return !d.isEqualNode(layer.children[i]); })) layer.replaceChildren(...made);
}

/** 表格的一列：top 要在輪到它時才問，因為前面的列可能剛被推走。 */
export interface TableRow { head: boolean; height: number; top(): number; push(px: number): void }

export function breakTableRows(rows: Iterable<TableRow>, USABLE: number, STRIDE: number, headH: number){
  for (const row of rows){
    const top = row.top(), h = row.height;
    if (h > USABLE) continue;                      // 單列高過一頁:放棄(極端)
    const pg = Math.floor((top + 0.5) / STRIDE);
    const off = top - pg * STRIDE;
    if (off > USABLE - 0.5 || off + h > USABLE + 0.5)
      row.push(pgthPush(top, pg, STRIDE, row.head ? 0 : headH));   /* CP77:表頭列推移不留槽(該頁即表格首頁) */
  }
}
export function paginateTableRows(blockEl, yOf, USABLE, STRIDE){
  const all = [...blockEl.querySelectorAll('tr')];
  const headH = all.length ? all[0].offsetHeight : 0;   /* CP77:推移前量測=乾淨表頭高(續頁頂預留槽) */
  const rows = function*(){
    for (const tr of all){
      const cells = tr.querySelectorAll('th,td');
      if (!cells.length) continue;
      yield { head: tr === all[0], get height(){ return tr.offsetHeight; }, top: () => yOf(tr), push(px){
        cells.forEach(c => {
          const add = Math.max(0, +px || 0);
          const base = parseFloat(getComputedStyle(c).paddingTop) || 0;
          c.style.paddingTop = (base + add) + 'px';
          c.dataset.ppush = '1';
          c.dataset.ppushPx = String((+c.dataset.ppushPx || 0) + add);
        });
      } };
    }
  };
  breakTableRows(rows(), USABLE, STRIDE, headH);
}
