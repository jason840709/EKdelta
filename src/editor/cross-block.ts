import { activeIndex, blocks } from '../core/state.ts';
import { activate, deactivate, onEdited, removeBlockAt, rerender } from './block-lifecycle.ts';
import { blockElOf, blockIndexOf, offsetInBlock, visibleToRaw } from './rendered-mapping.ts';

/* ---------- 跨區塊選取 ---------- */
export function multiBlockSelection(){
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const a = blockElOf(sel.anchorNode), f = blockElOf(sel.focusNode);
  if (!a || !f || a === f) return null;
  let ai = blockIndexOf(a), fi = blockIndexOf(f);
  let aOff = offsetInBlock(a, sel.anchorNode, sel.anchorOffset);
  let fOff = offsetInBlock(f, sel.focusNode, sel.focusOffset);
  if (ai > fi){ [ai, fi] = [fi, ai]; [aOff, fOff] = [fOff, aOff]; }
  return { si: ai, so: aOff, ei: fi, eo: fOff };
}
export function deleteMulti(m){
  deactivate(true);
  const sRaw = m.si === activeIndex ? m.so : visibleToRaw(blocks[m.si], m.so);
  const eRaw = m.ei === activeIndex ? m.eo : visibleToRaw(blocks[m.ei], m.eo);
  blocks[m.si] = blocks[m.si].slice(0, sRaw) + blocks[m.ei].slice(eRaw);
  for (let k = m.ei; k > m.si; k--) removeBlockAt(k);
  rerender(m.si);
  activate(m.si, sRaw);
  onEdited();
}
