import {
  editContextBump,
  editContextEpoch,
  editContextStamp,
  editContextValid,
  paperEditContextValid,
  peIndex,
  peOriginal,
  setPeContext,
  setPeIndex,
  setPeOriginal,
} from '../core/edit-state.ts';
import { TT } from '../core/i18n.ts';
import { KEYMAP, eventSig } from '../core/keymap.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, blocks, editor, imeKey, inPaperMode, scroller, settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { commitMathEdit, onEdited, removeBlockAt } from '../editor/block-lifecycle.ts';
import { cp162Schedule } from '../editor/containers/projection.ts';
import { hidePaperPageCaret, paperEditCloseStale, pePageCaret, pePanel } from '../editor/edit-session.ts';
import { cmdRedo, cmdUndo, pushUndo } from '../editor/history.ts';
import { Editing } from '../core/services/editing.ts';
import { hideImgBar } from '../editor/image-toolbar.ts';
import { mountDoc } from '../editor/mount.ts';
import { paperRawToDomPoint } from '../editor/rendered-mapping.ts';
import { evenAgain } from '../layout/even-lines.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { splitToBlocks } from '../markdown/block-split.ts';
import { noIndentParts } from '../markdown/indent.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { isRevtexTheme } from '../markdown/revtex/options.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { structuredBlockParts } from '../markdown/structured-lines.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { rvxScheduleLayout } from './revtex/pages.ts';

export let peCaretRAF = 0;
export function paperCaretRect(point, el){
  if (!point) return null;
  if (point.peRect) return point.peRect;
  if (!point.node) return null;
  try {
    /* Chromium 在 mark／部分 inline box 內的 collapsed Range 偶爾回報另一行甚至
       行尾的座標；用相鄰真實 glyph 的邊界才是穩定的插入點。一般文字、粗斜體、
       連結、code 與跨行起點也同樣適用。 */
    if (point.node.nodeType === Node.TEXT_NODE){
      const n = point.node, len = n.data.length, q = document.createRange(); let rc;
      if (point.off < len){ q.setStart(n,point.off); q.setEnd(n,point.off+1); rc=q.getBoundingClientRect(); if(rc&&rc.height>0)return {left:rc.left,top:rc.top,height:rc.height,bottom:rc.bottom,right:rc.left,width:0}; }
      if (point.off > 0){ q.setStart(n,point.off-1); q.setEnd(n,point.off); rc=q.getBoundingClientRect(); if(rc&&rc.height>0)return {left:rc.right,top:rc.top,height:rc.height,bottom:rc.bottom,right:rc.right,width:0}; }
    }
    const r = document.createRange(); r.setStart(point.node, point.off); r.collapse(true);
    const rc = [...r.getClientRects()].find(x => x.height > 0) || r.getBoundingClientRect();
    if (rc && rc.height > 0) return rc;
  } catch(_){ }
  const er = el && el.getBoundingClientRect();
  if (!er) return null;
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
  return { left:er.left, top:er.top, right:er.left, bottom:er.top+lh, width:0, height:lh };
}
export function updatePaperPageCaret(){
  const c = pePageCaret(), ta = $('#pe-text');
  if (!c || !ta || peIndex < 0 || pePanel().classList.contains('pe-hidden') ||
      !inPaperMode() || settings.srcmode || ta.selectionStart !== ta.selectionEnd){ hidePaperPageCaret(); return; }
  const el = editor.children[peIndex];
  if (!el){ hidePaperPageCaret(); return; }
  const off = Math.max(0, Math.min(ta.value.length, ta.selectionStart));
  const point = paperRawToDomPoint(el, ta.value, off), r = paperCaretRect(point, el);
  if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)){ hidePaperPageCaret(); return; }
  const sr = scroller.getBoundingClientRect();
  if (r.bottom < sr.top || r.top > sr.bottom || r.left < sr.left || r.left > sr.right){ hidePaperPageCaret(); return; }
  const h = Math.max(10, Math.min(72, r.height || parseFloat(getComputedStyle(el).lineHeight) || 20));
  c.style.left = r.left + 'px'; c.style.top = r.top + 'px'; c.style.height = h + 'px';
  c.dataset.rawOff = String(off); c.dataset.block = String(peIndex);
  c.classList.remove('pe-caret-hidden');
}
export function schedulePaperPageCaret(){
  if (peCaretRAF) return;
  peCaretRAF = requestAnimationFrame(() => { peCaretRAF = 0; updatePaperPageCaret(); });
}
export function setPaperEditCaret(off, focus = true){
  const ta = $('#pe-text');
  if (!ta || peIndex < 0) return;
  const o = Math.max(0, Math.min(ta.value.length, off == null ? ta.selectionStart : Number(off) || 0));
  if (focus){ try { ta.focus({preventScroll:true}); } catch(_){ ta.focus(); } }
  ta.setSelectionRange(o,o); schedulePaperPageCaret();
}
/* CP126:空白 block 在論文模式仍需保留為可點擊的版面單位，但浮動 textarea 裡
   沒有相鄰 DOM 可讓 Backspace 吞掉整個 block。改在框內只對『視覺上完全空白』
   的段落顯示明確刪除鈕；非空內容不露出破壞性操作，避免誤刪正文。 */
export function paperEditBlank(raw){
  const p = typeof noIndentParts === 'function' ? noIndentParts(String(raw ?? '')) : { body:String(raw ?? '') };
  return !String(p.body ?? '').trim();
}
export function updatePaperDeleteButton(){
  const b = $('#pe-delete'), ta = $('#pe-text');
  if (!b || !ta) return;
  b.hidden = !(peIndex >= 0 && paperEditBlank(ta.value));
  b.textContent = TT('刪除此段落','Delete this paragraph');
  b.title = TT('刪除目前的空白段落','Delete the current empty paragraph');
}
export function deletePaperEditBlockBase(){
  if (!paperEditContextValid() || !paperEditBlank($('#pe-text').value)) return false;
  const i = peIndex, el = editor.children[i];
  if (el) el.classList.remove('pe-target');
  setPeIndex(-1); setPeOriginal(null); setPeContext(null);
  pePanel().classList.add('pe-hidden');
  hidePaperPageCaret();
  if (blocks.length <= 1){
    blocks[0] = '';
    if (editor.children[0]) editor.children[0].innerHTML = renderBlockHTML('');
  } else removeBlockAt(i);
  onEdited();
  Workbench.updateBlockInfo();
  schedulePaginate();
  return true;
}

/** 先收好浮動框。框裡打了空行會拆成好幾段，後面的段落跟著往後移；回傳原本的第 i 段現在是第幾段。 */
export function leavePaperEdit(i: number): number {
  const at = peIndex, before = blocks.length;
  commitPaperEdit();
  return at >= 0 && i > at ? i + blocks.length - before : i;
}
/** 框裡的字會不會拆成好幾段。 */
export const paperEditSplits = (): boolean => peIndex >= 0 && paperEditContextValid() && splitToBlocks($('#pe-text').value).length > 1;
export function openPaperEditBase(i, off){
  if (i < 0 || i >= blocks.length) return;
  /* CP128.2：浮動框已開在同一段時，A4 頁面的再次點擊不是 no-op；
     直接把 textarea 插入點搬到新 raw offset，面板位置與 Undo 歷史保持不變。 */
  if (peIndex === i && paperEditContextValid()){ setPaperEditCaret(off, true); return; }
  if(peIndex>=0&&!paperEditContextValid())paperEditCloseStale();
  i = leavePaperEdit(i);
  commitMathEdit(); exitTableEdit(); hideImgBar();
  setPeIndex(i); setPeOriginal(blocks[i]); setPeContext(editContextStamp(i));
  const names = { p:'段落', h:'標題', quote:'引言', ul:'清單', ol:'清單', task:'任務',
                  code:'程式碼', table:'表格', math:'公式', hr:'分隔線', empty:'新段落' };
  $('#pe-type').textContent = names[blockType(blocks[i] ?? '')] || '';
  const ta = $('#pe-text');
  ta.value = blocks[i];
  pePanel().classList.remove('pe-hidden');
  updatePaperDeleteButton();
  positionPePanel(i);
  autosizePe();
  pushUndo();
  const el = editor.children[i];
  if (el) el.classList.add('pe-target');
  const o = Math.min(ta.value.length, Math.max(0, off ?? ta.value.length));
  // 面板顯示前同段可能已被再次點選。延後只補焦點，不重放第一次點擊的位置。
  ta.setSelectionRange(o, o);
  const focusAt = () => {
    if (peIndex !== i || !paperEditContextValid() || pePanel().classList.contains('pe-hidden')) return;
    try { ta.focus({ preventScroll:true }); } catch(_){ ta.focus(); }
    schedulePaperPageCaret();
  };
  focusAt();
  /* CP39:positionPePanel() 會先把面板 visibility:hidden,再於 rAF 顯示。
     隱藏中的 textarea 在 Chromium/Safari 可能拒絕 focus,造成剛開框後快捷鍵無效;
     同一幀排在定位 callback 後再聚焦一次,確保真實鍵盤輸入直接進入浮動框。 */
  requestAnimationFrame(focusAt);
}
export function positionPePanelBase(i){
  const p = pePanel();
  const el = editor.children[i];
  const r = el ? el.getBoundingClientRect() : { left: innerWidth/2 - 330, bottom: 120, top: 120 };
  p.style.visibility = 'hidden';
  p.style.left = '0px'; p.style.top = '0px';
  requestAnimationFrame(() => {
    const w = p.offsetWidth, h = p.offsetHeight;
    let left = Math.max(12, Math.min(r.left, innerWidth - w - 12));
    let top = r.bottom + 12;
    if (top + h > innerHeight - 12) top = r.top - h - 12;
    if (top < 12) top = Math.max(12, (innerHeight - h) / 2);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
    p.style.visibility = '';
  });
}
export function autosizePe(){
  const ta = $('#pe-text');
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.5) + 'px';
}
export function paperEditSyncFromTextareaBase(){
  if (!paperEditContextValid()){if(peIndex>=0)paperEditCloseStale();return false;}
  const value=$('#pe-text').value,changed=blocks[peIndex]!==value;
  blocks[peIndex]=value;
  const el=editor.children[peIndex];
  if(el&&changed){el.innerHTML=renderBlockHTML(value);evenAgain([el]);}
  if(changed)onEdited();
  autosizePe();updatePaperDeleteButton();schedulePaperPageCaret();
  setTimeout(schedulePaperPageCaret,90);
  return changed;
}
export function livePaperEdit(){paperEditSyncFromTextarea();}
/* commit=false → 還原開啟前的原始碼 */
export function finishPaperEditBase(commit){
  if (peIndex < 0) return;
  if(!paperEditContextValid()){paperEditCloseStale();return;}
  const i = peIndex;
  const el = editor.children[i];
  if (el) el.classList.remove('pe-target');
  if (!commit){
    blocks[i] = peOriginal;
    if (el){ el.innerHTML = renderBlockHTML(blocks[i]); evenAgain([el]); }
    onEdited();
  } else {
    const finalValue=$('#pe-text').value,changedAtClose=blocks[i]!==finalValue;
    /* 即使最後一次 input 尚未送達，也以關框當下的 textarea 為權威值。 */
    blocks[i]=finalValue;
    if(el&&changedAtClose){el.innerHTML=renderBlockHTML(finalValue);evenAgain([el]);}
    let pieces = splitToBlocks(finalValue);
    if (!pieces.length) pieces = [''];
    if (pieces.length !== 1){                      // 編輯框內打了空行 → 拆成多個區塊
      blocks.splice(i, 1, ...pieces);
      mountDoc(serialize());
      onEdited(true);
    } else if(changedAtClose) onEdited();
  }
  setPeIndex(-1); setPeOriginal(null); setPeContext(null);
  pePanel().classList.add('pe-hidden');
  hidePaperPageCaret();
  updatePaperDeleteButton();
  schedulePaginate();
}
export const commitPaperEdit = () => finishPaperEdit(true);
export function positionPePanel(i){
  if(!isRevtexTheme())return positionPePanelBase(i);
  const p=pePanel(),el=document.querySelector('#revtex-wysiwyg [data-rvx-source-index="'+i+'"]'),r=el?el.getBoundingClientRect():{left:innerWidth/2-330,bottom:120,top:120};
  p.style.visibility='hidden';p.style.left='0px';p.style.top='0px';requestAnimationFrame(()=>{const w=p.offsetWidth,h=p.offsetHeight;let left=Math.max(12,Math.min(r.left,innerWidth-w-12)),top=r.bottom+10;if(top+h>innerHeight-12)top=r.top-h-10;if(top<12)top=Math.max(12,(innerHeight-h)/2);p.style.left=left+'px';p.style.top=top+'px';p.style.visibility='';});
}
export function openPaperEdit(i,off){const r=openPaperEditBase(i,off);if(isRevtexTheme()){document.querySelectorAll('#revtex-wysiwyg .rvx-edit-target').forEach(x=>x.classList.remove('rvx-edit-target'));document.querySelector('#revtex-wysiwyg [data-rvx-source-index="'+i+'"]')?.classList.add('rvx-edit-target');}return r;}
export function paperEditSyncFromTextarea(){const r=paperEditSyncFromTextareaBase();if(isRevtexTheme())rvxScheduleLayout();return r;}
export function finishPaperEditLayer1(commit){const r=finishPaperEditBase(commit);if(isRevtexTheme())rvxScheduleLayout(true);return r;}

/* Reapply after local Paper/table/token hosts close. */
export function finishPaperEdit(commit){const r=finishPaperEditLayer1(commit);cp162Schedule();return r;}
export function deletePaperEditBlock(){const r=deletePaperEditBlockBase();cp162Schedule();return r;}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP137_EDIT_CONTEXT__={stamp:editContextStamp,valid:editContextValid,bump:editContextBump,get epoch(){return editContextEpoch;},paperValid:paperEditContextValid};

$('#pe-text').addEventListener('input', livePaperEdit);
['keyup','click','select','focus','compositionend'].forEach(type =>
  $('#pe-text').addEventListener(type, schedulePaperPageCaret));
scroller.addEventListener('scroll', schedulePaperPageCaret, {passive:true});
window.addEventListener('resize', schedulePaperPageCaret, {passive:true});
$('#pe-text').addEventListener('keydown', e => {
  e.stopPropagation();
  if (imeKey(e)) return;   // CP42:組字中 Esc/Enter 屬於輸入法(取消/確認候選字),不得關框、跳段或觸發格式快捷鍵
  if (e.key === 'Escape'){ e.preventDefault(); finishPaperEdit(false); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)){ e.preventDefault(); finishPaperEdit(true); return; }
  /* 復原會重新打開浮動框。框裡什麼都還沒改時，文字框自己沒有可復原、重做的東西，要交給整份文件的 */
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'KeyZ' && paperEditContextValid() && $('#pe-text').value === peOriginal){
    e.preventDefault(); if (e.shiftKey) cmdRedo(); else cmdUndo(); return;
  }
  if (e.key === 'Tab'){
    e.preventDefault();
    const p=structuredBlockParts($('#pe-text').value);
    if(p&&p.isList){Editing.applyListIndent(!!e.shiftKey);return;}
    if(!e.shiftKey)document.execCommand('insertText', false, '  ');
    return;
  }
  /* CP115:pe-text 會 stopPropagation，故需在此轉送「已明確支援 textarea」的命令。
     ⌘Z／⇧⌘Z 不轉送給應用程式 undo（會關閉浮動框），而是保留 textarea 原生預設；
     peReplaceRange 讓格式與段落轉換都進入同一原生歷史，因而可逐步復原／重做。
     圖片、表格、程式碼／數學區塊與縮排等會改變區塊數或依賴 editor Selection，仍排除。 */
  const c = KEYMAP[eventSig(e)];
  const paperInline = new Set([
    'file.save','file.saveAsMD',
    'format.bold','format.italic','format.underline','format.code',
    'format.strike','format.mark','format.math','format.link','format.clear','para.noindent',
    'para.h1','para.h2','para.h3','para.h4','para.h5','para.h6','para.p',
    'para.hUp','para.hDown','para.quote','para.ul','para.ol','para.task','para.indent','para.outdent'
  ]);
  if (c && paperInline.has(c.id)){ e.preventDefault(); c.run(); }
});
$('#pe-done').addEventListener('click', () => finishPaperEdit(true));
$('#pe-cancel').addEventListener('click', () => finishPaperEdit(false));
$('#pe-delete').addEventListener('click', () => deletePaperEditBlock());
$('#pe-next').addEventListener('click', () => {
  const at = peIndex;
  if (at < 0) return;
  const cnt = Math.max(1, splitToBlocks($('#pe-text').value).length || 1);
  finishPaperEdit(true);
  const idx = Math.min(at + cnt, blocks.length);
  blocks.splice(idx, 0, '');
  const el = document.createElement('div');
  el.className = 'block';
  el.innerHTML = renderBlockHTML('');
  editor.insertBefore(el, editor.children[idx] || null);
  onEdited();
  openPaperEdit(idx, 0);
});
/* 標題列拖曳 */
(() => {
  const head = $('#pe-head');
  let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
  head.addEventListener('mousedown', e => {
    dragging = true; sx = e.clientX; sy = e.clientY;
    const p = pePanel();
    ox = parseFloat(p.style.left) || 0; oy = parseFloat(p.style.top) || 0;
    e.preventDefault();
  });
  document.addEventListener('mousemove', e => {
    if (!dragging) return;
    const p = pePanel();
    p.style.left = Math.max(4, Math.min(ox + e.clientX - sx, innerWidth - 80)) + 'px';
    p.style.top  = Math.max(4, Math.min(oy + e.clientY - sy, innerHeight - 40)) + 'px';
  });
  document.addEventListener('mouseup', () => dragging = false);
})();
/* 點面板外(且不在編輯區內)→ 提交關閉;編輯區內的點擊由下方路由接手 */
document.addEventListener('mousedown', e => {
  if (peIndex < 0) return;
  const history=(e.target as HTMLElement).closest&&(e.target as HTMLElement).closest('#ty-toolbar .tb-btn[data-action="undo"],#ty-toolbar .tb-btn[data-action="redo"]');
  if(history&&paperEditContextValid())return;  // native textarea history still owns this valid PE
  if ((e.target as HTMLElement).closest && ((e.target as HTMLElement).closest('#pe-panel,#findbar') || (e.target as HTMLElement).closest('#img-bar'))) return;
  if (editor.contains((e.target as any))) return;
  finishPaperEdit(true);
}, true);
}
