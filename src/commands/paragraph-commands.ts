import { structuredRerenderBounds } from '../editor/rerender-range.ts';
import { inlineDiffWindow, inlineRestoreRenderedSelection } from './inline-commands.ts';
import { applyListIndent } from './list-indent.ts';
import {
  inlineParagraphSelectionContext,
  peReplaceRange,
  srcReplaceRange,
  srcWrap,
} from './replace-range.ts';
import { caretOffsetIn, setCaret } from '../core/caret.ts';
import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  paperEditContextValid,
  peIndex,
  tableEdit,
} from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  $,
  activeIndex,
  blocks,
  composing,
  editor,
  setActiveIndex,
  setSuppressSel,
  settings,
  srcview,
  suppressSel,
  undoStack,
} from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import {
  activate,
  commitMathEdit,
  deactivate,
  insertBlockAfter,
  onEdited,
} from '../editor/block-lifecycle.ts';
import {
  blockCommandRestoreStructuredRange,
  blockCommandSelectionTouchesCode,
  blockCommandSetRawRange,
  captureBlockCommandSelection,
  paragraphFormatParts,
  restoreBlockCommandSelection,
} from '../editor/block-selection.ts';
import { containerEdit } from '../editor/containers/editing.ts';
import { pushUndo } from '../editor/history.ts';
import { paragraphBindingMessage } from '../editor/paragraph-binding.ts';
import { blockElOf, blockIndexOf, offsetInBlock } from '../editor/rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { clamp } from '../markdown/format/ranges.ts';
import {
  noIndentBodyToRaw,
  noIndentParts,
  noIndentRawToBody,
  noIndentToggleRaw,
  noIndentable,
} from '../markdown/indent.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import {
  structuredBlockParts,
  structuredListBounds,
  structuredNormalizeOrderedRegion,
} from '../markdown/structured-lines.ts';
import { enterTableEdit, exitTableEdit } from '../tables/exact-table.ts';
import { finishPaperEdit, livePaperEdit, paperEditSyncFromTextarea } from '../thesis/page-edit.ts';

export function paragraphHeadingRaw(raw,level){
  const p=paragraphFormatParts(raw),body=p.heading?p.heading.content:p.content;
  return p.prefix+(level>0?'#'.repeat(Math.min(6,level))+' ':'')+body;
}
export function paragraphListRaw(raw,kind){
  const p=paragraphFormatParts(raw),list=p.containers.filter(c=>c.kind!=='quote').pop();
  const marker=kind==='ol'?'1.':kind==='task'?'- [ ]':'-';
  if(!list)return p.prefix+marker+' '+p.content;
  let replacement='';
  if(list.kind!==kind){
    const bullet=kind==='task'&&list.kind==='ul'?list.marker:kind==='ul'&&list.kind==='task'?list.marker:marker;
    replacement=bullet+list.gap+(kind==='task'&&list.kind==='ul'?'[ ]'+list.taskGap:'');
  }
  return p.raw.slice(0,list.start)+replacement+p.raw.slice(list.end);
}
export function paragraphQuoteRaw(raw){
  const p=paragraphFormatParts(raw),q=p.containers.find(c=>c.kind==='quote');
  return q?p.raw.slice(0,q.start)+p.raw.slice(q.end):'> '+p.raw;
}
export function blockCommandMapSelection(before,after,sel){
  const a=paragraphFormatParts(before),b=paragraphFormatParts(after);
  const aBody=a.heading?a.heading.content:a.content,bBody=b.heading?b.heading.content:b.content;
  const d=inlineDiffWindow(before,after),delta=d.text.length-(d.end-d.start);
  const diffMap=p=>p<d.start?p:p>=d.end?p+delta:d.start+Math.min(p-d.start,d.text.length);
  /* Heading prefix and closing hashes may change together. Their shared body
     is a separate unchanged interval, not part of one large replacement. */
  const map=p=>clamp(aBody===bBody&&p>=a.bodyStart&&p<=a.bodyEnd?b.bodyStart+p-a.bodyStart:diffMap(p),0,after.length);
  return {...sel,start:map(sel.start),end:map(sel.end)};
}
export function blockCommandAllowed(raw,i){
  const protectedKinds=['code','math','table','html','meta'];
  let kind=blockType(noIndentParts(raw).body);
  const syntax=paragraphFormatParts(raw),last=syntax.containers[syntax.containers.length-1];
  if(last&&!syntax.heading){
    const innerKind=blockType(noIndentParts(raw.slice(last.end)).body);
    if(protectedKinds.includes(innerKind))kind=innerKind;
  }
  if(!protectedKinds.includes(kind))return true;
  /* An indented list source line can belong to a rendered parent list. A
     standalone indented code line must keep its literal text. */
  const part=structuredBlockParts(raw);
  if(kind==='code'&&part&&part.isList){
    const api=containerEdit,ctx=api&&api.contextFor?api.contextFor(i,part.contentStart):null;
    const bounds=structuredListBounds(i);
    if(ctx){if(ctx.ownerType==='list_item'&&['paragraph','heading'].includes(ctx.leafType))return true;}
    else if(bounds&&bounds.start<i)return true;
  }
  toast(TT('請選取一般文字；程式碼與公式區塊不能套用這個格式。','Select ordinary text; this format is unavailable in code and math blocks.'));return false;
}
export function transformBlock(fn){
  if (settings.srcmode) return toast('請先離開原始碼模式');
  if(blockCommandSelectionTouchesCode()){toast(TT('請選取一般文字；程式碼與公式區塊不能套用這個格式。','Select ordinary text; this format is unavailable in code and math blocks.'));return false;}
  if(typeof composing!=='undefined'&&composing)return false;
  const pe = $('#pe-text');
  if (pe && peIndex >= 0 && document.activeElement === pe){
    if(typeof paperEditContextValid==='function'&&!paperEditContextValid())return false;
    const cur=pe.value;if(!blockCommandAllowed(cur,peIndex))return false;
    const next=fn(cur);if(next===cur)return false;
    const selection=blockCommandMapSelection(cur,next,{start:pe.selectionStart,end:pe.selectionEnd,backward:pe.selectionDirection==='backward'});
    const d=inlineDiffWindow(cur,next);peReplaceRange(d.start,d.end,d.text);
    pe.setSelectionRange(selection.start,selection.end,selection.backward?'backward':'forward');
    paperEditSyncFromTextarea();return true;
  }
  let selection=captureBlockCommandSelection();
  if(selection&&selection.stale){paragraphBindingMessage();return false;}
  if(selection&&selection.crossBlock){
    const paragraph=typeof inlineParagraphSelectionContext==='function'?inlineParagraphSelectionContext(getSelection()):null;
    if(paragraph&&paragraph.crossBlock)paragraphBindingMessage('crossSource');
    else toast(TT('請只選取同一段落內的文字','Select text within a single paragraph'));
    return false;
  }
  let i=selection?selection.i:activeIndex;
  if(mathEditEl&&mathEditInfo){
    if(!editContextValid(mathEditInfo,mathEditInfo.i))return false;
    if(i<0)i=mathEditInfo.i;
    if(commitMathEdit()===false)return false;
  }
  if(i<0||!editor.children[i]){toast('請先點入段落');return false;}
  let el=editor.children[i];
  if(activeIndex===i&&el.classList.contains('active'))blocks[i]=getRawText(el);
  const cur=blocks[i]??'';
  if(!blockCommandAllowed(cur,i))return false;
  const next=fn(cur);if(next===cur)return false;
  selection=selection||{i,start:cur.length,end:cur.length,backward:false,rendered:activeIndex!==i};
  const mapped=blockCommandMapSelection(cur,next,selection);
  /* activate's CP162 adapter detaches the whole projected container before the
     model changes; it must receive the selected source index, not its root. */
  activate(i,selection.end);el=editor.children[i];
  blockCommandSetRawRange(el,selection);
  pushUndo();
  if(typeof undoStack!=='undefined'&&undoStack.length)undoStack[undoStack.length-1].blockSelection={...selection};
  blocks[i]=next;
  setActiveIndex(-1);el.className='block';el.innerHTML=renderBlockHTML(next);
  const part=structuredBlockParts(next),old=structuredBlockParts(cur);
  if(part&&part.isList&&(!old||old.type!==part.type)){
    const bounds=structuredNormalizeOrderedRegion(i);structuredRerenderBounds(bounds);
  }
  const value=blocks[i]??next,finalSelection=blockCommandMapSelection(next,value,mapped);
  setSuppressSel(suppressSel + 1);
  if(!selection.rendered){
    setActiveIndex(i);el.className=activeClassFor(value);el.textContent=value;blockCommandSetRawRange(el,finalSelection);
  }else if(blockCommandRestoreStructuredRange(i,finalSelection)){
    /* Keep this selected content host alive while CP162's projection is idle. */
  }else if(!inlineRestoreRenderedSelection(el,value,finalSelection.start,finalSelection.end)){
    restoreBlockCommandSelection(finalSelection);
  }else if(finalSelection.backward){
    const sel=getSelection();if(sel&&sel.setBaseAndExtent&&sel.rangeCount){const r=sel.getRangeAt(0);sel.setBaseAndExtent(r.endContainer,r.endOffset,r.startContainer,r.startOffset);}
  }
  requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));
  onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
}
export const stripPrefix = s => paragraphHeadingRaw(s,0);
export const cmdHeading = n => () => transformBlock(s => paragraphHeadingRaw(s,n));
export const cmdQuote = () => transformBlock(paragraphQuoteRaw);
export const cmdUL    = () => transformBlock(s => paragraphListRaw(s,'ul'));
export const cmdOL    = () => transformBlock(s => paragraphListRaw(s,'ol'));
export const cmdTask  = () => transformBlock(s => paragraphListRaw(s,'task'));
export function insertParagraphSyntax(text){
  if (settings.srcmode){ srcWrap(text, ''); return; }
  let i = activeIndex;
  if (i < 0){
    const el = blockElOf(getSelection().anchorNode);
    i = el ? blockIndexOf(el) : blocks.length - 1;
  }
  pushUndo();
  deactivate(true);
  insertBlockAfter(i, text);
  activate(i + 1, text.length);
  onEdited();
}
export const cmdHR    = () => insertParagraphSyntax('---');
/* 表格:Markdown 式「幾列 × 幾欄」格線選擇器(⌥⌘T / 段落選單) */
export const cmdTable = () => showGridPicker();
export function captureTableInsertBookmark(){
  if (settings.srcmode) return { kind:'source', s:srcview.selectionStart, e:srcview.selectionEnd };
  const pe = $('#pe-text');
  if (pe && peIndex >= 0 && document.activeElement === pe) return { kind:'paper', i:peIndex };
  if (tableEdit) return { kind:'block', i:tableEdit.i };
  let i = activeIndex;
  if (i < 0){
    const sel = getSelection(), el = sel && sel.rangeCount ? blockElOf(sel.anchorNode) : null;
    if (el) i = blockIndexOf(el);
  }
  if (i < 0) i = Math.max(0, blocks.length - 1);
  return { kind:'block', i };
}
export function showGridPicker(){
  const gp = $('#grid-picker');
  const cells = gp.querySelector('.gp-cells'), label = gp.querySelector('.gp-label');
  const ROWS = 6, COLS = 8;
  gp._bookmark = captureTableInsertBookmark();
  if (!cells.children.length){
    for (let r = 1; r <= ROWS; r++) for (let c = 1; c <= COLS; c++){
      const d = document.createElement('div');
      d.className = 'gp-c'; d.dataset.r = (r as any); d.dataset.c = (c as any);
      cells.appendChild(d);
    }
    let cur = { r:3, c:3 };
    const paint = () => {
      [...cells.children].forEach(d => d.classList.toggle('on', +d.dataset.r <= cur.r && +d.dataset.c <= cur.c));
      label.textContent = cur.r + ' 列 × ' + cur.c + ' 欄';
    };
    cells.addEventListener('mousedown', e => { if (e.target.closest('.gp-c')){ e.preventDefault(); e.stopPropagation(); } });
    cells.addEventListener('mousemove', e => {
      const d = e.target.closest('.gp-c');
      if (d){ cur = {r:+d.dataset.r,c:+d.dataset.c}; paint(); }
    });
    cells.addEventListener('click', e => {
      const d = e.target.closest('.gp-c'); if (!d) return;
      const bookmark = gp._bookmark;
      hideGridPicker(); insertTableOfSize(+d.dataset.r,+d.dataset.c,bookmark);
    });
    gp._paint = paint;
  }
  gp._paint(); gp.classList.remove('gp-hidden');
  let x = innerWidth/2-95, y = innerHeight/2-110;
  const sel = getSelection();
  if (sel.rangeCount){ const r=sel.getRangeAt(0).getBoundingClientRect(); if (r && (r.left||r.top)){x=r.left;y=r.bottom+8;} }
  gp.style.left=Math.max(8,Math.min(x,innerWidth-200))+'px';
  gp.style.top=Math.max(8,Math.min(y,innerHeight-220))+'px';
  setTimeout(()=>document.addEventListener('mousedown',gpAway,{once:true,capture:true}),0);
}
export function gpAway(e){
  if (!e.target.closest || !e.target.closest('#grid-picker')) hideGridPicker();
  else setTimeout(()=>document.addEventListener('mousedown',gpAway,{once:true,capture:true}),0);
}
export function hideGridPicker(){ $('#grid-picker').classList.add('gp-hidden'); }
export function insertTableOfSize(rows, cols, bookmark){
  rows=Math.max(1,Math.min(30,Number(rows)||1)); cols=Math.max(1,Math.min(30,Number(cols)||1));
  const header='| '+Array.from({length:cols},(_,i)=>'欄位'+(i+1)).join(' | ')+' |';
  const aline='| '+Array(cols).fill('---').join(' | ')+' |';
  const body=Array(Math.max(0,rows-1)).fill('| '+Array(cols).fill('').join(' | ')+' |');
  const raw=[header,aline,...body].join('\n');
  bookmark=bookmark||captureTableInsertBookmark();
  if (bookmark.kind==='source' && settings.srcmode){
    const v=srcview.value, s=clamp(bookmark.s,0,v.length), e=clamp(bookmark.e,s,v.length);
    const pre=s>0 && v[s-1]!=='\n'?'\n':'', post=e<v.length && v[e]!=='\n'?'\n':'';
    const native=srcReplaceRange(s,e,pre+raw+post);
    const a=s+pre.length+2; srcview.setSelectionRange(a,a+'欄位1'.length); srcview.focus();
    if (!native) srcview.dispatchEvent(new Event('input',{bubbles:true}));
    return;
  }
  let i=Number.isFinite(bookmark.i)?bookmark.i:Math.max(0,blocks.length-1);
  if (bookmark.kind==='paper' && peIndex>=0) finishPaperEdit(true);
  commitMathEdit(); exitTableEdit(); deactivate(true);
  i=Math.max(0,Math.min(i,blocks.length-1));
  pushUndo(); insertBlockAfter(i,raw); onEdited();
  enterTableEdit(i+1,{r:0,c:0},true);
}
export const cmdCodeBlock = () => insertParagraphSyntax('```\n\n```');
export function cmdMathBlock(){
  if (settings.srcmode){ srcWrap('$$\n', '\n$$'); return; }
  let i = activeIndex;
  if (i < 0){
    const el = blockElOf(getSelection().anchorNode);
    i = el ? blockIndexOf(el) : blocks.length - 1;
  }
  pushUndo();
  deactivate(true);
  insertBlockAfter(i, '$$\n\n$$');
  activate(i + 1, 3);
  onEdited();
}

/* CP92:取消／恢復單一一般段落或引言內文的首行縮排。
   同一命令涵蓋 source textarea、Paper 浮動框、一般 active/raw 與渲染態；
   Markdown 只增刪隱藏標記，不把 CSS style 寫進使用者內容。 */
export function noIndentShiftOffset(off, before, after){
  const a = noIndentParts(before), b = noIndentParts(after);
  return noIndentBodyToRaw(b, noIndentRawToBody(a, off));
}
export function noIndentNotify(raw){ toast(noIndentParts(raw).on ? '已取消首行縮排' : '已恢復首行縮排'); }
export function cmdNoIndent(){
  if (settings.srcmode){
    const v = srcview.value;
    const pos = srcview.selectionStart;
    const a = v.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
    const z0 = v.indexOf('\n', pos);
    const z = z0 < 0 ? v.length : z0;
    const raw = v.slice(a, z);
    if (!noIndentable(raw)){ toast('此指令只適用一般段落或引言文字'); return; }
    const next = noIndentToggleRaw(raw);
    const ss = noIndentShiftOffset(srcview.selectionStart - a, raw, next);
    const ee = noIndentShiftOffset(srcview.selectionEnd - a, raw, next);
    const native = srcReplaceRange(a, z, next);              // CP105:原生可復原置換
    srcview.setSelectionRange(a + ss, a + ee);
    if (!native) srcview.dispatchEvent(new Event('input', { bubbles:true }));
    noIndentNotify(next);
    return;
  }
  const pe = $('#pe-text');
  if (peIndex >= 0 && document.activeElement === pe){
    const raw = pe.value;
    if (!noIndentable(raw)){ toast('此指令只適用一般段落或引言文字'); return; }
    const next = noIndentToggleRaw(raw);
    const ss = noIndentShiftOffset(pe.selectionStart, raw, next);
    const ee = noIndentShiftOffset(pe.selectionEnd, raw, next);
    const native = peReplaceRange(0, raw.length, next);
    pe.setSelectionRange(ss, ee);
    if (!native) livePaperEdit();
    noIndentNotify(next);
    return;
  }
  if (tableEdit){ toast('此指令只適用一般段落或引言文字'); return; }
  let i = activeIndex;
  if (mathEditEl && mathEditInfo){ i = mathEditInfo.i; commitMathEdit(); }
  if (i < 0){
    const sel = getSelection();
    const el0 = sel && sel.anchorNode ? blockElOf(sel.anchorNode) : null;
    if (el0) i = blockIndexOf(el0);
  }
  if (i < 0 || i >= blocks.length){ toast('請先點入段落'); return; }
  const el = editor.children[i];
  const active = i === activeIndex && el && el.classList.contains('active');
  const raw = active ? getRawText(el) : (blocks[i] ?? '');
  if (!noIndentable(raw)){ toast('此指令只適用一般段落或引言文字'); return; }
  const next = noIndentToggleRaw(raw);
  const off = active ? caretOffsetIn(el) : null;
  let vis = null;
  if (!active){
    const sel = getSelection();
    if (sel && sel.rangeCount && el && el.contains(sel.anchorNode))
      vis = offsetInBlock(el, sel.anchorNode, sel.anchorOffset);
  }
  pushUndo();
  blocks[i] = next;
  setSuppressSel(suppressSel + 1);
  if (active){
    el.textContent = next;
    el.className = activeClassFor(next);
    setCaret(el, noIndentShiftOffset(off, raw, next));
  } else if (el){
    el.innerHTML = renderBlockHTML(next);
    if (vis != null) setCaret(el, vis);
  }
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  onEdited(); Workbench.updateBlockInfo(); schedulePaginate();
  noIndentNotify(next);
}

/* 標題升降級(⌘= / ⌘-):段落 ↔ H6 ↔ … ↔ H1 形成可逆階梯 */
export const cmdHeadingUp = () => transformBlock(s => {
  const p=paragraphFormatParts(s),level=p.heading?p.heading.level:0;
  return level===1?s:paragraphHeadingRaw(s,level>1?level-1:6);
});
export const cmdHeadingDown = () => transformBlock(s => {
  const p=paragraphFormatParts(s),level=p.heading?p.heading.level:0;
  return level?paragraphHeadingRaw(s,level<6?level+1:0):s;
});
export const cmdIndent   = () => { if (!applyListIndent(false)) toast('此指令只適用清單'); };
export const cmdOutdent  = () => { if (!applyListIndent(true))  toast('此清單已在最外層，或目前不是清單'); };
