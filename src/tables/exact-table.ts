import { cp162DEdit, setCp162DEdit, setTableEdit, tableEdit } from '../core/edit-state.ts';
import { activeFile } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  blocks,
  editor,
  losslessEnabled,
  setActiveIndex,
  setSuppressSel,
  suppressSel,
} from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import {
  losslessActiveDoc,
  losslessDecorateEditor,
  losslessDocs,
  losslessNormalized,
  losslessSyncTimer,
  setLosslessLastError,
  setLosslessLastMode,
  setLosslessSyncTimer,
} from '../document/lossless-bridge.ts';
import { txnEnabled, txnRecordFromRawChange } from '../document/transactions.ts';
import { commitMathEdit, deactivate, onEdited } from '../editor/block-lifecycle.ts';
import { cp162Schedule, cp162SuspendForBlock } from '../editor/containers/projection.ts';
import { markUndoPlace, pushUndo } from '../editor/history.ts';
import { hideTblLayout, hideTblMenu } from '../editor/popups.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { cp162DScanTableLine, cp162DTableEligible } from '../markdown/definitions.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { parseTableModel, splitTableRow, tableCodeEnds, tableMathSpanEnd } from '../markdown/table-syntax.ts';
import {
  exitTableEditLayer1,
  rebuildTableEditBase,
  syncTableFromDOMBase,
  twTableAtBase,
} from './table-columns.ts';
import { focusTableCell, tableEditHTML } from './table-dom.ts';
import { enterTableEditBase } from './table-model.ts';

export function cp162DTableSyntax(raw){
  raw=String(raw==null?'':raw);const lines=raw.split('\n'),scans=lines.map(cp162DScanTableLine),head=scans[0]||cp162DScanTableLine(''),delim=scans[1]||cp162DScanTableLine('');
  const modelRows=[0,...Array(Math.max(0,lines.length-2)).keys()].map((_,idx)=>idx===0?0:idx+1);
  return {raw,lines,scans,head,delim,modelLine:[0,...lines.slice(2).map((_,i)=>i+2)],outerLeft:head.outerLeft,outerRight:head.outerRight};
}
function cp162DTickMode(row){
  return row.filter(value => String(value).includes('`')).length > 1 ? 'loose' : 'normal';
}
function cp162DEscapeCell(text, touchesPipe=false, ticks='normal'){
  const raw = String(text ?? ''), codes = ticks === 'literal' ? null : tableCodeEnds(raw);
  let out = '';
  for (let i = 0; i < raw.length; i++){
    const ch = raw[i];
    const end = ch === '$' ? tableMathSpanEnd(raw,i) : codes?.get(i);
    if (end > i){
      // Math is literal; code permits table-level slash/pipe escapes,
      // but its own pipes do not need escaping.
      const span = raw.slice(i, end);
      out += ch === '$' ? span : span.replace(/\\(?=[\\|]|`+$)/g, '\\\\');
      i = end - 1;
    } else if (ch === '\\'){
      // A compact row has no space between the cell and its separator.
      const next = raw[i+1];
      out += next === '\\' || next === '|' || next === '`' || (!next && touchesPipe) ? '\\\\' : '\\';
    } else if (ch === '`' && (ticks !== 'normal' || raw[i-1] === '\\')){
      out += '\\`';
    } else out += ch === '|' ? '\\|' : ch;
  }
  return out;
}
function cp162DAlignToken(old,a){
  const dash=Math.max(3,(String(old).match(/-/g)||[]).length),d='-'.repeat(dash);
  return a==='center'?':'+d+':':a==='right'?d+':':a==='left'?':'+d:d;
}
function cp162DCellRawFromDOM(cell){return cell.textContent.replace(/\n+/g,' ').trim();}
export function cp162DExactTableRaw(raw,model){
  const syn=cp162DTableSyntax(raw),repls=[];
  // 表頭決定畫面有幾格。短列補出的空格沒輸入時，和長列多出來的原文一樣，維持原狀。
  // 只有表頭時，編輯器提供的空白輸入列要等真正填字才寫回。
  const placeholder = syn.modelLine.length === 1 && model.rows.length === 2 && model.rows[1].every(v => !v);
  if(!placeholder && model.rows.length!==syn.modelLine.length)return cp162DSerializeTable(model,syn);
  for(let r=0;r<syn.modelLine.length;r++){
    const li=syn.modelLine[r],scan=syn.scans[li];
    // A dangling delimiter must never pair across edited cell boundaries.
    const ticks = cp162DTickMode(model.rows[r]);
    for(let c=0;c<model.rows[r].length;c++){
      const cell=scan.cells[c],old=scan.values[c]??'',neu=String(model.rows[r][c]??'');
      if (!cell && neu) return cp162DSerializeTable(model,syn);
      if (cell && neu !== old){
        const compact = scan.line[cell.end] === '|';
        repls.push({line:li, start:cell.start, end:cell.end, text:cp162DEscapeCell(neu,compact,ticks),
                    value:neu, compact, row:r});
      }
    }
  }
  for(let c=0;c<model.align.length;c++){
    const cell=syn.delim.cells[c],old=(()=>{const t=syn.delim.values[c]||'';const L=t.startsWith(':'),R=t.endsWith(':');return L&&R?'center':R?'right':L?'left':'';})();
    if(cell&&(model.align[c]||'')!==old)repls.push({line:1,start:cell.start,end:cell.end,text:cp162DAlignToken(cell.raw,model.align[c]||'')});
  }
  const grouped=new Map();for(const x of repls){if(!grouped.has(x.line))grouped.set(x.line,[]);grouped.get(x.line).push(x);}
  const lines = syn.lines.slice();
  for (const [li, rs] of grouped){
    rs.sort((a,b) => b.start - a.start);
    const apply = literal => {
      let line = syn.lines[li];
      for (const x of rs){
        const text = literal && x.value.includes('`')
          ? cp162DEscapeCell(x.value, x.compact, 'literal') : x.text;
        line = line.slice(0, x.start) + text + line.slice(x.end);
      }
      return line;
    };
    lines[li] = apply(false);
    if (li !== 1 && lines[li].includes('`')){
      // A lone delimiter in an *unchanged* cell can claim even a paired
      // delimiter in this edit. Quote the edited cell at table level in
      // that case; the inline renderer still receives its exact code.
      const read = splitTableRow(lines[li]), expected = model.rows[rs[0].row];
      if (read.length !== expected.length || read.some((v,c) => v !== expected[c]))
        lines[li] = apply(true);
    }
  }
  return lines.join('\n');
}
function cp162DStyleFromScan(scan){
  const c=scan.cells;if(!c.length)return {prefix:'',suffix:'',between:' | '};
  return {prefix:scan.line.slice(0,c[0].start),suffix:scan.line.slice(c[c.length-1].end),between:c.length>1?scan.line.slice(c[0].end,c[1].start):' | '};
}
function cp162DSerializeTable(model,syn){
  const nc=model.rows[0].length,headStyle=cp162DStyleFromScan(syn.head),bodyRef=syn.scans[2]||syn.head,bodyStyle=cp162DStyleFromScan(bodyRef),delStyle=cp162DStyleFromScan(syn.delim);
  const line = (row, st) => {
    const between = st.between || ' | ';
    const ticks = cp162DTickMode(row);
    const cells = row.map((value, i) =>
      cp162DEscapeCell(value, (i+1 < row.length ? between : st.suffix).startsWith('|'), ticks));
    return st.prefix + cells.join(between) + st.suffix;
  };
  const align=model.align.slice(0,nc);while(align.length<nc)align.push('');
  const dl=align.map((a,c)=>cp162DAlignToken(syn.delim.cells[c]?.raw||'---',a));
  const out=[line(model.rows[0],headStyle),line(dl,delStyle)];
  for(let r=1;r<model.rows.length;r++){
    const row = model.rows[r], style = syn.scans[r+1] ? cp162DStyleFromScan(syn.scans[r+1]) : bodyStyle;
    out.push(line(row, {...style, suffix:model.extraCells?.get(row) ?? style.suffix}));
  }
  return out.join('\n');
}

function cp162DCommitExact(reason){
  clearTimeout(losslessSyncTimer);setLosslessSyncTimer(null);
  const text=serialize(),file=activeFile(),doc=typeof losslessActiveDoc==='function'?losslessActiveDoc():null;
  if(file&&doc&&typeof losslessEnabled==='function'&&losslessEnabled()){
    const before=doc.serialize();doc.syncNormalized(losslessNormalized(text));
    if(typeof txnEnabled==='function'&&txnEnabled()&&typeof txnRecordFromRawChange==='function')txnRecordFromRawChange(file.id,before,doc,reason||'cp162d-exact');
    losslessDocs.set(file.id,doc);file.content=doc.serialize();setLosslessLastError('');setLosslessLastMode(doc.stats.mode+':'+(reason||'cp162d-exact'));losslessDecorateEditor();
  }else if(file)file.content=text;
}
function cp162DOnEditedExact(reason){
  cp162DCommitExact(reason);onEdited();clearTimeout(losslessSyncTimer);setLosslessSyncTimer(null);
}

export function enterTableEdit(i,focusCell?,skipUndo?){
  const raw=blocks[i]??'';
  if(!cp162DTableEligible(raw))return enterTableEditBase(i,focusCell,skipUndo);
  if(tableEdit&&tableEdit.i===i)return;
  commitMathEdit();exitTableEditLayer1();deactivate(true);if(!skipUndo)pushUndo();
  if(typeof cp162SuspendForBlock==='function')cp162SuspendForBlock(i);
  const el=editor.children[i];if(!el)return;
  const syntax = cp162DTableSyntax(raw), model = parseTableModel(raw);
  // 異動列欄時仍沿用同一個列陣列。多出表頭的原文跟著該列移動，不佔用可編輯欄位。
  const extraCells = new WeakMap();
  model.rows.forEach((row, r) => {
    const scan = syntax.scans[syntax.modelLine[r]];
    if (scan && scan.cells.length > row.length)
      extraCells.set(row, scan.line.slice(scan.cells[row.length - 1].end));
  });
  setTableEdit({i,el,model:{...model,extraCells},cell:focusCell||{r:0,c:0},cp162dExact:true,cp162dSyntax:syntax});
  if(!skipUndo)markUndoPlace({i,cell:{...tableEdit.cell}});
  setSuppressSel(suppressSel + 1);el.className='block table-editing cp162d-table-editing';el.innerHTML=tableEditHTML(tableEdit.model);
  const table=el.querySelector('table.md-table');if(table){table.classList.add('cp162d-md-table-exact');(table as HTMLElement).dataset.cp162dOrdinary='1';}
  el.querySelectorAll('[data-tact="singlePage"],[data-tact="layoutPanel"]').forEach(x=>x.remove());
  requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));focusTableCell(tableEdit.cell.r,tableEdit.cell.c,true);Workbench.updateBlockInfo();schedulePaginate();
}
export function syncTableFromDOM(){
  if(!tableEdit||!tableEdit.cp162dExact)return syncTableFromDOMBase();
  tableEdit.el.querySelectorAll('[data-r]').forEach(cell=>{const r=+cell.dataset.r,c=+cell.dataset.c;if(tableEdit.model.rows[r])tableEdit.model.rows[r][c]=cp162DCellRawFromDOM(cell);});
  const raw=blocks[tableEdit.i]??'';blocks[tableEdit.i]=cp162DExactTableRaw(raw,tableEdit.model);tableEdit.cp162dSyntax=cp162DTableSyntax(blocks[tableEdit.i]);
}
export function rebuildTableEdit(){
  if(!tableEdit||!tableEdit.cp162dExact)return rebuildTableEditBase();
  // 搬移前已讀回輸入。列欄數不變時，舊畫面仍是搬移前的順序。
  const m=tableEdit.model,r=Math.min(tableEdit.cell.r,m.rows.length-1),c=Math.min(tableEdit.cell.c,m.rows[0].length-1);
  blocks[tableEdit.i]=cp162DSerializeTable(m,tableEdit.cp162dSyntax);tableEdit.cp162dSyntax=cp162DTableSyntax(blocks[tableEdit.i]);
  setSuppressSel(suppressSel + 1);tableEdit.el.innerHTML=tableEditHTML(m);const table=tableEdit.el.querySelector('table.md-table');if(table){table.classList.add('cp162d-md-table-exact');table.dataset.cp162dOrdinary='1';}
  tableEdit.el.querySelectorAll('[data-tact="singlePage"],[data-tact="layoutPanel"]').forEach(x=>x.remove());requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));focusTableCell(r,c,true);cp162DOnEditedExact('cp162d-table-structure');
}
export function exitTableEdit(){
  if(!tableEdit||!tableEdit.cp162dExact)return exitTableEditLayer1();
  hideTblMenu();hideTblLayout();syncTableFromDOM();const {i,el}=tableEdit;setTableEdit(null);setSuppressSel(suppressSel + 1);el.className='block';el.innerHTML=renderBlockHTML(blocks[i]);requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));cp162DOnEditedExact('cp162d-table-commit');if(typeof cp162Schedule==='function')cp162Schedule();
}

export function twTableAt(target){const t=twTableAtBase(target);return t&&t.dataset.cp162dOrdinary==='1'?null:t;}

/* ----- definition and raw HTML editors ----- */
export function cp162DFinishEdit(commit=true){
  if(!cp162DEdit)return;const st=cp162DEdit;setCp162DEdit(null);setActiveIndex(-1);setSuppressSel(suppressSel + 1);
  st.el.className='block';st.el.innerHTML=renderBlockHTML(blocks[st.i]);requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));
  if(commit)cp162DOnEditedExact('cp162d-atomic-commit');if(typeof cp162Schedule==='function')cp162Schedule();
}
