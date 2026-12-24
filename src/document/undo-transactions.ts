import { activeFile } from '../core/i18n.ts';
import { blocksOf } from './block-list.ts';
import { losslessActiveDoc, losslessContentForActive } from './lossless-bridge.ts';
import {
  TXN_CORE_VERSION,
  txnApply,
  txnAudit,
  txnBookmarkFromRaw,
  txnCurrentSelection,
  txnDocHash,
  txnDropFile,
  txnEnabled,
  txnFromRawDiff,
  txnHashOf,
  txnInvert,
  txnLogs,
  txnMapOffset,
  txnMarks,
  txnRecordFromRawChange,
  txnResolveBookmark,
} from './transactions.ts';

export const txnRedo  = [];               /* 與 redoStack 平行:{fileId, chain} */
/** 目前這一刻的檢查點，還不放進堆疊。 */
export function txnMarkHere(){
  const f = txnEnabled() ? activeFile() : null, d = f && losslessActiveDoc();
  return f ? {fileId:String(f.id), len:txnLogs.get(String(f.id))?.list.length ?? 0, hash:d ? txnDocHash(d) : txnHashOf(f.content)} : null;
}
/** 把先前記下的檢查點放進堆疊：從那一刻到現在的改動算成一步。中間的紀錄對不上時，復原會改用全文快照。 */
export function txnMarkSince(mark){
  if (!mark) return;
  if (txnLogs.get(mark.fileId)?.list[mark.len]?.beforeHash !== mark.hash) mark.len = Infinity;
  txnMarks.push(mark);
  if (txnMarks.length > 120) txnMarks.shift();
  txnRedo.length = 0;
}
/** keepRedo：從復原到現在內容沒有改過，重做還有效。 */
export function txnMark(keepRedo = false){
  const mark = txnMarkHere(), f = activeFile();
  if (!mark) return;
  const d = losslessActiveDoc();
  txnMarks.push(mark);
  /* CP100c:單位起點選取 — pushUndo 時點已由 beforeinput／各命令前置保證在變更前,
     此刻的 selection 即「本單位真正起點」;record 首筆採用,取代 lastSelAfter 近似。 */
  if (d){
    let s0 = txnLogs.get(String(f.id));
    if (!s0){ s0 = {list:[], lastSelAfter:null}; txnLogs.set(String(f.id), s0); }
    s0.pendingSelBefore = txnCurrentSelection(d);
  }
  if (txnMarks.length > 120) txnMarks.shift();
  if (!keepRedo) txnRedo.length = 0;              /* 對齊 pushUndo 清 redoStack */
}
// Validate before taking a checkpoint: a rejected batch must not clear redo.
export function txnApplyNormalizedBatch(token,changes){
  const doc=losslessActiveDoc(),file=activeFile();
  if(!doc||!file||!txnEnabled())throw new Error('document transactions unavailable');
  doc.checkNormalizedBatch(token,changes);
  const before=doc.serialize();
  txnMark();
  doc.replaceNormalizedChanges(changes);
  file.content=doc.serialize();
  txnRecordFromRawChange(file.id,before,doc,'normalized-batch');
  return doc;
}
export function txnClearStacks(){ txnMarks.length = 0; txnRedo.length = 0; }
export function txnPosFromNormalized(md, norm){
  /* normalized 位移 → (splitToBlocks 區塊索引, 塊內位移);切法沿用既有權威 splitToBlocks */
  const arr = blocksOf(String(md == null ? '' : md));
  const n = Math.max(0, Number(norm) || 0);
  let acc = 0;
  for (let i = 0; i < arr.length; i++){
    const len = String(arr[i] ?? '').length;
    if (n <= acc + len) return {i, off:Math.max(0, n - acc)};
    acc += len + 1;
  }
  return arr.length ? {i:arr.length - 1, off:String(arr[arr.length - 1] ?? '').length} : {i:-1, off:0};
}
export function txnSelPos(doc, sel){
  if (!sel) return null;
  const raw = txnResolveBookmark(doc, sel.head) ?? txnResolveBookmark(doc, sel.anchor);
  if (raw == null) return null;
  return txnPosFromNormalized(doc.getNormalizedText(), doc.normalizedOffsetFromRaw(raw));
}
export function txnUndoPlan(){
  const f = typeof activeFile === 'function' ? activeFile() : null;
  if (!f || !txnEnabled() || !txnMarks.length) return null;
  const mark = txnMarks[txnMarks.length - 1];
  if (mark.fileId !== String(f.id)) return null;
  const slot = txnLogs.get(mark.fileId);
  const list = slot ? slot.list : [];
  if (mark.len > list.length) return null;
  const chain = list.slice(mark.len);
  if (!chain.length) return null;                 /* 純游標型 pushUndo → fallback */
  if (!chain[chain.length - 1].afterHash) return null;
  const doc = typeof losslessActiveDoc === 'function' ? losslessActiveDoc() : null;
  if (!doc) return null;
  if (txnDocHash(doc) !== chain[chain.length - 1].afterHash) return null;
  return {mark, chain, doc, file:f, slot};
}
export function txnAlignFlush(reason){
  try{ if (typeof losslessContentForActive === 'function') losslessContentForActive(reason); }catch(_){ }
}
export function txnOnSnapshotFallback(){
  /* 快照 fallback 已改變畫面/模型而交易堆疊不再對位 → 本檔交易狀態歸零自癒;
     其後 90ms flush 會把 fallback 差異記為無 mark 的孤兒交易,對 plan 無影響。 */
  try{
    txnClearStacks();
    const f = typeof activeFile === 'function' ? activeFile() : null;
    if (f){ const s = txnLogs.get(String(f.id)); if (s){ s.list.length = 0; s.lastSelAfter = null; s.pendingSelBefore = null; } }
  }catch(_){ }
}
// Validate the entire raw chain off to the side. One history unit produces
// exactly one revision, even for multi-hunk or coalesced transactions.
export function txnReplayUnit(doc,chain,undo){
  const next=doc.fork();
  for(let n=0;n<chain.length;n++)next.replaySteps((undo?txnInvert(chain[chain.length-n-1]):chain[n]).steps);
  return next.commitReplay();
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP100_TXN_CORE__ = Object.freeze({
  version:TXN_CORE_VERSION, enabled:txnEnabled, audit:txnAudit,
  log:id => { const key = String(id ?? (typeof activeFile === 'function' && activeFile() ? activeFile().id : ''));
              const s = txnLogs.get(key); return s ? s.list.slice() : []; },
  fromRawDiff:txnFromRawDiff, apply:txnApply, invert:txnInvert, mapOffset:txnMapOffset,
  bookmarkFromRaw:txnBookmarkFromRaw, resolveBookmark:txnResolveBookmark,
  currentSelection:() => { const d = typeof losslessActiveDoc === 'function' ? losslessActiveDoc() : null;
                           return d ? txnCurrentSelection(d) : null; },
  drop:txnDropFile
});
}
