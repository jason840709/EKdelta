/* 清單的增減縮排。 */
import { structuredRerenderBounds } from '../editor/rerender-range.ts';
import { caretOffsetIn, setCaretRange } from '../core/caret.ts';
import {
  editContextStamp,
  mathEditEl,
  mathEditInfo,
  peIndex,
  setPeContext,
  tableEdit,
} from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, activeIndex, blocks, editor, settings } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activate, commitMathEdit, onEdited } from '../editor/block-lifecycle.ts';
import { captureBlockCommandSelection } from '../editor/block-selection.ts';
import { pushUndo } from '../editor/history.ts';
import {
  structuredCurrentRaw,
  structuredLocalCaret,
  structuredSelectionOffsets,
} from '../editor/local-text.ts';
import { blockElOf, blockIndexOf, offsetInBlock } from '../editor/rendered-mapping.ts';
import {
  structuredCanShiftListSubtree,
  structuredFocusRawRange,
  structuredShiftListSubtree,
} from '../editor/structured-edit.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';
import { autosizePe, schedulePaperPageCaret, updatePaperDeleteButton } from '../thesis/page-edit.ts';

/* CP154：縮排是一筆「清單子樹交易」，不是只在目前行前面加兩個空白。
   移動父項時其後所有更深層子項一起移動；完成後同一清單區域一次重新編號、一次重繪。 */
export function applyListIndent(shift){
  if(settings.srcmode)return false;
  const pe=$('#pe-text');
  /* Paper/TW_THESIS：textarea 只是目前 block 的編輯投影；先同步 blocks，再執行與一般
     畫面完全相同的子樹交易與 ordered normalize，避免第二套縮排規則。 */
  if(pe&&peIndex>=0&&document.activeElement===pe){
    const i=peIndex,cur=pe.value,p=structuredBlockParts(cur);if(!p||!p.isList)return false;
    blocks[i]=cur;
    const ss=pe.selectionStart,ee=pe.selectionEnd;
    if(!structuredCanShiftListSubtree(i,shift))return false;
    pushUndo();const tx=structuredShiftListSubtree(i,shift);if(!tx)return false;
    structuredRerenderBounds(tx.bounds);
    const value=blocks[i]??'',a=Math.max(0,Math.min(value.length,ss+tx.delta)),z=Math.max(0,Math.min(value.length,ee+tx.delta));
    pe.value=value;pe.setSelectionRange(a,z);pe.focus();
    const el=editor.children[i];if(el)el.classList.add('pe-target');
    setPeContext(editContextStamp(i));autosizePe();updatePaperDeleteButton();schedulePaperPageCaret();
    onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
  }
  if(tableEdit)return false;
  let i=-1,rawSelStart=0,rawSelEnd=0;
  if(mathEditEl&&mathEditInfo&&mathEditInfo.structType){
    const info=mathEditInfo,p=structuredBlockParts(structuredCurrentRaw(info));
    if(!p||!p.isList)return false;
    const sr=structuredSelectionOffsets(mathEditEl,info)||{start:structuredLocalCaret(mathEditEl,info),end:structuredLocalCaret(mathEditEl,info)};
    i=info.i;rawSelStart=info.start+sr.start;rawSelEnd=info.start+sr.end;
    blocks[i]=structuredCurrentRaw(info);commitMathEdit();
  }else if(activeIndex>=0){
    i=activeIndex;const el=editor.children[i];blocks[i]=getRawText(el);rawSelStart=rawSelEnd=caretOffsetIn(el);
  }else{
    const selection=typeof captureBlockCommandSelection==='function'?captureBlockCommandSelection():null;
    if(selection&&selection.crossBlock)return false;
    if(selection){i=selection.i;rawSelStart=selection.start;rawSelEnd=selection.end;}
    else{
      const sel=getSelection(),el=sel&&sel.anchorNode?blockElOf(sel.anchorNode):null;if(!el)return false;
      i=blockIndexOf(el);const p=structuredBlockParts(blocks[i]??'');if(!p||!p.isList)return false;
      let vis=0;try{vis=offsetInBlock(el,sel.anchorNode,sel.anchorOffset);}catch(_){}
      rawSelStart=rawSelEnd=p.contentStart+vis;
    }
  }
  const p=structuredBlockParts(blocks[i]??'');if(!p||!p.isList)return false;
  if(!structuredCanShiftListSubtree(i,shift))return false;
  activate(i,rawSelEnd);
  setCaretRange(editor.children[i],rawSelStart,rawSelEnd);
  pushUndo();const tx=structuredShiftListSubtree(i,shift);if(!tx)return false;
  structuredRerenderBounds(tx.bounds);
  const now=structuredBlockParts(blocks[i]??'')||p;
  const rs=Math.max(now.contentStart,rawSelStart+tx.delta),re=Math.max(now.contentStart,rawSelEnd+tx.delta);
  structuredFocusRawRange(i,rs,re);
  onEdited();Workbench.updateBlockInfo();schedulePaginate();return true;
}
