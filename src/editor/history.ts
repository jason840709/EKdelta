import { caretOffsetIn } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { activeFile, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  activeIndex,
  blocks,
  composing,
  editor,
  inPaperMode,
  redoStack,
  setUndoArmed,
  settings,
  undoArmed,
  undoStack,
} from '../core/state.ts';
import { blocksOf, detached } from '../document/block-list.ts';
import { serialize } from '../document/current-text.ts';
import { losslessActiveDoc, losslessDocs, losslessSyncActiveText, losslessSyncTimer } from '../document/lossless-bridge.ts';
import {
  txnDeepSel,
  txnDocHash,
  txnEnabled,
  txnLogs,
  txnMarks,
  txnTrimLog,
} from '../document/transactions.ts';
import {
  txnAlignFlush,
  txnMark,
  txnMarkHere,
  txnMarkSince,
  txnOnSnapshotFallback,
  txnRedo,
  txnReplayUnit,
  txnSelPos,
  txnUndoPlan,
} from '../document/undo-transactions.ts';
import { captureBlockCommandSelection, restoreBlockCommandSelection } from './block-selection.ts';
import { saveComposing } from '../storage/workspace.ts';
import { UndoText } from './undo-text.ts';
import { Editing } from '../core/services/editing.ts';
import { content } from './hollow.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { paperRawToDomPoint } from './rendered-mapping.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';

/* ---------- 復原 / 重做 ---------- */
export function snapshot(){
  const text=new UndoText(serialize(true),(undoStack.at(-1) as any)?.text??(redoStack.at(-1) as any)?.text);
  const s: any={text,get md(){return this.text.toString();},i:activeIndex,off:activeIndex>=0?caretOffsetIn(editor.children[activeIndex]):0};
  if (tableEdit) s.place = { i:tableEdit.i, cell:{ ...tableEdit.cell } };
  else if (mathEditEl && mathEditInfo) s.place = { i:mathEditInfo.i, off:mathEditInfo.start + caretOffsetIn(mathEditEl) };
  if(typeof captureBlockCommandSelection==='function'){
    const selection=captureBlockCommandSelection();
    if(selection&&!selection.crossBlock)s.blockSelection=selection;
  }
  return s;
}
/* 點進一段就會先記一步，因為那時還不知道會不會改。沒有改的不能佔一步，否則點過幾個地方，⌘Z 就要多按幾下才退得回去，
   而且復原之後只是點一下別處，就不能重做了。所以：文字和上一步相同就取代上一步；復原之後內容真的改了，重做才失效。 */
const sameText = (a, b): boolean => !!a && !!b && (a.text && b.text ? a.text.equals(b.text) : a.md === b.md);
/** 剛復原或重做完的樣子。 */
let settled: any = null;
/** 打開編輯框時先記了一步，那時還不知道游標在哪；開好之後補上，復原才回得到同一個地方。 */
interface Place { i: number; off?: number; cell?: { r: number; c: number } }
export function markUndoPlace(place: Place): void { const top: any = undoStack.at(-1); if (top && !joined) top.place = place; }
/** 回到第 i 段的第 off 個字，或表格的那一格，和用滑鼠點過去一樣。 */
function returnTo({ i, off = 0, cell }: Place): void {
  const el = editor.children[i];
  content(el);
  if (cell){ if (blockType(blocks[i] ?? '') === 'table') Editing.enterTableEdit(i, cell); return; }
  if (structuredBlockParts(blocks[i] ?? '')){ Editing.containerEdit?.begin(i, off); return; }
  const point = paperRawToDomPoint(el, blocks[i] ?? '', off);
  if (!point?.node) return;
  const token = (point.node instanceof Element ? point.node : point.node.parentElement)?.closest('[data-si]');
  if (token && el.contains(token) && Editing.startMathEdit(token, null, null, off)) return;
  if (!Editing.startPlainEdit(el, i, point.node, point.off, off, false, true)) getSelection()?.collapse(point.node, point.off);
}
/** 游標留在藏起來的段落裡（清單、引言畫在第一段的投影裡，其他段是藏著的）：接著打的字會跑到隔壁段去。 */
const caretUnseen = (): boolean => { const node = getSelection()?.anchorNode; return !!(node instanceof Element ? node : node?.parentElement)?.closest('.cp162-source-shadow'); };
/** 復原或重做之後，編輯框可能還開著：接著打的字要另外記一步，不能算在開框時那一步裡。 */
let travelled = false;
export const needsUndoStep = (): boolean => travelled;
function dropUnchanged(now): void {
  while (sameText(undoStack.at(-1), now)){ undoStack.pop(); txnMarks.pop(); setUndoArmed(true); }   // 這一步沒了，接下來的修改要另外記
  Workbench.tbUpdateHistory?.();
}
/** 復原之後內容改過了，重做就失效。 */
export function expireRedo(now?): void {
  if (!redoStack.length || sameText(settled, now ?? snapshot())) return;
  redoStack.length = 0; txnRedo.length = 0;
  Workbench.tbUpdateHistory?.();
}
export let undoArmTimer;
/** 接著要做的事和剛才那一步算同一次復原：裡面不再另外記錄。 */
let joined = false;
export function sameUndoStep(work: () => unknown): void { joined = true; try { work(); } finally { joined = false; } }
export function pushUndo(){
  if (joined){ travelled = false; setUndoArmed(false); armUndoAfterPause(); return; }
  const snap = snapshot();
  // 兩個獨立指令可能早於延後同步。用已拍下的原文結清上一筆，讓交易起點和快照一致。
  if (losslessSyncTimer && !composing && !settings.srcmode && txnEnabled())
    losslessSyncActiveText(snap.md, 'before-undo-mark');
  expireRedo(snap); dropUnchanged(snap);
  undoStack.push(snap); travelled = false;
  txnMark(redoStack.length > 0);     /* CP100b:交易檢查點與快照堆疊平行 */
  if (undoStack.length > 120) undoStack.shift();
  setUndoArmed(false);
  if (typeof Workbench.tbUpdateHistory === 'function') Workbench.tbUpdateHistory();
  armUndoAfterPause();
}
/* 原始碼模式裡的每一步由輸入框自己復原，離開之後那些紀錄就用不到了。
   所以進去時記下當時的樣子，離開時有改過，就把整段修改算成一步，在一般畫面也能復原。 */
let beforeSource = null;
export function rememberBeforeSource(md){ beforeSource = { md, mark:txnMarkHere() }; }
export function pushSourceUndo(md){
  const from = beforeSource; beforeSource = null;
  if (!from || from.md === md) return;
  undoStack.push({ md:from.md, i:-1, off:0 });
  txnMarkSince(from.mark);
  if (undoStack.length > 120) undoStack.shift();
  redoStack.length = 0;
  Workbench.tbUpdateHistory();
}
export function armUndoAfterPause(){
  /* An earlier local host must not split a new replacement mid-word. */
  clearTimeout(undoArmTimer);
  undoArmTimer = setTimeout(()=> setUndoArmed(true), 400);
}
export function pushUndoSoft(){ if (undoArmed) pushUndo(); }
/* CP41(T4 Undo 效能):區塊級最小差異視窗。共同前綴+共同後綴夾出 [start,
   start+delCount) → ins 的替換窗;完全相同回 null。純函式,可 node 單測。 */
export function diffBlocks(a, b){
  let p = 0;
  const na = a.length, nb = b.length, min = Math.min(na, nb);
  while (p < min && a[p] === b[p]) p++;
  let sa = na, sb = nb;
  while (sa > p && sb > p && a[sa-1] === b[sb-1]){ sa--; sb--; }
  if (p === na && p === nb) return null;
  return { start: p, delCount: sa - p, ins: b.slice(p, sb) };
}
export function applySnapshot(s){
  /* CP46(T4b):殘留宿主防護 — 快路徑不重掛全文,若 undo 當下開著 plain/token
     編輯 span 或表格逐格編輯,其 contenteditable 宿主 DOM 不會像 mountDoc 那樣
     被自然抹除;先記下區塊索引,拼接後補一次 rerender 歸位(冪等,窗內重複無害)。 */
  const zPlain = (mathEditEl && mathEditInfo) ? mathEditInfo.i : -1;
  const zTable = tableEdit ? tableEdit.i : -1;
  Editing.resetEditModes();
  /* CP46(T4b):編輯中(activeIndex≥0)一併納入快路徑 — deactivate(true) 本就做
     「commit(帶 CP36 active-class 防呆)+單塊重渲染+activeIndex=-1+重新分頁」,
     正是進入 CP41 快路徑所需的全部前置;GitHub 模式打字後 ⌘Z 由全文重掛降為
     視窗拼接。論文模式 activeIndex 恆 -1,deactivate 立即返回,零影響。 */
  if (activeIndex >= 0) Editing.deactivate(true);
  /* CP41:undo/redo 原本一律 mountDoc 全文重掛 — 2058 區塊論文一次 undo ~2 秒。
     快路徑:diffBlocks 找最小視窗,≤8 塊就窗內拼接(改+重渲染/增/刪),毫秒級完成;
     視窗過大、頭部純插入(insertBlockAfter 無法定位 -1)或任何異常
     → 原路 mountDoc,行為與舊版完全一致。游標/啟用還原與 onEdited 流程不變。 */
  let fast = false, changedAt = -1;
  if (activeIndex < 0){
    try {
      const nxt = blocksOf(s.md);
      const d = diffBlocks(blocks, nxt);
      if (d) d.ins = d.ins.map(detached);
      changedAt = d ? d.start : -1;
      if (!d) fast = true;
      else if (d.delCount + d.ins.length <= 8 &&
               editor.children.length === blocks.length &&
               !(d.delCount === 0 && d.start === 0)){
        const ov = Math.min(d.delCount, d.ins.length);
        for (let k = 0; k < ov; k++){ blocks[d.start + k] = d.ins[k]; Editing.rerender(d.start + k); }
        for (let k = d.delCount - 1; k >= d.ins.length; k--) Editing.removeBlockAt(d.start + k);
        for (let k = ov; k < d.ins.length; k++) Editing.insertBlockAfter(d.start + k - 1, d.ins[k]);
        fast = true;
      }
    } catch(_){ fast = false; }
  }
  if (fast){
    for (const z of [zPlain, zTable])
      if (z >= 0 && z < blocks.length && editor.children[z]) Editing.rerender(z);
  }
  if (!fast) Editing.mountDoc(s.md);
  else Editing.paragraphView?.renew();
  settled = snapshot();                          // 論文模式會重新打開浮動框，那一步記錄不能讓重做失效
  if (s.i >= 0 && s.i < blocks.length) Editing.activate(s.i, s.off);
  else if (s.place && s.place.i < blocks.length && !inPaperMode()) returnTo(s.place);
  else if (!fast && changedAt >= 0 && !inPaperMode()){ // 整份重掛之後游標在文件最前面，放回改到的地方，接著打的字才不會跑到看不見的開頭
    const el = editor.children[Math.min(changedAt, editor.children.length - 1)];
    if (el){ content(el); getSelection()?.collapse(el, 0); }
  }
  else if (changedAt >= 0 && !inPaperMode() && caretUnseen()) returnTo({ i: Math.min(changedAt, blocks.length - 1) });
  travelled = true;
  if(s.blockSelection&&!s.place&&typeof restoreBlockCommandSelection==='function')restoreBlockCommandSelection(s.blockSelection);
  Editing.onEdited(true);
  if (typeof Workbench.tbUpdateHistory === 'function') Workbench.tbUpdateHistory();
}
export function cmdUndo(){
  // 選單與工具列也遵守鍵盤的組字規則。重掛快照會拆掉輸入法正在使用的文字節點。
  if (saveComposing()) return;
  /* 1.1.7.4：歷史擁有者由「模式」決定，不由瞬間 focus 決定。原始碼模式
     的輸入歷史屬於原生 textarea；即使使用者剛點過 PDF、側欄或選單，
     復原仍須回到 srcview，而不是誤查一般 Markdown 的 undoStack。 */
  if (settings.srcmode && typeof Editing.srcRunNativeHistory === 'function'){
    Editing.srcRunNativeHistory('undo'); return;
  }
  const now = snapshot();
  expireRedo(now); dropUnchanged(now); travelled = true;
  if (!undoStack.length){ toast('沒有可復原的步驟'); return; }
  // 復原結束上一批連打。下一筆修改必須另存快照，並使舊的重做失效。
  setUndoArmed(true);
  redoStack.push(now);
  const snapU = undoStack.pop();
  if (!(typeof txnPerformUndo === 'function' && txnPerformUndo(snapU))){
    applySnapshot(snapU);                        /* CP100b:交易路徑不可用 → 快照 fallback */
    if (typeof txnOnSnapshotFallback === 'function') txnOnSnapshotFallback();
  }
  settled = snapshot();
  if (typeof Workbench.tbUpdateHistory === 'function') Workbench.tbUpdateHistory();
}
export function cmdRedo(){
  if (saveComposing()) return;
  if (settings.srcmode && typeof Editing.srcRunNativeHistory === 'function'){
    Editing.srcRunNativeHistory('redo'); return;
  }
  const now = snapshot();
  expireRedo(now); dropUnchanged(now); travelled = true;
  if (!redoStack.length){ toast('沒有可重做的步驟'); return; }
  setUndoArmed(true);
  undoStack.push(now);
  const snapR = redoStack.pop();
  if (!(typeof txnPerformRedo === 'function' && txnPerformRedo(snapR))){
    applySnapshot(snapR);
    if (typeof txnOnSnapshotFallback === 'function') txnOnSnapshotFallback();
  }
  settled = snapshot();
  if (typeof Workbench.tbUpdateHistory === 'function') Workbench.tbUpdateHistory();
}
export function txnPerformUndo(snap){
  txnAlignFlush('undo-align');       /* 90ms 窗內未同步的輸入先入帳,單位與畫面一致 */
  /* 空單位(pushUndo 後內容未變):以 mark.hash 驗證後 no-op 成功,不觸發 fallback 自癒 */
  {
    const f = typeof activeFile === 'function' ? activeFile() : null;
    if (f && txnEnabled() && txnMarks.length){
      const mark = txnMarks[txnMarks.length - 1];
      if (mark.fileId === String(f.id)){
        const slot = txnLogs.get(mark.fileId);
        const list = slot ? slot.list : [];
        if (mark.len === list.length){
          const doc = typeof losslessActiveDoc === 'function' ? losslessActiveDoc() : null;
          if (doc && mark.hash && txnDocHash(doc) === mark.hash){
            txnMarks.pop();
            txnRedo.push({fileId:mark.fileId, chain:[], hash:mark.hash});
            if (txnRedo.length > 120) txnRedo.shift();
            applySnapshot({md:doc.getNormalizedText(), i:snap ? snap.i : -1, off:snap ? snap.off : 0, blockSelection:snap?.blockSelection, place:snap?.place});
            return true;
          }
          return false;
        }
      }
    }
  }
  const plan = txnUndoPlan();
  if (!plan) return false;
  try{
    const {mark, chain, file, slot} = plan;
    const d2 = txnReplayUnit(plan.doc,chain,true);
    if (chain[0].beforeHash && txnDocHash(d2) !== chain[0].beforeHash) return false;
    losslessDocs.set(String(file.id), d2);
    file.content = d2.serialize();
    slot.list.length = mark.len;
    slot.lastSelAfter = txnDeepSel(chain[0].selBefore);
    txnRedo.push({fileId:mark.fileId, chain});
    if (txnRedo.length > 120) txnRedo.shift();
    txnMarks.pop();
    /* undo 後文件=單位起點狀態;pushUndo 當下快照座標(snap)在此狀態下零映射即有效,
       為最精確游標來源;書籤(selBefore)作後備 — 供 CP100c 無快照交易使用。 */
    const pos = snap ? {i:snap.i, off:snap.off} : txnSelPos(d2, chain[0].selBefore);
    applySnapshot({md:d2.getNormalizedText(), i:pos ? pos.i : -1, off:pos ? pos.off : 0, blockSelection:snap?.blockSelection, place:snap?.place});
    return true;
  }catch(_){ return false; }
}
export function txnPerformRedo(snap){
  txnAlignFlush('redo-align');
  const f = typeof activeFile === 'function' ? activeFile() : null;
  if (!f || !txnEnabled() || !txnRedo.length) return false;
  const top = txnRedo[txnRedo.length - 1];
  if (top.fileId !== String(f.id)) return false;
  const doc = typeof losslessActiveDoc === 'function' ? losslessActiveDoc() : null;
  if (!doc) return false;
  if (!top.chain.length){                       /* 空單位 redo:hash 驗證後 no-op 成功 */
    if (!(top.hash && txnDocHash(doc) === top.hash)) return false;
    const slot0 = txnLogs.get(top.fileId);
    txnMarks.push({fileId:top.fileId, len:slot0 ? slot0.list.length : 0, hash:top.hash});
    if (txnMarks.length > 120) txnMarks.shift();
    txnRedo.pop();
    applySnapshot({md:doc.getNormalizedText(), i:snap ? snap.i : -1, off:snap ? snap.off : 0, blockSelection:snap?.blockSelection, place:snap?.place});
    return true;
  }
  if (top.chain[0].beforeHash && txnDocHash(doc) !== top.chain[0].beforeHash) return false;
  try{
    const d2 = txnReplayUnit(doc,top.chain,false);
    const lastHash = top.chain[top.chain.length - 1].afterHash;
    if (lastHash && txnDocHash(d2) !== lastHash) return false;
    losslessDocs.set(String(f.id), d2);
    f.content = d2.serialize();
    let slot = txnLogs.get(top.fileId);
    if (!slot){ slot = {list:[], lastSelAfter:null}; txnLogs.set(top.fileId, slot); }
    txnMarks.push({fileId:top.fileId, len:slot.list.length,
                   hash:top.chain[0].beforeHash || txnDocHash(doc)});
    if (txnMarks.length > 120) txnMarks.shift();
    slot.list.push(...top.chain);
    txnTrimLog(slot, top.fileId);
    slot.lastSelAfter = txnDeepSel(top.chain[top.chain.length - 1].selAfter);
    txnRedo.pop();
    const pos = snap ? {i:snap.i, off:snap.off} : txnSelPos(d2, top.chain[top.chain.length - 1].selAfter);
    applySnapshot({md:d2.getNormalizedText(), i:pos ? pos.i : -1, off:pos ? pos.off : 0, blockSelection:snap?.blockSelection, place:snap?.place});
    return true;
  }catch(_){ return false; }
}
