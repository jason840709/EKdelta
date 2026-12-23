import { TT, toast } from '../core/i18n.ts';
import { blocks, editor, setSuppressSel, suppressSel } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { activate, deactivate, onEdited, rerender } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
import { gfmSlug, olFindHead, olScanHeads } from '../markdown/headings.ts';
import { reveal } from '../editor/offscreen.ts';

export function anchorFind(heads, slug){
  if (!Array.isArray(heads) || !slug) return -1;
  const seen = {};
  for (let i = 0; i < heads.length; i++){
    const base = gfmSlug(heads[i].t);
    const n = seen[base] || 0;
    seen[base] = n + 1;
    if ((n ? base + '-' + n : base) === slug) return i;
  }
  return -1;
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

/* ---------- 點擊:連結 / 核取方塊 ---------- */
editor.addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest('a.md-a');
  if (a && !a.isConnected) return;            // 已進入原始碼編輯(節點被替換)→ 不開啟
  if (a){
    const rawHref = a.getAttribute('href') || '';   /* CP75:a.href 是絕對化網址,錨點須取原始屬性 */
    if (rawHref.charAt(0) === '#'){
      e.preventDefault();
      let slug = rawHref.slice(1);
      if (!slug) return;                            /* href="#" 佔位連結:靜默吞掉 */
      try { slug = decodeURIComponent(slug); } catch(_){}
      const heads = olScanHeads(serialize());
      const k = anchorFind(heads, slug);
      if (k >= 0){
        const i = olFindHead(blocks, heads[k].t, heads[k].ord);   /* CP66 同機制:第 ord 個同名標題精準對位 */
        if (i >= 0){ deactivate(true); reveal(editor.children[i], { block:'center', behavior:'smooth' }); activate(i, 0); }
      } else toast(TT('找不到目標標題','Heading not found'));
      return;
    }
    if (e.metaKey || e.ctrlKey){ window.open(((a as HTMLElement) as any).href, '_blank'); }
    e.preventDefault(); return;
  }
  if ((e.target as HTMLElement).classList.contains('task-check')){
    e.preventDefault();
    const el = blockElOf(e.target); if (!el) return;
    const i = blockIndexOf(el);
    pushUndo();
    blocks[i] = /\[[xX]\]/.test(blocks[i])
      ? blocks[i].replace(/\[[xX]\]/, '[ ]')
      : blocks[i].replace(/\[ \]/, '[x]');
    setSuppressSel(suppressSel + 1);
    rerender(i);
    requestAnimationFrame(()=> setSuppressSel(Math.max(0, suppressSel-1)));
    onEdited();
  }
});
}
