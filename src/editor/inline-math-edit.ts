import { caretOffsetIn, setCaret } from '../core/caret.ts';
import {
  editContextStamp,
  editContextValid,
  mathEditEl,
  mathEditInfo,
  setMathEditEl,
  setMathEditInfo,
} from '../core/edit-state.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import {
  activeIndex,
  blocks,
  composing,
  editor,
  inPaperMode,
  setActiveIndex,
  setSuppressSel,
  settings,
  suppressSel,
  undoStack,
} from '../core/state.ts';
import { pendingLocalEditSource, serialize, structuredLocalText } from '../document/current-text.ts';
import {
  losslessActiveNormalized,
  losslessNormalized,
  losslessSyncActiveText,
} from '../document/lossless-bridge.ts';
import { acHide, acOnInput } from './autocomplete.ts';
import { clearStaleMathEdit } from './edit-session.ts';
import { markUndoPlace, pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { hideImgBar } from './image-toolbar.ts';
import {
  structuredGraphemeBoundary,
  structuredSelectionOffsets,
  structuredSetLocalText,
} from './local-text.ts';
import { hideMathPreview, showMathPreview } from './math-preview.ts';
import {
  paragraphBindingCall,
  paragraphBindingMessage,
  paragraphCommitPaperHost,
} from './paragraph-binding.ts';
import {
  blockElOf,
  blockIndexOf,
  paperMappedDomToRaw,
  paperNestedTokenBases,
  paperTextPoint,
  paperVisibleTextNodes,
} from './rendered-mapping.ts';
import { inlineBodyBounds } from '../markdown/format/delimiters.ts';
import { mathRangesOf, styleRangesOf } from '../markdown/math-render.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { persist } from '../storage/workspace.ts';
import { ilArmUndo } from './inline-text-edit.ts';

export function startMathEdit(span, innerOff?, point?, rawCaretOverride?){
  const bound=inlineBoundTokenSource(span);
  if(bound.handled)return openBoundTokenEdit(span,bound,innerOff,point);
  const blockEl = blockElOf(span);
  if (!blockEl) return false;
  const i = blockIndexOf(blockEl);
  if (blockType(blocks[i] ?? '') === 'table') return false;   // 表格另有編輯模式
  const isMath = span.dataset.mi !== undefined;
  const idx = +(isMath ? span.dataset.mi : span.dataset.si);
  const r = (isMath ? mathRangesOf(blocks[i] ?? '') : styleRangesOf(blocks[i] ?? ''))[idx];
  if (!r) return false;
  const raw = blocks[i];
  const explicitOffset=Number.isFinite(rawCaretOverride)?rawCaretOverride-r.start:null;
  const linkOffset=!isMath&&r.linkInfo?(explicitOffset!=null?explicitOffset:inlineLinkEditOffset(span,raw,r,innerOff,point)):null;
  if(!isMath&&r.linkInfo&&linkOffset==null)return false;
  Editing.exitTableEdit();
  Editing.deactivate(true);
  pushUndo();
  setMathEditInfo({ i, mi: idx, attr: isMath ? 'mi' : 'si', isMath, start: r.start, end: r.end, raw, blockEl, ctx:editContextStamp(i) });
  const seg = raw.slice(r.start, r.end);
  const edit = document.createElement('span');
  edit.className = 'math-edit' + (isMath ? '' : ' tok-edit');
  edit.contentEditable = 'true';
  edit.spellcheck = false;
  edit.textContent = seg;
  setSuppressSel(suppressSel + 1);
  span.replaceWith(edit);
  setMathEditEl(edit);
  let at: number;
  if (isMath){
    const closeLen = /\\\)$/.test(seg) ? 2 : /\$\$$/.test(seg) ? 2 : 1;
    at = Math.max(0, seg.length - closeLen);
  } else {
    /* 游標落在點擊的字元上:渲染內文位移 + 開頭定界符長度 */
    const rawOff=explicitOffset!=null?explicitOffset:linkOffset!=null?linkOffset:r.codeInfo?r.codeInfo.toRaw(innerOff??r.codeInfo.text.length)-r.start:(r.open||0)+(innerOff??seg.length);
    at=Math.min(seg.length,Math.max(0,rawOff));
  }
  setCaret(edit, at);
  markUndoPlace({ i, off: r.start + at });
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  if (isMath) showMathPreview(edit, seg);
  return true;
}
export function inlineLinkEditOffset(span,raw,r,innerOff,point){
  const label=r.linkInfo&&r.linkInfo.label;
  if(!label||label.start<r.start||label.end>r.end)return null;
  let p=point;
  if(!p&&typeof getSelection==='function'){
    const s=getSelection();
    if(s&&s.rangeCount){const q=s.getRangeAt(0);if(span.contains(q.startContainer))p={node:q.startContainer,off:q.startOffset};}
  }
  if(!p&&innerOff!=null&&typeof paperTextPoint==='function'&&typeof paperVisibleTextNodes==='function')
    p=paperTextPoint(paperVisibleTextNodes(span),innerOff);
  if(!p)return innerOff==null?label.end-r.start:null;
  if(typeof paperMappedDomToRaw!=='function'||typeof paperNestedTokenBases!=='function')return null;
  const bases=paperNestedTokenBases(raw,label,0,0,Number(span.dataset.si));
  const off=paperMappedDomToRaw(span,raw.slice(label.start,label.end),p.node,p.off,bases.si,bases.mi);
  return off==null?null:label.start+off-r.start;
}
export function inlineBoundTokenSource(element,kind?){
  const bound=typeof paragraphBindingCall==='function'?paragraphBindingCall('tokenAtElement',element):{handled:false};
  if(!bound.handled)return bound;
  if(bound.stale||!bound.token||kind&&bound.token.kind!==kind)return {handled:true,stale:true};
  const source=bound.token.singleSource;
  if(!source)return {handled:true,crossSource:true,token:bound.token};
  const raw=String(blocks[source.i]??'');
  if(!Number.isInteger(source.i)||source.i<0||source.i>=blocks.length||!Number.isInteger(source.start)||!Number.isInteger(source.end)||source.start<0||source.end<source.start||source.end>raw.length)
    return {handled:true,stale:true};
  return {handled:true,source,token:bound.token,element:bound.element};
}
export function openBoundTokenEdit(span,bound,innerOff,point){
  if(typeof composing!=='undefined'&&composing)return false;
  if(bound.stale||bound.crossSource){paragraphBindingMessage(bound.crossSource?'crossSourceToken':'stale');return false;}
  const {i,start,end}=bound.source,raw=String(blocks[i]);
  let caret=end,p=point;
  if(!p&&typeof getSelection==='function'){
    const sel=getSelection();
    if(sel&&sel.rangeCount){const r=sel.getRangeAt(0);if(span.contains(r.startContainer))p={node:r.startContainer,off:r.startOffset};}
  }
  if(p){
    const mapped=paragraphBindingCall('pointToSource',p.node,p.off);
    if(!mapped.handled||mapped.stale||!mapped.point||mapped.point.i!==i){paragraphBindingMessage();return false;}
    caret=Math.max(start,Math.min(end,mapped.point.off));
  }else if(innerOff!=null){paragraphBindingMessage();return false;}
  else if(bound.token.kind==='link'&&bound.token.lexeme&&bound.token.lexeme.label)
    caret=Math.max(start,Math.min(end,start+bound.token.lexeme.label.end-bound.token.lexeme.start));
  if(typeof inPaperMode==='function'&&inPaperMode()&&!settings.srcmode){
    if(typeof Editing.openPaperEdit==='function'){Editing.openPaperEdit(i,caret);return true;}
    return false;
  }
  const suspended=paragraphBindingCall('suspend',i);
  if(!suspended.handled||suspended.stale||!suspended.element||suspended.element!==editor.children[i]||String(blocks[i])!==raw){paragraphBindingMessage();return false;}
  const ranges=styleRangesOf(raw),idx=ranges.findIndex(r=>r.start===start&&r.end===end);
  const fresh=idx>=0?suspended.element.querySelector('[data-si="'+idx+'"]'):null;
  if(!fresh){Editing.activate(i,caret);return true;}
  const ok=startMathEdit(fresh,null,null,caret);
  if(ok&&typeof undoStack!=='undefined'&&undoStack.length)
    undoStack[undoStack.length-1].blockSelection={i,start:caret,end:caret,backward:false,rendered:true};
  return ok;
}
export function applyBoundImageEdit(img,transform){
  const bound=inlineBoundTokenSource(img,'image');
  if(!bound.handled)return bound;
  if(bound.stale||bound.crossSource){paragraphBindingMessage(bound.crossSource?'crossSourceToken':'stale');return {...bound,changed:false};}
  const {i,start,end}=bound.source,raw=String(blocks[i]);
  if(!paragraphCommitPaperHost(i,raw)){paragraphBindingMessage();return {handled:true,changed:false,stale:true};}
  const out=transform(raw.slice(start,end));
  if(out&&out.err)return {handled:true,changed:false,err:out.err};
  const seg=typeof out==='string'?out:out&&out.seg;
  if(typeof seg!=='string'||seg===raw.slice(start,end))return {handled:true,changed:false};
  pushUndo();blocks[i]=raw.slice(0,start)+seg+raw.slice(end);
  Editing.onEdited();paragraphBindingCall('refresh',i);hideImgBar();
  return {handled:true,changed:true,segment:seg};
}
export function structuredDeleteLocal(e, info){
  if (!mathEditEl || !info || !info.structType || (e.key !== 'Backspace' && e.key !== 'Delete')) return false;
  const sr = structuredSelectionOffsets(mathEditEl, info);
  if (!sr || (sr.collapsed && (e.metaKey || e.altKey || e.ctrlKey))) return false;   // ⌘⌫、⌥⌫ 刪到行首、刪一個詞：範圍由瀏覽器算，見 deleteAroundBox()
  const text = structuredLocalText(mathEditEl, info);
  let a = sr.start, b = sr.end;
  if (a === b){
    if (e.key === 'Backspace'){
      if (a <= 0) return false;                         // 交給下方「取消 marker」邏輯
      a = structuredGraphemeBoundary(text, a, -1);
    } else {
      if (b >= text.length) return false;               // 交給既有跨宿主邊界守衛
      b = structuredGraphemeBoundary(text, b, 1);
    }
  }
  e.preventDefault();
  const next = text.slice(0,a) + text.slice(b);
  ilArmUndo();
  structuredSetLocalText(mathEditEl, info, next, a);
  Editing.onEdited();                                   // 自己改了文字，瀏覽器不會送 input 事件，要自己說有改動
  if (typeof acOnInput === 'function') acOnInput();
  return true;
}
export function normalizeStructuredSentinel(){
  if (!mathEditEl || !mathEditInfo || !mathEditInfo.structType) return;
  const t = mathEditEl.textContent || '';
  if (t.charCodeAt(0) !== 0x200B || t.length <= 1) return;
  const off = caretOffsetIn(mathEditEl);
  mathEditEl.textContent = t.slice(1);
  setCaret(mathEditEl, Math.max(0, off - 1));
}
/* Esc can revert an input that was already saved through a read-only
   pending snapshot. Reconcile only that real difference; untouched sessions
   must not create writes or dirty state. */
export function syncCancelledLocalInput(info){
  if(!info||!editContextValid(info,info.i))return false;
  const file=activeFile();if(!file)return false;
  const current=serialize(),normalize=typeof losslessNormalized==='function'?losslessNormalized:value=>String(value==null?'':value).replace(/\r\n?/g,'\n');
  const text=normalize(current),saved=typeof losslessActiveNormalized==='function'?losslessActiveNormalized():null;
  if(normalize(file.content)===text&&(saved==null||normalize(saved)===text))return false;
  losslessSyncActiveText(current,'cancel-local-input');
  Editing.onEdited();
  persist();
  return true;
}
export function commitMathEditBase(cancel){
  if (typeof acHide === 'function') acHide();        // CP53:提交行內編輯即收補全面板
  if (!mathEditEl) return;
  const info=mathEditInfo;
  if(!info||!editContextValid(info,info.i)||!info.blockEl||!info.blockEl.isConnected||editor.children[info.i]!==info.blockEl){clearStaleMathEdit();return;}
  const { i, raw, start, end, blockEl } = info;
  if(String(blocks[i]??'')!==String(raw??'')){
    if(!cancel){
      const pending=typeof pendingLocalEditSource==='function'?pendingLocalEditSource():null;
      if(!pending||pending.text!==String(blocks[i]??'')){
        toast(TT('這段原稿已更新，請先複製目前輸入，再按 Esc 重新開啟。','This source changed. Copy your current input, then press Esc and reopen it.'));
        return false;
      }
    }else{
      /* A valid epoch does not imply that the source is still our base.
         Cancellation must retain newer canonical edits rather than replay raw. */
      setMathEditEl(null);setMathEditInfo(null);hideMathPreview();
      if(activeIndex===i)setActiveIndex(-1);
      setSuppressSel(suppressSel + 1);blockEl.className='block';blockEl.innerHTML=renderBlockHTML(blocks[i]??'');
      requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));
      syncCancelledLocalInput(info);
      return;
    }
  }
  if (mathEditInfo.isIl){                            /* T8 v1.1(CP102):il 就地編輯提交 */
    const ilEl = mathEditEl;
    setMathEditEl(null); setMathEditInfo(null);
    const orig = raw.slice(start, end);
    const cur = (ilEl && ilEl.isConnected) ? ilEl.textContent : orig;
    if (cancel){
      if (cur !== orig){                             // Esc 放棄:還原視圖(blocks 未動)
        setSuppressSel(suppressSel + 1);
        blockEl.innerHTML = renderBlockHTML(blocks[i]);
        requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
      }
    } else if (cur !== orig){
      blocks[i] = raw.slice(0, start) + cur + raw.slice(end);
      setSuppressSel(suppressSel + 1);
      blockEl.innerHTML = renderBlockHTML(blocks[i]);
      requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
      Editing.onEdited();
    }                                                // 未變更 → 零重排零副作用(高頻瀏覽路徑)
    hideMathPreview();
    if(cancel)syncCancelledLocalInput(info);
    return;
  }
  const txt = cancel ? raw.slice(start, end) : structuredLocalText(mathEditEl, info);
  /* CP174.5: every structured/plain host must preserve the canonical
     block prefix.  A rendered caret can be reported at offset 0 for `>`,
     heading, list, or no-indent markers; never commit that projection as if
     it were the source text. */
  let commitStart = start;
  if (info.isPlain && typeof inlineBodyBounds === 'function'){
    const body = inlineBodyBounds(raw);
    if (body && Number.isFinite(body.s)) commitStart = Math.max(commitStart, body.s);
  }
  blocks[i] = raw.slice(0, commitStart) + txt + raw.slice(end);
  setSuppressSel(suppressSel + 1);
  blockEl.innerHTML = renderBlockHTML(blocks[i]);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
  setMathEditEl(null); setMathEditInfo(null);
  hideMathPreview();
  if(cancel)syncCancelledLocalInput(info);
  else Editing.onEdited();
}
export function caretAfterMath(blockEl, mi, attr){
  const sp = blockEl.querySelector(`[data-${attr || 'mi'}="${mi}"]`);
  if (!sp) return;
  /* T8 v1.1(CP102):flag on 時 token 外包 [data-il] 殼(含定界),游標應落於整個 il 之後;
     flag off 時 DOM 無 data-il → closest 回 null,行為不變。 */
  const ilw = sp.closest ? sp.closest('[data-il]') : null;
  const tgt = (ilw && blockEl.contains(ilw)) ? ilw : sp;
  setSuppressSel(suppressSel + 1);
  const r = document.createRange();
  r.setStartAfter(tgt); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel - 1)));
}
