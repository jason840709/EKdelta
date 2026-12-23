import { editor, inPaperMode } from '../core/state.ts';
import { exact } from '../layout/pixel-ratio.ts';

/* CP90:CSS max-width 對 table 的 min-content 寬不一定生效。先以自然版面量測，
   僅對真正超出 #editor 的表格掛 data-pfit；縮排量按超出寬度／欄數計算，
   每輪分頁先清掉再重算，避免字級／主題／欄寬變更留下舊值。
   三個函式都可以只處理指定的表格（例如剛改過的那幾個）；不指定就是全部。 */
type Tables = Iterable<Element>;
const allTables = (): Element[] => [...editor.querySelectorAll('table.md-table')];
export function fitWidePaperTables(tables: Tables = allTables()){
  const all = [...tables];
  for (const table of all) if ((table as HTMLElement).dataset.pfit !== undefined){
    delete (table as HTMLElement).dataset.pfit; (table as HTMLElement).style.removeProperty('--pfit-x');
  }
  if (!inPaperMode() || !all.length) return;
  const maxW = exact(editor.getBoundingClientRect().width), widthOf = (table: Element) => exact(table.getBoundingClientRect().width);
  /* 先量完再縮，才不會縮一個就重排一次；表格各在自己的段落裡，寬度互不影響。 */
  const wide = all.filter(table => (table as HTMLElement).dataset.tpage !== 'single')   // CP119:單頁模式由自己的寬高聯合適配接手
    .map(table => ({ table, width: widthOf(table) })).filter(({ width }) => width > maxW + 0.5);
  for (let { table, width } of wide){
    const rows = Array.from(((table as HTMLElement) as any).rows || []);
    const cols = Math.max(1, ...rows.map((row: any): number => (Array.from(row.cells || []) as any[])
      .reduce((n: number, cell: any) => n + (cell.colSpan || 1), 0)));
    const first = table.querySelector('th,td');
    let pad = parseFloat(first ? getComputedStyle(first).paddingLeft : '15') || 15;
    (table as HTMLElement).dataset.pfit = '1';
    for (let i = 0; i < 4; i++){
      pad = Math.max(4, pad - Math.max(0, width - maxW) / (2 * cols) - 0.25);
      (table as HTMLElement).style.setProperty('--pfit-x', pad + 'px');
      width = widthOf(table);
      if (width <= maxW + 0.5) break;
    }
  }
}
export function clearPaperTableFits(tables: Tables = allTables()){
  for (const table of tables){
    ['--tbl-auto-width','--tbl-auto-font','--tbl-auto-line','--tbl-auto-pad-x','--tbl-auto-pad-y','--tbl-auto-margin'].forEach(k => (table as HTMLElement).style.removeProperty(k));
    delete (table as HTMLElement).dataset.tsingleOk; delete (table as HTMLElement).dataset.tsingleFailed; delete (table as HTMLElement).dataset.tsingleProfile;
    const b = table.closest('.block'); if (b){ delete (b as HTMLElement).dataset.tsingleOk; delete (b as HTMLElement).dataset.tsingleFailed; }
    if ((table as HTMLElement).dataset.pcols) clearColumns(table as HTMLTableElement);
  }
}

/* 欄寬。放不下、要換行的表格，每一欄分到多寬，規範沒有寫死，Safari 和 Chrome 算法不同，換行位置就跟著不同。
   統一照 Chrome 的算法：每欄先拿最窄需要的寬度，剩下的依「一行寫完要多寬」與「最窄」的差來分。
   先用一個看不見的小表格量一次，瀏覽器本來就這樣分的話什麼都不做，否則由這裡算好寫進去。使用者自己拉過欄寬的、有合併儲存格的不處理。 */
function clearColumns(table: HTMLTableElement): void {
  delete table.dataset.pcols;
  for (const name of ['width', 'table-layout']) table.style.removeProperty(name);
  for (const cell of table.rows[0]?.cells ?? []) cell.style.removeProperty('width');
}
const portion = (narrow: number[], wide: number[], width: number): number[] => { const least = sum(narrow), most = sum(wide); return narrow.map((n, i) => n + (wide[i] - n) * Math.max(0, width - least) / (most - least)); };
const sum = (all: number[]): number => all.reduce((a, b) => a + b, 0);
let agrees: boolean | undefined;
/** 這個瀏覽器分配欄寬的算法是不是和 portion 相同。整個使用期間只量一次。 */
function browserAgrees(): boolean {
  if (agrees !== undefined) return agrees;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:400px;font:16px/1.5 serif';
  probe.innerHTML = '<table style="border-collapse:collapse;max-width:100%"><tr>' + ['欄位', '這一格的說明比較長，一定要換行才放得下，所以會被壓縮。', 'signal ratio of the lock-in amplifier'].map((text) => `<td style="padding:5px 15px">${text}</td>`).join('') + '</tr></table>';
  document.body.appendChild(probe);
  const table = probe.firstElementChild as HTMLTableElement, widths = () => [...table.rows[0].cells].map((cell) => cell.getBoundingClientRect().width), natural = widths(), total = table.getBoundingClientRect().width;
  table.style.maxWidth = 'none'; table.style.width = 'max-content'; const wide = widths(); table.style.width = 'min-content'; const narrow = widths();
  probe.remove();
  return (agrees = portion(narrow, wide, total).every((width, i) => Math.abs(width - natural[i]) < 0.1));
}
export function settleColumns(tables: Tables): void {
  if (browserAgrees()) return;
  const list = ([...tables] as HTMLTableElement[]).filter((table) => table.dataset.tcols !== '1' && !table.style.width && table.rows.length &&
    [...table.rows].every((row) => row.cells.length === table.rows[0].cells.length) && !table.querySelector('table,[colspan],[rowspan]'));
  if (!list.length) return;
  const columns = () => list.map((table) => [...table.rows[0].cells].map((cell) => exact(cell.getBoundingClientRect().width)));
  const widths = list.map((table) => exact(table.getBoundingClientRect().width));
  const at = (width: string) => {
    for (const { style } of list) { style.setProperty('width', width, 'important'); style.setProperty('max-width', 'none', 'important'); }
    return columns();
  };
  const widest = at('max-content'), narrowest = at('min-content');
  list.forEach((table, k) => {
    table.style.removeProperty('width'); table.style.removeProperty('max-width');
    const most = sum(widest[k]), least = sum(narrowest[k]), width = widths[k];
    if (width >= most || most <= least) return;                  // 不必換行：每欄就是自己的寬度，各瀏覽器相同
    const shares = portion(narrowest[k], widest[k], width);
    table.dataset.pcols = '1';
    table.style.width = width + 'px'; table.style.tableLayout = 'fixed';
    [...table.rows[0].cells].forEach((cell, i) => { cell.style.width = exact(shares[i]) + 'px'; });
  });
}
/* CP119:以真實 DOM 高度逐級搜尋「最少壓縮且能放進一個完整版心」的方案。
   順序刻意先改寬度／margin／cell padding／line-height，最後才降字級；不用 transform，
   因此分頁、選取、PDF clone 與點擊幾何都讀到同一個真實盒模型。 */
export function fitSinglePagePaperTables(USABLE, tables: Tables = allTables()){
  if (!inPaperMode()) return;
  const target = USABLE * .975;
  const profiles = [
    {font:1.00,line:0,   x:-1,y:-1,margin:0},
    {font:1.00,line:1.50,x:10,y:3, margin:.65},
    {font:1.00,line:1.35,x:8, y:2, margin:.45},
    {font:.95,line:1.25,x:7, y:1, margin:.35},
    {font:.90,line:1.15,x:6, y:1, margin:.30},
    {font:.85,line:1.05,x:5, y:0, margin:.25},
    {font:.80,line:1.00,x:4, y:0, margin:.20},
    {font:.75,line:.95, x:3, y:0, margin:.15}
  ];
  for (const table of tables){
    if ((table as HTMLElement).dataset.tpage !== 'single') continue;
    const block = table.closest('.block');
    if (!block) continue;
    const manualFont = (+(table as HTMLElement).dataset.tfont || 0) / 100;
    const manualLine = +(table as HTMLElement).dataset.tline || 0;
    const manualX = (table as HTMLElement).dataset.tpadx === undefined ? -1 : +(table as HTMLElement).dataset.tpadx;
    const manualY = (table as HTMLElement).dataset.tpady === undefined ? -1 : +(table as HTMLElement).dataset.tpady;
    (table as HTMLElement).style.setProperty('--tbl-auto-width', (+(table as HTMLElement).dataset.twidth || 100) + '%');
    let ok = false, used = -1;
    for (let i=0;i<profiles.length;i++){
      const p = profiles[i];
      const f = Math.min(manualFont || 1, p.font);
      (table as HTMLElement).style.setProperty('--tbl-auto-font', String(f));
      const ln = p.line ? (manualLine ? Math.min(manualLine,p.line) : p.line) : manualLine;
      if (ln) (table as HTMLElement).style.setProperty('--tbl-auto-line', String(ln)); else (table as HTMLElement).style.removeProperty('--tbl-auto-line');
      const px = p.x >= 0 ? (manualX >= 0 ? Math.min(manualX,p.x) : p.x) : manualX;
      const py = p.y >= 0 ? (manualY >= 0 ? Math.min(manualY,p.y) : p.y) : manualY;
      if (px >= 0) (table as HTMLElement).style.setProperty('--tbl-auto-pad-x', px + 'px'); else (table as HTMLElement).style.removeProperty('--tbl-auto-pad-x');
      if (py >= 0) (table as HTMLElement).style.setProperty('--tbl-auto-pad-y', py + 'px'); else (table as HTMLElement).style.removeProperty('--tbl-auto-pad-y');
      if (p.margin) (table as HTMLElement).style.setProperty('--tbl-auto-margin', p.margin + 'em auto'); else (table as HTMLElement).style.removeProperty('--tbl-auto-margin');
      const cs = getComputedStyle(table);
      const h = table.getBoundingClientRect().height + (parseFloat(cs.marginTop)||0) + (parseFloat(cs.marginBottom)||0);
      if (h <= target + .5){ ok = true; used = i; break; }
    }
    if (ok){
      (table as HTMLElement).dataset.tsingleOk = '1'; (table as HTMLElement).dataset.tsingleProfile = String(used);
      (block as HTMLElement).dataset.tsingleOk = '1';
    } else {
      (table as HTMLElement).dataset.tsingleFailed = '1'; (block as HTMLElement).dataset.tsingleFailed = '1';
    }
  }
}
/** 沿用上次縮放結果的表格與圖片：標記重貼一次，屬性的先後才會和重新縮放時一樣。 */
export function relabelFits(){
  for (const el of editor.querySelectorAll<HTMLElement>('[data-pfit],[data-tsingle-ok],[data-tsingle-failed],[data-pcap]')){
    for (const name of ['pfit', 'tsingleOk', 'tsingleProfile', 'tsingleFailed', 'pcap']){
      const value = el.dataset[name];
      if (value !== undefined){ delete el.dataset[name]; el.dataset[name] = value; }
    }
  }
}
