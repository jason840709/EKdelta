import {
  inlineAcceptTransaction,
  inlineApplyHostResult,
  inlineCommitLocalSession,
  inlineDiffWindow,
  inlineForbiddenTagCount,
  inlineLocalSessionContext,
  inlineProtectedMessage,
  inlineProtectedRaw,
  inlinePunctuationEntityCount,
  inlineRestoreRenderedSelection,
  inlineSourceBlockContext,
  inlineTransactionAudit,
} from './inline-commands.ts';
import { insertParagraphSyntax } from './paragraph-commands.ts';
import { inlineParagraphSelectionContext, peReplaceRange, srcReplaceRange } from './replace-range.ts';
import { setCaretRange } from '../core/caret.ts';
import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  paperEditContextValid,
  peIndex,
} from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  $,
  activeIndex,
  blocks,
  editor,
  setSuppressSel,
  settings,
  srcview,
  suppressSel,
  undoStack,
} from '../core/state.ts';
import { getRawText, serialize } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import { activate, onEdited } from '../editor/block-lifecycle.ts';
import { blockCommandSelectionTouchesCode } from '../editor/block-selection.ts';
import {
  cp162PointToRaw,
  cp162SelectionRawRange,
  cp162SetRawSelection,
  cp162SuspendForBlock,
} from '../editor/containers/projection.ts';
import { cp191Dispatch } from '../editor/containers/view.ts';
import { multiBlockSelection } from '../editor/cross-block.ts';
import { clearStaleMathEdit, paperEditCloseStale } from '../editor/edit-session.ts';
import { pushUndo } from '../editor/history.ts';
import {
  paragraphBindingCall,
  paragraphBindingMessage,
  paragraphCommitPaperHost,
  paragraphRestoreSelection,
} from '../editor/paragraph-binding.ts';
import {
  blockElOf,
  blockIndexOf,
  offsetInBlock,
  paperPointToRaw,
  visibleToRaw,
} from '../editor/rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import {
  clearInlineFormatting,
  genericWrapTransform,
  inlineFormatTransform,
  inlineSemanticRange,
} from '../markdown/format/delimiters.ts';
import { inlineFormatRanges, rangeIntersects } from '../markdown/format/ranges.ts';
import { mathRangesOf } from '../markdown/math-render.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { autosizePe, paperEditSyncFromTextarea, schedulePaperPageCaret } from '../thesis/page-edit.ts';

/* CP137：rendered selection 端點保留精確 raw offset；只有公式維持原子 token。 */
export function inlineRenderedPoint(el, raw, node, off){
  if (!node || !el || !el.contains(node)) return null;
  const host = node.nodeType === 1 ? node : node.parentElement;
  const mt = host && host.closest ? host.closest('[data-mi]') : null;
  if (mt && el.contains(mt)){
    const rr = mathRangesOf(raw)[+mt.dataset.mi];
    if (rr) return { tok:{start:rr.start,end:rr.end}, protected:true };
  }
  const q = paperPointToRaw(el, raw, node, off);
  return q == null ? null : { off:q };
}
export function inlineRenderedOffsets(el, raw, sel){
  const p1 = inlineRenderedPoint(el, raw, sel.anchorNode, sel.anchorOffset);
  const p2 = sel.isCollapsed ? p1 : inlineRenderedPoint(el, raw, sel.focusNode, sel.focusOffset);
  if (!p1 || !p2) return null;
  const key = p => p.tok ? p.tok.start : p.off;
  const [P,Q] = key(p1) <= key(p2) ? [p1,p2] : [p2,p1];
  return {
    s:P.tok ? P.tok.start : P.off,
    e:Q.tok ? Q.tok.end : Q.off
  };
}
/* A visible selection may remove only one side of a pair. Keep that
   delimiter next to the surviving text, not around the first key. Use
   the same source projections as inline commands, including a pending
   local edit. Do not guess offsets across a protected or stale range. */
export function inlineTypedSelection(el, i, sel){
  const local = mathEditEl && inlineLocalSessionContext(sel);
  if (mathEditEl && (!local || local.stale || local.crossBlock ||
      local.info.isMath || local.blockEl !== el)) return null;
  const raw = local ? local.currentRaw : blocks[i];
  if (!raw || raw.includes('\n')) return null;
  const offsets = local || inlineRenderedOffsets(el, raw, sel);
  if (!offsets || offsets.s >= offsets.e) return null;
  const {s, e} = offsets;
  const {ranges, syntax, protectedMask} = inlineFormatRanges(raw);
  let selected = '';
  for (let k = s; k < e; k++){
    if (protectedMask[k]) return null;
    if (!syntax[k]) selected += raw[k];
  }
  if (!selected || selected !== sel.toString()) return null;
  let start = s, end = e, left = '', right = '', crossed = false;
  for (const r of ranges){
    if (!rangeIntersects(s, e, r.start, r.end)) continue;
    if (!inlineSemanticRange(r)) return null;
    if (s >= r.innerStart && e <= r.innerEnd) continue;
    crossed = true;
    if (s <= r.innerStart) start = Math.min(start, r.start);
    else left = r.closeText + left;
    if (e >= r.innerEnd) end = Math.max(end, r.end);
    else right += r.openText;
  }
  if (!crossed) return null;
  // A Markdown delimiter touching a space would stop formatting the
  // surviving word. Preserve the space on the outside of the delimiter.
  let prefix = raw.slice(0, start), suffix = raw.slice(end);
  if (left) prefix = prefix.replace(/\s*$/, space => left + space);
  if (right) suffix = suffix.replace(/^\s*/, space => space + right);
  return {prefix, suffix};
}
export function inlineApplyParagraphSelection(ctx,transformer,options){
  if(!paragraphCommitPaperHost(ctx.i,ctx.raw)){paragraphBindingMessage();return false;}
  if(inlineProtectedRaw(ctx.raw)){inlineProtectedMessage();return false;}
  const result=transformer(ctx.raw,ctx.s,ctx.e);
  if(!result||!inlineAcceptTransaction(ctx.raw,result,ctx.s,ctx.e,options)||!result.changed)return false;
  pushUndo();
  if(typeof undoStack!=='undefined'&&undoStack.length)undoStack[undoStack.length-1].blockSelection={i:ctx.i,start:ctx.s,end:ctx.e,backward:ctx.backward,rendered:true};
  blocks[ctx.i]=result.text;
  onEdited();
  paragraphBindingCall('refresh',ctx.i);
  if(typeof paragraphRestoreSelection==='function')paragraphRestoreSelection(ctx.i,result.start,result.end,ctx.backward);
  Workbench.updateBlockInfo();schedulePaginate();return true;
}
export function runInlineTransformBase(transformer, options){
  const peHost=$('#pe-text'),ownsNativeHost=peHost&&peIndex>=0&&document.activeElement===peHost||mathEditEl&&mathEditEl.isConnected;
  const paragraphContext=!settings.srcmode&&!ownsNativeHost?inlineParagraphSelectionContext(getSelection()):null;
  if(paragraphContext&&paragraphContext.stale){paragraphBindingMessage();return false;}
  if(paragraphContext&&paragraphContext.protected){inlineProtectedMessage();return false;}
  if(paragraphContext&&paragraphContext.crossBlock){paragraphBindingMessage('crossSource');return false;}
  if(blockCommandSelectionTouchesCode()){inlineProtectedMessage();return false;}
  options = options || {};
  const clearMode = options.kind === 'clear';

  /* Source Mode:只允許同一個 block；以最小差異寫回 textarea，保留原生 Undo。 */
  if (settings.srcmode){
    const v = srcview.value, ctx = inlineSourceBlockContext(v, srcview.selectionStart, srcview.selectionEnd);
    if (!ctx){ toast(TT('請只選取同一個段落內的文字','Select text within a single paragraph')); return false; }
    if (inlineProtectedRaw(ctx.raw)){ inlineProtectedMessage(); return false; }
    const result = transformer(ctx.raw, ctx.s, ctx.e);
    if (!result || !inlineAcceptTransaction(ctx.raw,result,ctx.s,ctx.e,options)){ srcview.focus(); srcview.setSelectionRange(ctx.base + (result ? result.start : ctx.s), ctx.base + (result ? result.end : ctx.e)); return false; }
    if (!result.changed){ srcview.focus(); srcview.setSelectionRange(ctx.base + result.start, ctx.base + result.end); return false; }
    const d = inlineDiffWindow(ctx.raw, result.text);
    const native = srcReplaceRange(ctx.base + d.start, ctx.base + d.end, d.text);
    srcview.focus(); srcview.setSelectionRange(ctx.base + result.start, ctx.base + result.end);
    if (!native) srcview.dispatchEvent(new Event('input', { bubbles:true }));
    return true;
  }

  const sel = getSelection();
  const anc = sel && sel.rangeCount ? sel.anchorNode : null;
  const ancEl = anc ? (anc.nodeType === 1 ? anc : anc.parentElement) : null;

  /* Paper/TW_THESIS 浮動 textarea:維持頁面渲染態，命令進入 textarea 原生歷史。 */
  const pe = $('#pe-text');
  if (pe && peIndex >= 0 && document.activeElement === pe){
    if(!paperEditContextValid()){paperEditCloseStale();return false;}
    const raw = pe.value;
    if (inlineProtectedRaw(raw)){ inlineProtectedMessage(); return false; }
    const ps=pe.selectionStart,peEnd=pe.selectionEnd,result = transformer(raw, ps, peEnd);
    if (!result || !inlineAcceptTransaction(raw,result,ps,peEnd,options)){ pe.focus(); pe.setSelectionRange(result ? result.start : ps, result ? result.end : peEnd); return false; }
    if (!result.changed){ pe.focus(); pe.setSelectionRange(result.start,result.end); return false; }
    const d = inlineDiffWindow(raw, result.text);
    peReplaceRange(d.start, d.end, d.text);
    pe.focus(); pe.setSelectionRange(result.start, result.end);
    /* execCommand 的 input 事件在不同 Chromium/Safari 時序不一致；命令返回前強制
       將 textarea 值提交到 blocks，不能把持久化寄託在稍後才可能到達的事件。 */
    paperEditSyncFromTextarea();
    schedulePaperPageCaret();
    return true;
  }

  /* CP138：只要局部宿主仍開著，同區塊的任何 selection 都先投影到 canonical raw。
     不再以 anchorNode 是否在宿主內決定分流；正向／反向拖曳與跨宿主選取完全同路。 */
  if (mathEditEl && mathEditEl.isConnected){
    if(!mathEditInfo||!editContextValid(mathEditInfo,mathEditInfo.i)){clearStaleMathEdit();return false;}
    if (mathEditInfo.isMath){ inlineProtectedMessage(); return false; }
    const ctx=inlineLocalSessionContext(sel);
    if(ctx&&ctx.stale){clearStaleMathEdit();toast(TT('編輯內容已更新，請重新選取後再套用格式','The content changed; select the text again'));return false;}
    if(ctx&&ctx.crossBlock){toast(TT('請只選取同一段落內的文字','Select text within a single paragraph'));return false;}
    if(ctx){
      const result=transformer(ctx.currentRaw,ctx.s,ctx.e);
      if(!result||!inlineAcceptTransaction(ctx.currentRaw,result,ctx.s,ctx.e,options))return false;
      if(!result.changed)return false;
      return inlineCommitLocalSession(ctx,result);
    }
  }

  /* 表格逐格編輯:只處理目前儲存格文字，不改 Markdown 表格骨架。 */
  const cell = ancEl && (ancEl as HTMLElement).closest ? (ancEl as HTMLElement).closest('td[contenteditable="true"], th[contenteditable="true"]') : null;
  if (cell && editor.contains(cell)){
    const raw = getRawText(cell);
    const a = offsetInBlock(cell, sel.anchorNode, sel.anchorOffset);
    const f = sel.isCollapsed ? a : offsetInBlock(cell, sel.focusNode, sel.focusOffset);
    const cs=Math.min(a,f),ce=Math.max(a,f),result = transformer(raw, cs, ce);
    if(!result||!inlineAcceptTransaction(raw,result,cs,ce,options))return false;
    return inlineApplyHostResult(cell, result, { inputEvent:true });
  }

  if(paragraphContext)return inlineApplyParagraphSelection(paragraphContext,transformer,options);
  if (!anc){ toast(TT('請先點入文字','Click in text first')); return false; }
  const el = blockElOf(anc);
  if (!el){ toast(TT('請先點入文字','Click in text first')); return false; }
  if (!sel.isCollapsed && blockElOf(sel.focusNode) !== el){ toast(TT('請只選取同一段落內的文字','Select text within a single paragraph')); return false; }
  const i = blockIndexOf(el);
  const isActive = activeIndex === i && el.classList.contains('active');
  const raw = isActive ? getRawText(el) : String(blocks[i] == null ? '' : blocks[i]);
  if (inlineProtectedRaw(raw)){ inlineProtectedMessage(); return false; }

  let s,e;
  if (isActive){
    const a = offsetInBlock(el, sel.anchorNode, sel.anchorOffset);
    const f = sel.isCollapsed ? a : offsetInBlock(el, sel.focusNode, sel.focusOffset);
    s = Math.min(a,f); e = Math.max(a,f);
  } else {
    const p = inlineRenderedOffsets(el, raw, sel);
    if (!p){ toast(TT('無法定位選取範圍','Could not locate the selection')); return false; }
    s = p.s; e = p.e;
  }
  const result = transformer(raw,s,e);
  if (!result || !inlineAcceptTransaction(raw,result,s,e,options)){
    if (isActive) setCaretRange(el, result ? result.start : s, result ? result.end : e);
    else inlineRestoreRenderedSelection(el, raw, result ? result.start : s, result ? result.end : e);
    return false;
  }
  if (!result.changed){
    if (isActive) setCaretRange(el,result.start,result.end);
    else inlineRestoreRenderedSelection(el,raw,result.start,result.end);
    return false;
  }

  pushUndo();
  blocks[i] = result.text;
  if (isActive){
    el.className = activeClassFor(result.text);
    el.textContent = result.text;
    setCaretRange(el, result.start, result.end);
  } else {
    /* 一般 Markdown 與 Paper/TW_THESIS 一律留在渲染態；不得短暫顯示整段 raw。 */
    setSuppressSel(suppressSel + 1);
    el.innerHTML = renderBlockHTML(result.text);
    requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
    inlineRestoreRenderedSelection(el, result.text, result.start, result.end);
  }
  if (peIndex === i && pe && paperEditContextValid()){
    pe.value = result.text;
    pe.setSelectionRange(result.start,result.end);
    autosizePe(); schedulePaperPageCaret();
  }
  onEdited(); Workbench.updateBlockInfo();
  return true;
}
export function wrapSelection(mark, endMark = mark){
  if (mark === '**' && endMark === '**') return cmdBold();
  if (mark === '*' && endMark === '*') return cmdItalic();
  if (mark === '`' && endMark === '`') return cmdCode();
  if (mark === '~~' && endMark === '~~') return cmdStrike();
  if (mark === '==' && endMark === '==') return cmdMark();
  if (mark === '<u>' && endMark === '</u>') return cmdUnderline();
  if (mark === '$' && endMark === '$') return cmdInlineMath();
  if (mark === '[' && endMark === '](url)') return cmdLink();
  return runInlineTransform((v,s,e) => {
    const inner=v.slice(s,e), text=v.slice(0,s)+mark+inner+endMark+v.slice(e);
    return {text,start:s+mark.length,end:s+mark.length+inner.length,changed:true};
  }, {kind:'generic'});
}
export const cmdBold      = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'bold'), {kind:'bold'});
export const cmdItalic    = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'italic'), {kind:'italic'});
export const cmdCode      = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'code'), {kind:'code'});
export const cmdStrike    = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'strike'), {kind:'strike'});
export const cmdMark      = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'mark'), {kind:'mark'});
export const cmdUnderline = () => runInlineTransform((v,s,e)=>inlineFormatTransform(v,s,e,'underline'), {kind:'underline'});
export const cmdInlineMath= () => runInlineTransform((v,s,e)=>genericWrapTransform(v,s,e,'math'), {kind:'math'});
export const cmdLink      = () => runInlineTransform((v,s,e)=>genericWrapTransform(v,s,e,'link'), {kind:'link'});
export function cmdImage(){ insertParagraphSyntax('![描述](圖片網址)'); }
export function cmdClearFormat(){
  return runInlineTransform((v,s,e)=>clearInlineFormatting(v,s,e), {kind:'clear'});
}

/* 複製為 Markdown(⇧⌘C):輸出選取範圍的原始 Markdown */
export function cmdCopyMDBase(){
  let text = '';
  const sel = getSelection();
  const multi = multiBlockSelection();
  if (multi){
    const sRaw = multi.si === activeIndex ? multi.so : visibleToRaw(blocks[multi.si], multi.so);
    const eRaw = multi.ei === activeIndex ? multi.eo : visibleToRaw(blocks[multi.ei], multi.eo);
    const mid = blocks.slice(multi.si + 1, multi.ei);
    text = [blocks[multi.si].slice(sRaw), ...mid, blocks[multi.ei].slice(0, eRaw)].join('\n');
  } else if (!sel.isCollapsed){
    const el = blockElOf(sel.anchorNode);
    if (el){
      const i = blockIndexOf(el);
      const a = offsetInBlock(el, sel.anchorNode, sel.anchorOffset);
      const b = offsetInBlock(el, sel.focusNode, sel.focusOffset);
      let s = Math.min(a, b), e = Math.max(a, b);
      if (i !== activeIndex){ s = visibleToRaw(blocks[i], s); e = visibleToRaw(blocks[i], e); }
      text = (i === activeIndex ? getRawText(el) : blocks[i]).slice(s, e);
    }
  } else {
    text = serialize();                       // 沒有選取:複製整份文件
  }
  if (!text){ toast('沒有可複製的內容'); return; }
  const done = () => toast(TT('已複製 Markdown（','Copied Markdown (') + text.length + TT(' 字元）',' chars)'));
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
export function fallbackCopy(text, done){
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch(_){ toast('複製失敗'); }
  ta.remove();
}
/* CP174.7: CP162's legacy range adapter expands points inside every
   style token to the whole wrapper. That is useful for copy/toggle commands,
   but a colour overlay must keep the user's exact character interval. Plain
   blocks already have the canonical CP137/CP138 precise mapper, so colours
   bypass this pre-adapter there. Recursive container fragments only need the
   source-line base added to that same mapper; never fall back to a whole-token
   snap after the precise mapper fails. */
function cp162ColorSelectionRawRange(){
  const sel=getSelection();if(!sel||!sel.rangeCount||sel.isCollapsed)return null;
  const rg=sel.getRangeAt(0);
  const projected=node=>{const h=node&&(node.nodeType===1?node:node.parentElement);return h&&h.closest?h.closest('.cp162-container-root'):null;};
  if(!projected(rg.startContainer)&&!projected(rg.endContainer))return null;
  const point=(node,off)=>{
    const h=node&&(node.nodeType===1?node:node.parentElement),frag=h&&h.closest?h.closest('.cp162-source-fragment'):null;
    if(frag&&editor.contains(frag)){
      const i=+frag.dataset.cp162SourceIndex,s=+frag.dataset.cp162SourceStart,e=+frag.dataset.cp162SourceEnd;
      const raw=String(blocks[i]??'').slice(s,e),p=inlineRenderedPoint(frag,raw,node,off);
      if(!p)return null;
      return p.tok?{i,off:s+p.tok.start,tok:{start:s+p.tok.start,end:s+p.tok.end}}:{i,off:s+p.off};
    }
    if(projected(node))return cp162PointToRaw(node,off); // structural fragment boundary, no style token
    const el=blockElOf(node);if(!el)return null;const i=[...editor.children].indexOf(el);if(i<0)return null;
    if(el.classList.contains('active'))return {i,off:offsetInBlock(el,node,off)};
    const p=inlineRenderedPoint(el,String(blocks[i]??''),node,off);if(!p)return null;
    return p.tok?{i,off:p.tok.start,tok:p.tok}:{i,off:p.off};
  };
  let a=point(rg.startContainer,rg.startOffset),b=point(rg.endContainer,rg.endOffset);
  if(!a||!b)return {unsafe:true};
  const key=x=>x.i*100000000+x.off;if(key(a)>key(b)){const t=a;a=b;b=t;}
  return {iS:a.i,offS:a.tok?a.tok.start:a.off,iE:b.i,offE:b.tok?b.tok.end:b.off};
}
export function runInlineTransform(transformer,options){
  const boundSelection=getSelection(),boundRange=boundSelection&&boundSelection.rangeCount?boundSelection.getRangeAt(0):null;
  if(!settings.srcmode&&boundRange&&cp191Dispatch('rangeProtected',boundRange,{crossSourceOnly:true}).handled)
    return runInlineTransformBase(transformer,options);
  const chosen=getSelection(),insideCode=node=>(node?.nodeType===1?node:node?.parentElement)?.closest?.('[data-cp190-inline-code]');
  const insideLiteral=node=>(node?.nodeType===1?node:node?.parentElement)?.closest?.('.cp162-source-fragment.cp190-literal');
  if(!settings.srcmode&&chosen&&(insideLiteral(chosen.anchorNode)||insideLiteral(chosen.focusNode))){toast(TT('這段目前顯示原文，請在原稿模式修改格式','This passage is shown as source; edit its formatting in source mode'));return false;}
  if(!settings.srcmode&&chosen&&(insideCode(chosen.anchorNode)||insideCode(chosen.focusNode))){inlineProtectedMessage();return false;}
  if(typeof blockCommandSelectionTouchesCode==='function'&&blockCommandSelectionTouchesCode()){
    inlineProtectedMessage();return false;
  }
  /* A structured local host already maps its text into the canonical block
     (including nested heading prefixes). Re-activating the whole block here
     would discard that offset and style the marker instead of the selection. */
  if(typeof mathEditEl!=='undefined'&&mathEditEl&&mathEditEl.isConnected&&mathEditInfo)
    return runInlineTransformBase(transformer,options);
  if(options&&options.kind==='color'){
    const rr=cp162ColorSelectionRawRange();
    if(!rr)return runInlineTransformBase(transformer,options);
    if(rr.unsafe){toast(TT('無法精準定位選取範圍，請重新選取後再套用顏色','Could not locate the exact selection; select the text again'));return false;}
    if(rr.iS!==rr.iE){toast(TT('請只選取同一個段落內的文字','Select text within a single paragraph'));return false;}
    cp162SuspendForBlock(rr.iS);activate(rr.iS,rr.offE);cp162SetRawSelection(rr.iS,rr.offS,rr.offE);
    return runInlineTransformBase(transformer,options);
  }
  const rr=cp162SelectionRawRange();
  if(rr&&rr.iS!==rr.iE){toast(TT('請只選取同一段落內的文字','Select text within a single paragraph'));return false;}
  if(rr&&rr.iS===rr.iE){cp162SuspendForBlock(rr.iS);activate(rr.iS,rr.offE);cp162SetRawSelection(rr.iS,rr.offS,rr.offE);return runInlineTransformBase(transformer,options);}
  return runInlineTransformBase(transformer,options);
}
export function cmdCopyMD(){const rr=cp162SelectionRawRange();if(!rr)return cmdCopyMDBase();const text=rr.text||'';if(!text){toast('沒有可複製的內容');return;}const done=()=>toast(TT('已複製 Markdown（','Copied Markdown (')+text.length+TT(' 字元）',' chars)'));if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done).catch(()=>fallbackCopy(text,done));else fallbackCopy(text,done);}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.__CP137_INLINE_TRANSACTION__={audit:inlineTransactionAudit,forbidden:inlineForbiddenTagCount,entities:inlinePunctuationEntityCount};
window.__CP138_CANONICAL_INLINE__={session:inlineLocalSessionContext,syncPaper:()=>paperEditSyncFromTextarea(),get host(){return mathEditEl;}};
}
