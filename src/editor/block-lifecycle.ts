/* 段落的啟用、收起、重畫、增刪。所有編輯最後都經過這裡。 */
import { expireRedo } from './history.ts';
import { composing, inPaperMode, settings, suppressSel } from '../core/state.ts';
import {
  activateBase,
  deactivateBase,
  insertBlockAfterBase,
  insertBlocksAfterBase,
  onSelectionChangeBase,
  removeBlockAtBase,
  removeBlocksBase,
  rerenderBase,
} from './activation.ts';
import { setCp162C2EditContext } from './containers/edit-context.ts';
import {
  cp162EditProjectedPoint,
  cp162PointToRaw,
  cp162Projected,
  cp162Schedule,
  cp162Suspend,
  cp162SuspendForBlock,
} from './containers/projection.ts';
import { cp191Dispatch } from './containers/view.ts';
import { commitMathEditBase } from './inline-math-edit.ts';
import { onEditedLayer1 } from '../storage/workspace.ts';

export function activate(i,off){setCp162C2EditContext(null);cp162SuspendForBlock(i);return activateBase(i,off);}
export function deactivate(commit){setCp162C2EditContext(null);const r=deactivateBase(commit);cp162Schedule();return r;}
export function rerender(i){if(cp162Projected())cp162SuspendForBlock(i);const r=rerenderBase(i);cp162Schedule();return r;}
export function insertBlockAfter(i,src){if(cp162Projected())cp162Suspend();const r=insertBlockAfterBase(i,src);cp162Schedule();return r;}
export function insertBlocksAfter(i,list){if(!list.length)return;if(cp162Projected())cp162Suspend();insertBlocksAfterBase(i,list);cp162Schedule();}
export function removeBlockAt(i){if(cp162Projected())cp162Suspend();const r=removeBlockAtBase(i);cp162Schedule();return r;}
export function removeBlocks(i: number, count: number): void { if (cp162Projected()) cp162Suspend(); removeBlocksBase(i, count); cp162Schedule(); }
export function onEdited(skipDirty?){const r=onEditedLayer1(skipDirty);if(!skipDirty)expireRedo();cp162Schedule();return r;}
export function onSelectionChange(){
  if(!composing&&suppressSel<=0&&!settings.srcmode&&!(typeof inPaperMode==='function'&&inPaperMode())){
    const sel=getSelection();if(sel&&sel.rangeCount&&sel.isCollapsed){const bound=cp191Dispatch('pointToSource',sel.anchorNode,sel.anchorOffset);if(bound.handled)return bound.stale?undefined:cp162EditProjectedPoint(bound.point);const p=cp162PointToRaw(sel.anchorNode,sel.anchorOffset);if(p)return cp162EditProjectedPoint(p);}
  }
  return onSelectionChangeBase();
}
export function commitMathEdit(...args){const r=(commitMathEditBase as any)(...args);cp162Schedule();return r;}
