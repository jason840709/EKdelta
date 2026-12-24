import { structuredRerenderBounds } from './rerender-range.ts';
import { setCaret } from '../core/caret.ts';
import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  setMathEditEl,
  setMathEditInfo,
} from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  blocks,
  editor,
  inPaperMode,
  setActiveIndex,
  setSuppressSel,
  settings,
  suppressSel,
  undoStack,
} from '../core/state.ts';
import { structuredLocalText } from '../document/current-text.ts';
import { activeClassFor } from './activation.ts';
import {
  activate,
  commitMathEdit,
  insertBlockAfter,
  onEdited,
  removeBlockAt,
  rerender,
} from './block-lifecycle.ts';
import { captureBlockCommandSelection, paragraphFormatParts } from './block-selection.ts';
import { cp162C2HandleBoundary, cp162C2HandleEnter } from './containers/editing.ts';
import { markUndoPlace, pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { structuredDeleteLocal } from './inline-math-edit.ts';
import { startPlainEdit } from './inline-text-edit.ts';
import {
  structuredCurrentRaw,
  structuredLocalCaret,
  structuredSelectionOffsets,
  structuredSetLocalText,
} from './local-text.ts';
import { hideMathPreview } from './math-preview.ts';
import { paperRawToDomPoint } from './rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { splitMarks } from '../markdown/format/cut.ts';
import { structuredListHeadingInfo } from '../markdown/list-structure.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import {
  structuredBlockParts,
  structuredEditRoot,
  structuredIndentColumns,
  structuredListSubtreeEnd,
  structuredNormalizeOrderedRegion,
  structuredPreviousListSibling,
  structuredSetOrderedNumber,
} from '../markdown/structured-lines.ts';
import { reveal } from './offscreen.ts';

/* CP152：將指定結構區塊保持在渲染態並打開內容編輯宿主。 */
export function openStructuredEdit(i, rawOff, skipUndo = true){
  const raw = blocks[i] ?? '';
  const part = structuredBlockParts(raw);
  const el = editor.children[i];
  if (!part || !el) return false;
  setSuppressSel(suppressSel + 1);
  el.className = 'block';
  el.innerHTML = renderBlockHTML(raw);
  setActiveIndex(-1);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  const root = structuredEditRoot(el, part.type);
  if (!root) return false;
  const listHeading = structuredListHeadingInfo(raw, part);
  const minContentStart = listHeading ? listHeading.rawContentStart : part.contentStart;
  const off = Math.max(minContentStart, Math.min(raw.length, rawOff == null ? raw.length : rawOff));
  /* CP154：用既有 raw→DOM 投影取得真正點擊位置，不再一律從 root 尾端猜測。
     這讓含粗體／連結等 token 的清單在縮排、合併後仍能回到原文字位置。 */
  let pt=null;
  try{pt=paperRawToDomPoint(el,raw,off);}catch(_){}
  const node=pt&&pt.node&&el.contains(pt.node)?pt.node:root;
  const nodeOff=pt&&Number.isFinite(pt.off)?pt.off:root.childNodes.length;
  return startPlainEdit(el, i, node, nodeOff, off, skipUndo, true);
}
export function structuredFocusRawRange(i, rawStart, rawEnd=rawStart){
  if(!openStructuredEdit(i,rawEnd,true)||!mathEditEl||!mathEditInfo)return false;
  const text=structuredLocalText(mathEditEl,mathEditInfo);
  const a=Math.max(0,Math.min(text.length,(Number(rawStart)||0)-mathEditInfo.start));
  const b=Math.max(0,Math.min(text.length,(Number(rawEnd)||0)-mathEditInfo.start));
  structuredSetLocalText(mathEditEl,mathEditInfo,text,Math.min(a,b),Math.max(a,b));
  return true;
}
export function structuredCompatiblePrevious(i,part){
  if(i<=0||!part)return -1;
  const p=structuredBlockParts(blocks[i-1] ?? '');
  if(!p)return -1;
  if(part.type==='quote')return p.type==='quote'?i-1:-1;
  return part.isList&&p.isList&&p.type===part.type&&p.depth===part.depth?i-1:-1;
}
/* CP154：結構邊界刪除只有一個 model-first 入口。空項目回到前一項時直接刪除
   current block 並重開前一個渲染宿主；不再經過 empty plain block → handleBackspace()
   → activate(raw) 的三段式路徑，因此上一項不會露出 `1. `／`> ` 原始碼。 */
export function structuredBoundaryDeleteBase(e,info){
  if(!mathEditEl||!info||!info.structType||(e.key!=='Backspace'&&e.key!=='Delete'))return false;
  const sr=structuredSelectionOffsets(mathEditEl,info); if(!sr)return false;
  if(sr.start!==sr.end)return structuredDeleteLocal(e,info);
  const local=structuredLocalText(mathEditEl,info);
  if((e.key==='Backspace'&&sr.start>0)||(e.key==='Delete'&&sr.end<local.length))return structuredDeleteLocal(e,info);
  const current=structuredCurrentRaw(info),part=structuredBlockParts(current); if(!part)return false;
  const fullRawPos=info.start+sr.start;
  if(e.key==='Backspace'){
    if(fullRawPos>part.contentStart){
      e.preventDefault(); commitMathEdit(); structuredFocusRawRange(info.i,fullRawPos,fullRawPos); return true;
    }
    e.preventDefault();
    blocks[info.i]=current; commitMathEdit();
    const i=info.i,now=structuredBlockParts(blocks[i] ?? '')||part;
    if(!now.content.length){
      const prev=structuredCompatiblePrevious(i,now);
      if(prev>=0){
        pushUndo(); removeBlockAt(i);
        const b=now.isList?structuredNormalizeOrderedRegion(prev):null;
        if(b)structuredRerenderBounds(b); else rerender(prev);
        const pp=structuredBlockParts(blocks[prev] ?? '');
        structuredFocusRawRange(prev,(blocks[prev]??'').length,(blocks[prev]??'').length);
        onEdited();Workbench.updateBlockInfo();schedulePaginate();
        return true;
      }
      if(now.isList&&now.depth>0){
        pushUndo();const tx=structuredShiftListSubtree(i,true);
        if(!tx){structuredFocusRawRange(i,now.contentStart);return true;}
        structuredRerenderBounds(tx.bounds);structuredFocusRawRange(i,tx.newContentStart,tx.newContentStart);
        onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
      }
      pushUndo();
      blocks[i]=''; setMathEditEl(null);setMathEditInfo(null);hideMathPreview();
      const el=editor.children[i];setActiveIndex(i);el.className=activeClassFor('');el.textContent='';setCaret(el,0);
      onEdited();Workbench.updateBlockInfo();schedulePaginate();
      return true;
    }
    if(now.isList&&now.depth>0){
      pushUndo();const tx=structuredShiftListSubtree(i,true);
      if(!tx){structuredFocusRawRange(i,now.contentStart);return true;}
      structuredRerenderBounds(tx.bounds);structuredFocusRawRange(i,tx.newContentStart,tx.newContentStart);
      onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
    }
    pushUndo();
    const next=now.content;
    setMathEditEl(null);setMathEditInfo(null);hideMathPreview();blocks[i]=next;
    const el=editor.children[i];setActiveIndex(i);el.className=activeClassFor(next);el.textContent=next;setCaret(el,0);
    onEdited();Workbench.updateBlockInfo();schedulePaginate();
    return true;
  }
  const fullEnd=info.start+sr.end;
  if(fullEnd<part.contentStart+part.content.length){
    e.preventDefault();commitMathEdit();structuredFocusRawRange(info.i,fullEnd,fullEnd);return true;
  }
  e.preventDefault(); blocks[info.i]=current; commitMathEdit();
  const i=info.i;if(i+1>=blocks.length){structuredFocusRawRange(i,blocks[i].length);return true;}
  const cur=structuredBlockParts(blocks[i]??'')||part,nxt=structuredBlockParts(blocks[i+1]??'');
  const nextRaw=blocks[i+1]??'';
  if(nxt&&((cur.type==='quote'&&nxt.type==='quote')||(cur.isList&&nxt.isList&&cur.type===nxt.type&&cur.depth===nxt.depth))){
    pushUndo();const caret=cur.contentStart+cur.content.length;
    blocks[i]=cur.prefix+cur.content+nxt.content;removeBlockAt(i+1);
    const b=cur.isList?structuredNormalizeOrderedRegion(i):null;if(b)structuredRerenderBounds(b);else rerender(i);
    structuredFocusRawRange(i,caret,caret);onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
  }
  if(!nxt&&blockType(nextRaw)==='p'){
    pushUndo();const caret=cur.contentStart+cur.content.length;
    blocks[i]=cur.prefix+cur.content+nextRaw;removeBlockAt(i+1);rerender(i);
    structuredFocusRawRange(i,caret,caret);onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
  }
  structuredFocusRawRange(i,blocks[i].length);return true;
}
/* CP152：Enter 在 canonical Markdown 上分割，再重繪兩個結構區塊。
   非空項目延續同一結構；空項目第二次 Enter 才退出，符合 Markdown 的容器模型語意。 */
export function structuredSoftBreakPlan(raw,start,end=start){
  raw=String(raw==null?'':raw);const part=structuredBlockParts(raw);if(!part)return null;
  let prefix=part.isList?' '.repeat(structuredIndentColumns(part.prefix)):part.prefix;
  if(typeof paragraphFormatParts==='function'){
    const p=paragraphFormatParts(raw);prefix=p.prefix;
    for(const c of p.containers.slice().reverse())if(c.kind!=='quote')
      prefix=prefix.slice(0,c.start)+' '.repeat(structuredIndentColumns(prefix.slice(c.start,c.end)))+prefix.slice(c.end);
    prefix=prefix.replace(/<!--\s*noindent\s*-->[ \t]*/ig,'');
  }
  const a=Math.max(part.contentStart,Math.min(raw.length,start)),b=Math.max(a,Math.min(raw.length,end));
  return {head:raw.slice(0,a),next:prefix+raw.slice(b),offset:prefix.length};
}
export function applyStructuredSoftBreak(i,plan,selection){
  pushUndo();
  if(selection&&typeof undoStack!=='undefined'&&undoStack.length)undoStack[undoStack.length-1].blockSelection={...selection};
  blocks[i]=plan.head;setMathEditEl(null);setMathEditInfo(null);setActiveIndex(-1);
  const el=editor.children[i];el.className='block';el.innerHTML=renderBlockHTML(plan.head);
  insertBlockAfter(i,plan.next);
  onEdited();Workbench.updateBlockInfo();schedulePaginate();
  const ast=Editing.containerAst,edit=Editing.containerEdit;
  if(ast&&ast.apply&&edit&&edit.begin&&!(typeof inPaperMode==='function'&&inPaperMode())){
    ast.apply();
    if(edit.begin(i+1,plan.offset))return true;
  }
  activate(i+1,plan.offset);return true;
}
export function handleStructuredEditEnterBase(info, shift){
  if (!mathEditEl || !info || !info.structType || !editContextValid(info, info.i)) return false;
  const i = info.i;
  const localOff = structuredLocalCaret(mathEditEl, info);
  const current = info.raw.slice(0, info.start) + structuredLocalText(mathEditEl, info) + info.raw.slice(info.end);
  const rawPos = Math.max(0, Math.min(current.length, info.start + localOff));
  let part = structuredBlockParts(current);
  if (!part) return false;
  const sr=structuredSelectionOffsets(mathEditEl,info)||{start:localOff,end:localOff};
  if(shift){
    const plan=structuredSoftBreakPlan(current,info.start+sr.start,info.start+sr.end);
    if(!plan)return false;
    const selection=typeof captureBlockCommandSelection==='function'?captureBlockCommandSelection():null;
    commitMathEdit();
    return applyStructuredSoftBreak(i,plan,selection);
  }
  commitMathEdit();                                             // 先提交尚未落地的輸入
  if (String(blocks[i] ?? '') !== current) part = structuredBlockParts(blocks[i] ?? '') || part;
  pushUndo(); markUndoPlace({ i, off: rawPos });
  const blockEl = editor.children[i];
  if (!part.content.length){                                    // 空項目：退出清單／引言
    blocks[i] = '';
    setMathEditEl(null); setMathEditInfo(null);
    setActiveIndex(i);
    blockEl.className = activeClassFor('');
    blockEl.textContent = '';
    setCaret(blockEl, 0);
    onEdited(); Workbench.updateBlockInfo(); schedulePaginate();
    return true;
  }
  const contentPos = Math.max(0, Math.min(part.content.length, rawPos - part.contentStart));
  const contentEnd = Math.max(contentPos, info.start + sr.end - part.contentStart);
  const [head, tail] = splitMarks(part.content, contentPos, contentEnd);
  blocks[i] = part.prefix + head;
  blockEl.className = 'block';
  blockEl.innerHTML = renderBlockHTML(blocks[i]);
  setActiveIndex(-1);
  const nextRaw = part.nextPrefix + tail;
  insertBlockAfter(i, nextRaw);
  let nextPart=structuredBlockParts(blocks[i+1] ?? '');
  if(nextPart&&nextPart.isList){
    const b=structuredNormalizeOrderedRegion(i+1);structuredRerenderBounds(b);nextPart=structuredBlockParts(blocks[i+1] ?? '')||nextPart;
  }
  onEdited(); Workbench.updateBlockInfo(); schedulePaginate();
  if (!openStructuredEdit(i + 1, nextPart ? nextPart.contentStart : part.nextPrefix.length, true)) activate(i + 1, nextPart ? nextPart.contentStart : part.nextPrefix.length);
  if (settings.typewriter && editor.children[i+1]) reveal(editor.children[i+1], { block:'center' });
  return true;
}

export function listIndentRaw(raw, shift){
  raw=String(raw==null?'':raw);const p=structuredBlockParts(raw);
  if(!p||!p.isList)return null;
  if(!shift)return '  '+raw;
  if(p.depth<=0)return raw;
  let chars=0,columns=0;
  while(chars<p.indent.length&&columns<2){columns+=p.indent[chars]==='\t'?2:1;chars++;}
  return ' '.repeat(Math.max(0,columns-2))+raw.slice(chars);
}
/* 純 model 交易：所有呼叫端（一般畫面、Paper 浮動框、Backspace 邊界）共用。
   shift=false 為增加階層；shift=true 為減少階層。 */
export function structuredCanShiftListSubtree(i,shift){
  const p=structuredBlockParts(blocks[i]??'');
  return !!(p&&p.isList&&(shift?p.depth>0:structuredPreviousListSibling(i,p.depth)>=0));
}
export function structuredShiftListSubtree(i,shift){
  if(!structuredCanShiftListSubtree(i,shift))return null;
  const p=structuredBlockParts(blocks[i]??'');
  const end=structuredListSubtreeEnd(i),oldContentStart=p.contentStart;
  for(let j=i;j<=end;j++){
    const q=structuredBlockParts(blocks[j]??'');if(!q||!q.isList)break;
    const next=listIndentRaw(blocks[j],shift);if(next==null)return null;blocks[j]=next;
  }
  /* 移入新 parent 的 ordered root 從 1 開始；同層後續項由 normalize 接續。 */
  if(!shift){const q=structuredBlockParts(blocks[i]??'');if(q&&q.type==='ol')blocks[i]=structuredSetOrderedNumber(blocks[i],1);}
  const bounds=structuredNormalizeOrderedRegion(i),now=structuredBlockParts(blocks[i]??'')||p;
  return {i,end,bounds,oldContentStart,newContentStart:now.contentStart,delta:now.contentStart-oldContentStart};
}

export function handleStructuredEditEnter(info,shift){if(cp162C2HandleEnter(info,shift))return true;return handleStructuredEditEnterBase(info,shift);}

export function structuredBoundaryDelete(e,info){if(cp162C2HandleBoundary(e,info))return true;return structuredBoundaryDeleteBase(e,info);}
