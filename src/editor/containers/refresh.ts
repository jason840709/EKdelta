/* 只重畫有變動的那一個段落。 */
import { mathEditEl, peIndex, tableEdit } from '../../core/edit-state.ts';
import { activeIndex, blocks, editor, settings } from '../../core/state.ts';
import { cp162InstallProjection } from './projection.ts';
import { cp162PaperProjectionForbidden } from './view.ts';
import {
  cp162Applying,
  cp162Ast,
  cp162DirtyWindow,
  cp162LastBlocks,
  cp162LastStats,
  cp162Projection,
  cp162Suspending,
  cp162UpdateAst,
  setCp162Applying,
  setCp162Ast,
  setCp162LastBlocks,
  setCp162LastDirtyWindow,
  setCp162LastStats,
  setCp162LastUpdate,
  setCp162Projection,
} from '../../markdown/containers/parse.ts';
import { cp162HasDeepSemantics } from '../../markdown/containers/render.ts';
import { markdownOptions } from '../../markdown/profile-options.ts';

/* A field in one projected paragraph may change while another canonical
   row owns the native raw caret. Repaint only the changed paragraph; never
   close or replace that unrelated input host to force a global projection. */
export function cp191RefreshUnrelatedMD(i){
  if(cp162Applying||cp162Suspending||settings.srcmode||cp162PaperProjectionForbidden()||activeIndex<0)return false;
  if(typeof mathEditEl!=='undefined'&&mathEditEl||typeof tableEdit!=='undefined'&&tableEdit||typeof peIndex!=='undefined'&&peIndex>=0)return false;
  const previous=cp162Projection.find(p=>i>=p.start&&i<=p.end);
  if(!previous||activeIndex>=previous.start&&activeIndex<=previous.end||editor.children.length!==blocks.length)return false;
  const native=editor.children[activeIndex];if(!native?.classList.contains('active'))return false;
  const dirty=cp162DirtyWindow(cp162LastBlocks,blocks),update=cp162UpdateAst(cp162Ast,cp162LastBlocks,blocks,dirty,{strict:markdownOptions().strictMarkdown===true});
  const target=update.ast.children.find(n=>i>=n.blockRange.start&&i<=n.blockRange.end&&cp162HasDeepSemantics(n));
  if(!target||activeIndex>=target.blockRange.start&&activeIndex<=target.blockRange.end)return false;
  setCp162Applying(true);
  try{
    const morph={preservedHosts:0,created:0,removed:0},next=cp162InstallProjection(target,previous,null,morph);if(!next)return false;
    setCp162Projection(cp162Projection.map(p=>p===previous?next:p));
    setCp162Ast(update.ast);setCp162LastBlocks(blocks.slice());setCp162LastDirtyWindow(update.dirty||dirty);setCp162LastUpdate(update);
    setCp162LastStats({...(cp162LastStats||{}),parseMode:'targeted-paragraph-refresh',updatedProjectionRoots:1,preservedDomHosts:morph.preservedHosts,createdDomNodes:morph.created,removedDomNodes:morph.removed,unrelatedActiveHostPreserved:true});
    return true;
  }finally{setCp162Applying(false);}
}
