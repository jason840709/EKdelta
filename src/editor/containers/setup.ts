import { EKParagraphView } from '../../markdown/paragraph-view.js';
import { editContextEpoch, editContextValid, mathEditEl, mathEditInfo } from '../../core/edit-state.ts';
import { activeFile } from '../../core/i18n.ts';
import { activeIndex, blocks, editor } from '../../core/state.ts';
import { cp162Audit } from '../../document/containers.ts';
import {
  cp191LocalCodeProtection,
  cp191MapOffset,
  cp191MapPoint,
  cp191ModeKey,
  cp191PaperCanApply,
  cp191PaperDiagnostics,
  cp191SuspendPaperForBlock,
  cp191ValidateRegistry,
} from './paragraph-plans.ts';
import {
  cp162Apply,
  cp162CanApply,
  cp162Invalidate,
  cp162PointToRaw,
  cp162Schedule,
  cp162SelectionRawRange,
  cp162SuspendForBlock,
} from './projection.ts';
import { cp191RefreshUnrelatedMD } from './refresh.ts';
import { cp162PaperProjectionForbidden, cp191OwnerAt, cp191PaperGroups, cp191View, setCp191View } from './view.ts';
import { splitToBlocks } from '../../markdown/block-split.ts';
import { cp191PolicyKey } from '../../markdown/containers/inline.ts';
import {
  CP162,
  cp162Ast,
  cp162AstShape,
  cp162DirtyWindow,
  cp162LastBlocks,
  cp162LastDirtyWindow,
  cp162LastStats,
  cp162LastUpdate,
  cp162Parse,
  cp162Projection,
} from '../../markdown/containers/parse.ts';
import { cp162RenderNode, cp191ExportHTMLBody } from '../../markdown/containers/render.ts';

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let containerAst;

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let paragraphView;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

window.__CP162_CONTAINER_AST__=containerAst=Object.freeze({
  checkpoint:CP162.checkpoint,version:CP162.version,build:CP162.build,policy:CP162.policy,
  parse:(md,opt)=>{const a=Array.isArray(md)?md:splitToBlocks(String(md==null?'':md).replace(/\r\n?/g,'\n'));return cp162Parse(a,opt||{});},
  shape:cp162AstShape,dirtyWindowFor:(a,b)=>cp162DirtyWindow(a,b),
  exportHTMLBody:cp191ExportHTMLBody,apply:cp162Apply,clear:cp162Invalidate,audit:()=>cp162Ast?cp162Audit(cp162Ast):null,
  pointToRaw:cp162PointToRaw,selectionRawRange:cp162SelectionRawRange,render:cp162RenderNode,
  get ast(){return cp162Ast;},get projections(){return cp162Projection.map(x=>({...x}));},get stats(){return cp162LastStats?JSON.parse(JSON.stringify(cp162LastStats)):null;},
  get sourceBlocks(){return cp162LastBlocks.slice();},get dirtyWindow(){return cp162LastDirtyWindow?{...cp162LastDirtyWindow}:null;},
  domForNode:id=>editor.querySelector(`[data-cp162-node-id="${id}"]`),
  get lastUpdate(){return cp162LastUpdate?{mode:cp162LastUpdate.mode,stableNodes:cp162LastUpdate.stableNodes,stableDirtyNodes:cp162LastUpdate.stableDirtyNodes||0,stableDirtyUnchanged:cp162LastUpdate.stableDirtyUnchanged||0,stableDirtyChangedShells:cp162LastUpdate.stableDirtyChangedShells||0,localBlocks:cp162LastUpdate.localBlocks,blockDelta:cp162LastUpdate.blockDelta||0,fallback:cp162LastUpdate.fallback||null}:null;}
});

if(typeof EKParagraphView!=='undefined'){
  setCp191View(EKParagraphView.createRuntime({
    getState:()=>({fileId:typeof activeFile==='function'?activeFile()?.id:null,modeKey:cp191ModeKey(),policyKey:cp191PolicyKey(),epoch:typeof editContextEpoch==='number'?editContextEpoch:0}),
    getRows:()=>blocks,getOwner:cp191OwnerAt,getRoot:()=>editor,
    isLocalEditingNode:node=>{
      if(typeof mathEditEl!=='undefined'&&mathEditEl&&mathEditInfo&&mathEditEl.contains(node))return typeof editContextValid==='function'&&editContextValid(mathEditInfo,mathEditInfo.i);
      const own=activeIndex>=0?editor.children[activeIndex]:null;return !!(own&&own.classList.contains('active')&&own.contains(node));
    },
    getLocalRangeProtection:cp191LocalCodeProtection,validateBinding:cp191ValidateRegistry,mapPoint:cp191MapPoint,mapOffset:cp191MapOffset,
    refresh:(i)=>{if(cp191RefreshUnrelatedMD(i))return {handled:true,stale:false,scheduled:false};if(cp162PaperProjectionForbidden()&&cp191PaperCanApply()){cp162Apply();return {handled:true,stale:false,scheduled:false};}if(cp162CanApply()){const ok=cp162Apply();return {handled:true,stale:!ok,scheduled:false};}cp162Schedule();return {handled:true,stale:false,scheduled:true};},
    suspend:i=>{const ok=cp162PaperProjectionForbidden()?cp191SuspendPaperForBlock(i):cp162SuspendForBlock(i);return {handled:true,stale:!ok,element:ok?editor.children[i]:null};}
  }));
  window.__CP191_PARAGRAPH_VIEW__=paragraphView=Object.freeze({...cp191View,get size(){return cp191View.size;},paperDiagnostics:()=>cp191PaperDiagnostics.map(x=>({...x})),paperParts:()=>[...cp191PaperGroups.values()].map(g=>({id:g.id,rows:g.parts.map(p=>p.i),mode:g.mode}))});
}

cp162Schedule();
}
