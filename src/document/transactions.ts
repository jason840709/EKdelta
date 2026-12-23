import { caretOffsetIn } from '../core/caret.ts';
import { activeFile } from '../core/i18n.ts';
import { activeIndex, blocks, editor, losslessEnabled, settings, srcview } from '../core/state.ts';
import { llClamp, llDiffHunks, llTextHash, llTextSum } from './lossless-core.ts';

/* CP98_LOSSLESS_BRIDGE_END */
/* CP100_TXN_CORE_BEGIN */
/* CP100a(0.9.87)— 交易／選取核心第一階段:純函式層 + record-only 紀錄。
   ‧ 交易=可序列化步驟串 {rawStart,rawEnd,removed,insert}(原始座標,套用時由後往前)。
   ‧ txnInvert 由 removed/insert 構造逆交易 — undo 回放 byte-exact by construction。
   ‧ 書籤 {nodeId,offset,affinity} 站在 CP98 stable node ID 上;nodeId 失效時由
     txnMapOffset 鏈兜底。本階段只記錄不執行;cmdUndo/Redo 仍走既有快照制。
   ‧ settings.txnCore=false 可整層停用。稽核:window.__CP100_TXN_CORE__。 */
export const TXN_CORE_VERSION = 'CP100a';
export let TXN_SEQ = 0;
export const txnLogs = new Map();            /* fileId -> {list:[], lastSelAfter} */
export const TXN_LOG_CAP = 300;
export function txnEnabled(){
  return settings.txnCore !== false && (typeof losslessEnabled !== 'function' || losslessEnabled());
}
export function txnDeepSel(sel){ return sel ? {anchor:{...sel.anchor}, head:{...sel.head}} : null; }
export function txnBookmarkFromRaw(doc, rawOffset, affinity){
  const aff = affinity === 'before' ? 'before' : 'after';
  if (!doc || !doc.nodeCount) return {nodeId:'', offset:0, affinity:aff};
  const off = llClamp(rawOffset, doc.bomLength, doc.raw.length);
  let idx = doc._nodeIndexAtRaw(off, true);
  if (idx < 0) idx = doc.nodeCount - 1;
  const node = doc.nodeAt(idx);
  return {nodeId:node.id, offset:llClamp(off - node.start, 0, node.end - node.start), affinity:aff};
}
export function txnResolveBookmark(doc, bm){
  if (!doc || !bm || !bm.nodeId) return null;
  const node = doc.nodes.find(n => n.id === bm.nodeId);
  if (!node) return null;
  return llClamp(node.source.start + bm.offset, node.source.start, node.source.end);
}
export function txnMapOffset(txn, rawOffset){
  /* 把「交易前」座標映射到「交易後」;步驟為原始(before)座標遞增序。
     orig 全程停留在 before 座標系比較,delta 另行累計 — 避免座標系混用。 */
  const orig = Number(rawOffset) || 0;
  let delta = 0;
  for (const s of txn.steps){
    if (orig >= s.rawEnd){ delta += s.insert.length - (s.rawEnd - s.rawStart); continue; }
    if (orig > s.rawStart) return s.rawStart + delta + Math.min(orig - s.rawStart, s.insert.length);
    break;                       /* orig 在此步之前;其後步驟只會更遠 */
  }
  return orig + delta;
}
export function txnFromRawDiff(fileId, beforeRaw, afterRaw, source){
  const a = String(beforeRaw == null ? '' : beforeRaw), b = String(afterRaw == null ? '' : afterRaw);
  const hunks = llDiffHunks(a, b);
  if (!hunks.length) return null;
  const steps = hunks.map(h => ({rawStart:h.start, rawEnd:h.end, removed:a.slice(h.start, h.end), insert:h.insert}));
  return {id:'txn' + (++TXN_SEQ), time:Date.now(), fileId:String(fileId), steps,
          selBefore:null, selAfter:null, source:String(source || 'edit'), coalesceKey:''};
}
export function txnApply(doc, txn){
  for (let i = txn.steps.length - 1; i >= 0; i--){
    const s = txn.steps[i];
    doc.replaceRawRange(s.rawStart, s.rawEnd, s.insert);
  }
  return doc;
}
export function txnInvert(txn){
  const steps = []; let delta = 0;
  for (const s of txn.steps){
    const start = s.rawStart + delta;
    steps.push({rawStart:start, rawEnd:start + s.insert.length, removed:s.insert, insert:s.removed});
    delta += s.insert.length - (s.rawEnd - s.rawStart);
  }
  return {id:'txn' + (++TXN_SEQ), time:Date.now(), fileId:txn.fileId, steps,
          selBefore:txnDeepSel(txn.selAfter), selAfter:txnDeepSel(txn.selBefore),
          source:'invert:' + txn.source, coalesceKey:''};
}
export function txnCurrentSelection(doc){
  try{
    if (settings.srcmode && typeof srcview !== 'undefined' && srcview){
      const a = doc.rawOffsetFromNormalized(srcview.selectionStart || 0);
      const h = doc.rawOffsetFromNormalized(srcview.selectionEnd || 0);
      return {anchor:txnBookmarkFromRaw(doc, a, 'after'), head:txnBookmarkFromRaw(doc, h, 'after')};
    }
    if (typeof activeIndex !== 'undefined' && activeIndex >= 0 &&
        typeof editor !== 'undefined' && editor && editor.children[activeIndex]){
      let normBase = 0;
      for (let i = 0; i < activeIndex; i++) normBase += String(blocks[i] ?? '').length + 1;
      const off = caretOffsetIn(editor.children[activeIndex]);
      const raw = doc.rawOffsetFromNormalized(normBase + off);
      const bm = txnBookmarkFromRaw(doc, raw, 'after');
      return {anchor:{...bm}, head:{...bm}};
    }
  }catch(_){ }
  return null;
}
export function txnRecordFromRawChange(fileId, beforeRaw, doc, reason){
  try{
    if (!txnEnabled()) return null;
    const txn: any = txnFromRawDiff(fileId, beforeRaw, doc.serialize(), reason);
    if (!txn) return null;
    const key = String(fileId);
    let slot = txnLogs.get(key);
    if (!slot){ slot = {list:[], lastSelAfter:null}; txnLogs.set(key, slot); }
    txn.selBefore = txnDeepSel(slot.pendingSelBefore != null ? slot.pendingSelBefore : slot.lastSelAfter);
    slot.pendingSelBefore = null;              /* 僅單位首筆享有精確起點(CP100c) */
    txn.selAfter = txnCurrentSelection(doc);
    slot.lastSelAfter = txnDeepSel(txn.selAfter);
    txn.beforeHash = txnHashOf(beforeRaw);
    txn.afterHash = txnDocHash(doc);
    slot.list.push(txn);
    if (typeof txnTrimLog === 'function') txnTrimLog(slot, key); else if (slot.list.length > TXN_LOG_CAP) slot.list.shift();
    return txn;
  }catch(_){ return null; }
}
export function txnDropFile(id){ if (id != null) txnLogs.delete(String(id)); }
export function txnAudit(){
  const f = typeof activeFile === 'function' ? activeFile() : null;
  const slot = f ? txnLogs.get(String(f.id)) : null;
  const last = slot && slot.list.length ? slot.list[slot.list.length - 1] : null;
  return {version:TXN_CORE_VERSION, enabled:txnEnabled(), fileId:f ? f.id : null,
    count:slot ? slot.list.length : 0,
    last:last ? {id:last.id, time:last.time, source:last.source,
      steps:last.steps.map(s => ({rawStart:s.rawStart, rawEnd:s.rawEnd,
        removedLen:s.removed.length, insertLen:s.insert.length})),
      hasSelBefore:!!last.selBefore, hasSelAfter:!!last.selAfter} : null};
}

/* CP100_TXN_CORE_END */
/* CP100B_UNDO_TXN_BEGIN */
/* ---- CP100b(0.9.88):Undo/Redo 交易反轉路徑 ----
   快照堆疊(undoStack/redoStack)照舊同步進出,永遠可 fallback;
   交易路徑只改「還原手段」:在 exact raw 副本上反轉(零污染),hash 雙向對齊,
   成功才提交(取代 active doc + file.content + 截斷/回填 txn log),
   UI 更新與游標恢復複用既有 applySnapshot 快路徑。 */
export const txnMarks = [];               /* 與 undoStack 平行:{fileId, len} */
/* 一筆交易的「之後」就是下一筆的「之前」，記住最近兩份就不必重算。
   以文字本身當鍵，內容不同就不會命中，所以沒有過期的問題。 */
export const txnKnownHashes = [];
export function txnRememberHash(text, hash){
  txnKnownHashes.unshift({text, hash});
  if (txnKnownHashes.length > 2) txnKnownHashes.pop();
  return hash;
}
export function txnHashOf(text){
  const s = String(text == null ? '' : text), known = txnKnownHashes.find(x => x.text === s);
  return known ? known.hash : txnRememberHash(s, llTextHash(llTextSum(s).sum, s.length));
}
/** 和 txnHashOf(doc.serialize()) 相同，但由各節點的指紋接起來，不必重讀全文。 */
export function txnDocHash(doc){
  const s = doc.serialize(), known = txnKnownHashes.find(x => x.text === s);
  return known ? known.hash : txnRememberHash(s, doc.textHash());
}
export function txnTrimLog(slot, fileId){
  while (slot.list.length > TXN_LOG_CAP){
    slot.list.shift();
    for (const m of txnMarks) if (m.fileId === fileId && m.len > 0) m.len--;
  }
}
