import { mathEditEl } from '../core/edit-state.ts';
import { editor, inPaperMode, settings } from '../core/state.ts';
import { commitMathEdit } from './block-lifecycle.ts';
import { showImgBar } from './image-toolbar.ts';
import { startMathEdit } from './inline-math-edit.ts';
import { blockElOf, blockIndexOf } from './rendered-mapping.ts';
import { mdMetaEnabledHere } from '../markdown/inline-syntax.ts';
import { reveal } from './offscreen.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

/* CP48(T11):註腳跳轉 — mousedown capture 先於論文點擊路由與 selectionchange,
   preventDefault 避免奪取游標;引用 ⇄ 定義互跳(anchor id 對)。 */
editor.addEventListener('mousedown', e => {
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a.fn-a, a.fn-tag');
  if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const id = (a.getAttribute('href') || '').slice(1);
  const t = id && document.getElementById(id);
  if (t) reveal(t, { block: 'center', behavior: 'smooth' });
}, true);
/* 點擊公式 → 進入該公式的原始碼編輯(capture:先於區塊啟用) */
editor.addEventListener('mousedown', e => {
  if ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('.tbl-bar')){ e.preventDefault(); return; }
  /* 圖片:點擊 → 浮動工具列(縮放 / 原始碼),沿用一般編輯器操作(CP8) */
  const im = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('img[data-si]');
  if (im && !(mathEditEl && mathEditEl.contains(e.target))){
    e.preventDefault();
    if (mathEditEl) commitMathEdit();
    showImgBar(im);
    return;
  }
  /* 連結:一般點擊 → 編輯原始碼;⌘/Ctrl+點擊 → 交給 click 開啟網址。
     CP114(0.9.103.1 整合,取 GPT5.6 線):md-meta v2 啟用且連結已有 [data-il] 外殼時,不在 mousedown
     換入舊 tok-edit 宿主;保留瀏覽器 caret 落點,交由 selectionchange→startIlEdit 以整個連結 token
     就地編輯(展開後可直接改 .md-content 網址段)。flag off/論文模式仍完全走舊路。 */
  const lk = !(inPaperMode() && !settings.srcmode) &&
             (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[data-si]');
  const ilLink = lk && mdMetaEnabledHere() && lk.closest && lk.closest('[data-il]');
  if (lk && !ilLink && !e.metaKey && !e.ctrlKey && !(mathEditEl && mathEditEl.contains(e.target))){
    e.preventDefault();
    let innerOff = null,point=null;
    const cr = document.caretRangeFromPoint && document.caretRangeFromPoint(e.clientX, e.clientY);
    if (cr && lk.contains(cr.startContainer)){
      point={node:cr.startContainer,off:cr.startOffset};
      const rr = document.createRange();
      rr.selectNodeContents(lk); rr.setEnd(cr.startContainer, cr.startOffset);
      innerOff = rr.toString().length;
    }
    if (mathEditEl){                                  // 正在編輯同一段的別處：寫回時整段重畫，要改找新畫面上的同一個連結
      const host = blockElOf(lk), i = host ? blockIndexOf(host) : -1, nth = host ? [...host.querySelectorAll('a[data-si]')].indexOf(lk) : -1;
      commitMathEdit();
      const fresh = lk.isConnected ? lk : editor.children[i]?.querySelectorAll('a[data-si]')[nth];
      if (!fresh) return;
      startMathEdit(fresh, innerOff, fresh === lk ? point : null);
      return;
    }
    startMathEdit(lk, innerOff, point);
    return;
  }
  if (inPaperMode() && !settings.srcmode) return;   // 論文模式:公式/連結一律走浮動編輯框(CP10)
  const sp = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('[data-mi]');
  if (!sp) return;
  if (mathEditEl && mathEditEl.contains(e.target)) return;    // 點在編輯框內
  const blockEl = blockElOf(sp);
  if (!blockEl) return;
  const i = blockIndexOf(blockEl), mi = +(sp as HTMLElement).dataset.mi;
  e.preventDefault();
  if (mathEditEl){
    commitMathEdit();
    const fresh = editor.children[i]?.querySelector(`[data-mi="${mi}"]`);
    if (fresh) startMathEdit(fresh);
    return;
  }
  startMathEdit(sp);
}, true);
}
