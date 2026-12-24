import { setCaretRange } from '../core/caret.ts';
import {
  editContextValid,
  mathEditEl,
  mathEditInfo,
  setMathEditEl,
  setMathEditInfo,
} from '../core/edit-state.ts';
import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { rawIntegrityStats } from '../document/raw-integrity.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { ilArmUndo } from '../editor/inline-text-edit.ts';
import { hideMathPreview, showMathPreview } from '../editor/math-preview.ts';
import {
  blockElOf,
  offsetInEditBox,
  paperMathInnerBounds,
  paperPointToRaw,
  paperRawToDomPoint,
  paperTextPoint,
  paperVisibleTextNodes,
} from '../editor/rendered-mapping.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { splitToBlocks } from '../markdown/block-split.ts';
import { inlineBodyBounds } from '../markdown/format/delimiters.ts';
import {
  clamp,
  expandSelectionToRanges,
  inlineFormatRanges,
  wordRangeAt,
} from '../markdown/format/ranges.ts';
import { mathRangesOf } from '../markdown/math-render.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';

/* CP136:結構感知的行內格式命令層。
   純函式核心先辨識既有 Markdown/HTML 行內標記，再以同一組 transform
   服務渲染頁、原始碼、Paper 浮動框、逐格表格與局部 token 編輯宿主。
   工具列 mousedown 保留 Selection；命令完成後把 Selection 投影回修改後內容。 */
export function inlineDiffWindow(before, after){
  before = String(before == null ? '' : before);
  after = String(after == null ? '' : after);
  let a = 0, z0 = before.length, z1 = after.length;
  while (a < z0 && a < z1 && before[a] === after[a]) a++;
  while (z0 > a && z1 > a && before[z0 - 1] === after[z1 - 1]){ z0--; z1--; }
  return { start:a, end:z0, text:after.slice(a,z1) };
}
export function inlineForbiddenTagCount(raw){
  return (String(raw==null?'':raw).match(/<\/?(?:strong|b|em|i|del|s|mark|code)>/gi)||[]).length;
}
export function inlinePunctuationEntityCount(raw){
  return rawIntegrityStats(String(raw==null?'':raw)).entities;
}
export function inlineTransactionEnvelope(raw,s,e,options,result){
  raw=String(raw==null?'':raw);s=clamp(s,0,raw.length);e=clamp(e,s,raw.length);options=options||{};
  if(options.kind==='clear'&&s===e){const b=inlineBodyBounds(raw);s=b.s;e=b.e;}
  else if(s===e){const w=wordRangeAt(raw,s);if(w){s=w.s;e=w.e;}}
  const parsed=inlineFormatRanges(raw),ex=expandSelectionToRanges(raw,s,e,parsed.ranges,r=>r.clearable&&!r.protected);
  s=ex.s;e=ex.e;
  if(result&&Number.isFinite(result.scopeStart)&&Number.isFinite(result.scopeEnd)){
    s=Math.min(s,result.scopeStart);e=Math.max(e,result.scopeEnd);
  }
  return {s,e};
}
export function inlineTransactionAudit(raw,result,s,e,options){
  if(!result)return {ok:false,reason:'empty'};
  if(result.unsafe)return {ok:false,reason:'unsafe'};
  if(!result.changed)return {ok:true,reason:'noop'};
  const after=String(result.text==null?'':result.text),before=String(raw==null?'':raw),d=inlineDiffWindow(before,after),env=inlineTransactionEnvelope(before,s,e,options,result);
  if(d.start<env.s||d.end>env.e)return {ok:false,reason:'scope',diff:d,env};
  if(inlinePunctuationEntityCount(after)>inlinePunctuationEntityCount(before))return {ok:false,reason:'entity'};
  if(inlineForbiddenTagCount(after)>inlineForbiddenTagCount(before))return {ok:false,reason:'html'};
  return {ok:true,reason:'ok',diff:d,env};
}
export function inlineUnsafeMessage(reason){
  toast(TT(reason==='scope'
    ? '為避免改動選取範圍以外的原始碼，這次格式操作已取消。'
    : '這個重疊格式無法安全地寫成 Markdown；原文保持不變。',
    reason==='scope'
      ? 'The format command was cancelled because it would change source outside the selection.'
      : 'This overlap cannot be represented safely as Markdown; the source was left unchanged.'));
}
export function inlineAcceptTransaction(raw,result,s,e,options){
  const q=inlineTransactionAudit(raw,result,s,e,options);
  if(!q.ok)inlineUnsafeMessage(q.reason);
  return q.ok;
}
export function inlineProtectedRaw(raw){
  const t = blockType(String(raw == null ? '' : raw));
  return t === 'code' || t === 'math' || t === 'table';
}
export function inlineProtectedMessage(){
  toast(TT('這是程式碼區塊、區塊公式或表格結構；行內格式不會修改它。','This is a code block, display-math block, or table structure; inline formatting will not modify it.'));
}
export function inlineSourceBlockContext(value, s, e){
  value = String(value == null ? '' : value);
  s = clamp(s,0,value.length); e = clamp(e,s,value.length);
  const arr = splitToBlocks(value);
  let base = 0;
  for (let i=0;i<arr.length;i++){
    const raw = arr[i], end = base + raw.length;
    if (s >= base && s <= end && e >= base && e <= end)
      return { i, raw, base, s:s-base, e:e-base };
    base = end + 1;
  }
  return null;
}
export function inlineWholeTokenSelection(el, raw, s, e){
  /* KaTeX 的 raw→DOM 投影回傳幾何 caret（沒有 node），但完整行內公式仍可
     直接選取其渲染 token。這讓「套用行內公式」後仍保留可見選取，也能接續
     其他命令；圖片沒有文字內容，不宣稱能形成文字 selection。 */
  const math = mathRangesOf(raw);
  for (let i=0;i<math.length;i++){
    const b = paperMathInnerBounds(raw, math[i]);
    if (b && s === b.start && e === b.end){
      const tok = el.querySelector('[data-mi="' + i + '"]');
      if (tok) return tok;
    }
  }
  return null;
}
export function inlineRestoreRenderedSelection(el, raw, s, e){
  if (!el || !el.isConnected) return false;
  /* CP137：格式快捷鍵可能在同一個 animation frame 內連續觸發。舊版把
     selection 投影延後到 rAF，下一個 ⌘B／⌘I 會讀到空 selection，於是
     同一組操作依速度不同而落到不同 raw 範圍。DOM 的 innerHTML 寫入是同步的，
     因此在命令返回前立刻恢復 Range；rAF 只負責解除 selectionchange 抑制。 */
  setSuppressSel(suppressSel + 1);
  let ok = false;
  try {
    const a = paperRawToDomPoint(el, raw, s), b = paperRawToDomPoint(el, raw, e);
    const rg = document.createRange();
    if (a && a.node && b && b.node){
      rg.setStart(a.node, a.off); rg.setEnd(b.node, b.off);
    } else {
      const tok = inlineWholeTokenSelection(el, raw, s, e);
      if (!tok) throw new Error('selection projection unavailable');
      rg.selectNodeContents(tok);
    }
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg);
    ok = true;
  } catch(_){ /* 無法投影時保持渲染內容，不退回 raw 顯示 */ }
  requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
  return ok;
}
/* CP138 — 局部編輯宿主不得成為第二份真相。
   CP137 以前，token/plain-edit 宿主的格式命令只改 host.textContent；blocks 仍是舊值。
   使用者離開宿主時 commitMathEdit() 再用開框時的快照回寫，便會讓剛才看見的粗體
   突然消失。更糟的是，拖曳選取若一端在宿主內、另一端在宿主外，舊分流只看
   anchorNode，會把整個跨區選取誤當成宿主內選取。

   新流程先把「混合 DOM（宿主顯示 raw、其餘顯示 renderer）」的兩個端點投影回
   同一份 currentRaw，格式核心只運算一次，通過 audit 後先提交 blocks，再重渲染與
   恢復 selection。視圖從此不會先於模型，也沒有 blur 時可覆寫的新舊兩份內容。 */
export function inlineVisibleDomOffset(root,node,off){
  if(!root||!node||!(root===node||root.contains(node)))return null;
  const nodes=paperVisibleTextNodes(root);let total=0;
  for(const n of nodes){
    if(n===node)return total+clamp(off,0,n.data.length);
    const rel=n.compareDocumentPosition(node);
    if(rel&Node.DOCUMENT_POSITION_FOLLOWING){total+=n.data.length;continue;} // n 在端點之前
    if(node.nodeType===Node.ELEMENT_NODE&&node.contains(n)){
      let c=n;while(c.parentNode&&c.parentNode!==node)c=c.parentNode;
      const ix=Array.prototype.indexOf.call(node.childNodes,c);
      if(ix>=0&&ix<off){total+=n.data.length;continue;}
    }
    break;
  }
  return total;
}
export function inlinePointAfterNode(ref,node,off){
  try{
    const rr=document.createRange(),pr=document.createRange();
    rr.selectNode(ref);pr.setStart(node,off);pr.collapse(true);
    return rr.compareBoundaryPoints(Range.END_TO_START,pr)<=0;
  }catch(_){return !!(ref.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING);}
}
export function inlineLocalRenderProbe(raw,blockEl){
  const probe=document.createElement('div');
  probe.className='block cp138-inline-probe';
  probe.setAttribute('aria-hidden','true');
  probe.style.cssText='position:fixed!important;left:-100000px!important;top:0!important;opacity:0!important;pointer-events:none!important;contain:layout style!important;';
  const w=blockEl&&blockEl.getBoundingClientRect?blockEl.getBoundingClientRect().width:0;
  if(w>0)probe.style.width=w+'px';
  probe.innerHTML=renderBlockHTML(raw);
  document.body.appendChild(probe);
  return probe;
}
export function inlineLocalSessionContext(sel){
  const host=mathEditEl,info=mathEditInfo;
  if(!host||!host.isConnected||!info||!editContextValid(info,info.i))return null;
  const blockEl=info.blockEl;
  if(!blockEl||!blockEl.isConnected||editor.children[info.i]!==blockEl)return null;
  /* 局部宿主開啟後，blocks 必須仍等於開框快照。若其他流程已先改動該區塊，
     寧可 fail closed，也不能拿舊快照覆蓋較新的 canonical model。 */
  const base=String(info.raw==null?'':info.raw);
  if(String(blocks[info.i]==null?'':blocks[info.i])!==base)return {stale:true,info,host,blockEl};
  if(!sel||!sel.rangeCount)return null;
  const aNode=sel.anchorNode,fNode=sel.isCollapsed?sel.anchorNode:sel.focusNode;
  if(!aNode||!fNode)return null;
  const aBlock=blockElOf(aNode),fBlock=blockElOf(fNode);
  if(aBlock!==blockEl||fBlock!==blockEl)return {crossBlock:true,info,host,blockEl};
  const hostRaw=getRawText(host),currentRaw=base.slice(0,info.start)+hostRaw+base.slice(info.end);
  let probe=null;
  try{
    probe=inlineLocalRenderProbe(currentRaw,blockEl);
    const hostA=info.start,hostB=info.start+hostRaw.length;
    const probeA=paperRawToDomPoint(probe,currentRaw,hostA),probeB=paperRawToDomPoint(probe,currentRaw,hostB);
    let renderedHostLen=hostRaw.length;
    if(probeA&&probeB&&probeA.node&&probeB.node){
      const va=inlineVisibleDomOffset(probe,probeA.node,probeA.off),vb=inlineVisibleDomOffset(probe,probeB.node,probeB.off);
      if(va!=null&&vb!=null)renderedHostLen=Math.max(0,vb-va);
    }
    const mapPoint=(node,off)=>{
      if(host===node||host.contains(node)){
        try{return clamp(info.start+offsetInEditBox(host,node,off),0,currentRaw.length);}catch(_){return null;}
      }
      const live=inlineVisibleDomOffset(blockEl,node,off);
      if(live==null)return null;
      const vis=inlinePointAfterNode(host,node,off)?live-host.textContent.length+renderedHostLen:live;
      const q=paperTextPoint(paperVisibleTextNodes(probe),Math.max(0,vis));
      if(!q)return vis<=0?0:currentRaw.length;
      const rawOff=paperPointToRaw(probe,currentRaw,q.node,q.off);
      return rawOff==null?null:clamp(rawOff,0,currentRaw.length);
    };
    const a=mapPoint(sel.anchorNode,sel.anchorOffset),f=sel.isCollapsed?a:mapPoint(sel.focusNode,sel.focusOffset);
    if(a==null||f==null)return null;
    return {info,host,blockEl,currentRaw,a,f,s:Math.min(a,f),e:Math.max(a,f),backward:a>f};
  }finally{if(probe)probe.remove();}
}
export function inlineCommitLocalSession(ctx,result){
  if(!ctx||!result||!result.changed)return false;
  const {info,blockEl}=ctx,i=info.i;
  if(info.isIl)ilArmUndo();else pushUndo();
  /* 清掉宿主指標後再替換 DOM，避免 selectionchange／blur 看到已斷線 host 又提交一次。 */
  setMathEditEl(null);setMathEditInfo(null);hideMathPreview();
  blocks[i]=result.text;
  setSuppressSel(suppressSel + 1);
  blockEl.className='block';
  blockEl.innerHTML=renderBlockHTML(result.text);
  requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));
  inlineRestoreRenderedSelection(blockEl,result.text,result.start,result.end);
  onEdited();Workbench.updateBlockInfo();schedulePaginate();
  return true;
}
export function inlineApplyHostResult(host, result, options){
  if (!result || !result.changed) return false;
  options = options || {};
  if (mathEditInfo && mathEditInfo.isIl) ilArmUndo();
  else pushUndo();
  host.textContent = result.text;
  setCaretRange(host, result.start, result.end);
  if (options.previewMath && mathEditInfo && mathEditInfo.isMath)
    showMathPreview(host, host.textContent);
  if (options.inputEvent){
    try { host.dispatchEvent(new InputEvent('input', { bubbles:true, inputType:'formatBackColor' })); }
    catch(_){ host.dispatchEvent(new Event('input', { bubbles:true })); }
  }
  return true;
}
