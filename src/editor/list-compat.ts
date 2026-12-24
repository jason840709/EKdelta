import { blocks, editor } from '../core/state.ts';
import { listCompatAnalyze, listHeadingParts } from '../markdown/list-structure.ts';
import { content, ignoreHollowing } from './hollow.ts';

export let listCompatHints = [];
export let listCompatFrame = 0;
export function listCompatAnchorElement(index, type){
  const block = editor && editor.children ? editor.children[index] : null;
  if (!block || block.classList.contains('active')) return null;
  content(block);
  if (type === 'task') return block.querySelector('.task-text');
  return block.querySelector('li');
}
export function listCompatClearBlock(block){
  if (!block) return;
  content(block);
  delete block.dataset.mdListContinuation;
  delete block.dataset.mdListContinuationAnchor;
  delete block.dataset.mdListContinuationMode;
  const p = block.firstElementChild;
  if (p && p.classList && p.classList.contains('md-list-continuation')){
    p.classList.remove('md-list-continuation');
    p.style.removeProperty('--md-list-continuation-offset');
  }
}
/* 和 listCompatAnalyze(list) 相同，但只分析清單附近的段落。
   沒有清單就不會有續行；清單後面遇到「多行區塊」或「空白行之後、不縮排的文字」，
   清單一定已經結束，再後面又和前文無關。這兩種只看文字就知道，不受設定影響。 */
export function listCompatAnalyzeNear(list){
  const hints = new Array(list.length).fill(null), text = i => String(list[i] ?? '');
  const maybeList = /^\s*(?:[-*+]|\d)/;
  for (let i=0;i<list.length;i++){
    if (!maybeList.test(text(i))) continue;
    let end = i + 1;
    for (;end<list.length;end++){
      const raw = text(end);
      if (!raw.trim() || maybeList.test(raw)) continue;
      const before = text(end-1);
      if (raw.includes('\n') || (!/^\s/.test(raw) && !before.trim() && !before.includes('\n'))) break;
    }
    listCompatAnalyze(list.slice(i,end)).forEach((hint,k)=>{ if (hint) hints[i+k] = {...hint, anchorIndex:hint.anchorIndex+i}; });
    i = end;
  }
  return hints;
}
/** 目前有續行樣式的段落。其他段落從來沒加過，不必逐段清除。 */
export let listCompatMarked = new Set();
export function listCompatApplyBase(){
  listCompatFrame = 0;
  if (!editor || !editor.children) return;
  listCompatHints = listCompatAnalyzeNear(blocks);
  /* 先全部量好位置再一起改，免得改一段就重新排版一次。 */
  const plan = [];
  for (let i=0;i<listCompatHints.length;i++){
    const hint = listCompatHints[i], block = hint && editor.children[i] as HTMLElement;
    if (block) content(block);
    const p = block && block.firstElementChild as HTMLElement;
    if (!p || !p.matches('p.md-p') || block.classList.contains('active')) continue;
    const anchor = listCompatAnchorElement(hint.anchorIndex, hint.anchorType);
    let offset = '';
    if (anchor){
      const a = anchor.getBoundingClientRect(), b = block.getBoundingClientRect();
      const px = a.left - b.left;
      if (Number.isFinite(px) && px > .25) offset = (Math.round(px*100)/100) + 'px';
    }
    if (!offset) offset = (1.9 + Math.max(0,Number(hint.anchorDepth)||0)*1.5) + 'em';
    plan.push({block, p, hint, offset});
  }
  const marked = new Set(plan.map(x => x.block));
  for (const block of listCompatMarked) if (!marked.has(block)) listCompatClearBlock(block);
  listCompatMarked = marked;
  for (const {block, p, hint, offset} of plan){
    p.classList.add('md-list-continuation');
    block.dataset.mdListContinuation='1';
    block.dataset.mdListContinuationAnchor=String(hint.anchorIndex);
    block.dataset.mdListContinuationMode=hint.mode;
    if (p.style.getPropertyValue('--md-list-continuation-offset') !== offset)
      p.style.setProperty('--md-list-continuation-offset', offset);
  }
}
export function listCompatSchedule(){
  if (listCompatFrame) return;
  listCompatFrame = requestAnimationFrame(listCompatApply);
}
export let listCompatObserver;

/* Preserve CP161 as fallback only; CP162 owns projected containers. */
export function listCompatApply(){if(editor&&editor.dataset.cp162ContainerAst==='1')return;return listCompatApplyBase();}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
listCompatObserver = new MutationObserver(listCompatSchedule);
listCompatObserver.observe(editor,{childList:true,subtree:true});
ignoreHollowing(listCompatObserver,listCompatSchedule);
if (typeof ResizeObserver === 'function') new ResizeObserver(listCompatSchedule).observe(editor);
window.addEventListener('resize',listCompatSchedule,{passive:true});
if (document.fonts && document.fonts.ready) document.fonts.ready.then(listCompatSchedule).catch(()=>{});
window.__CP161_LIST_COMPAT__=Object.freeze({
  checkpoint:'CP161',version:'1.0.2',policy:'renderer-only-lenient-list-container',
  heading:listHeadingParts,analyze:listCompatAnalyze,apply:listCompatApplyBase
});
}
