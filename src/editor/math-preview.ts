/* 輸入公式時的即時預覽。 */
import { mathEditEl } from '../core/edit-state.ts';
import { $, activeIndex, blocks, editor, scroller } from '../core/state.ts';
import { mathHTML, mathSourceParts } from '../markdown/math-render.ts';
import { blockType } from '../markdown/smart-typography.ts';

/* 啟用中的「數學區塊」也顯示浮動預覽(所見即所得地改原始碼) */
export function refreshBlockMathPreview(){
  if (mathEditEl) return;
  if (activeIndex < 0){ hideMathPreview(); return; }
  const src = blocks[activeIndex] ?? '';
  const first = src.split('\n')[0];
  let math = null;
  if (blockType(src) === 'math'){
    math = mathSourceParts(src, 'block');
  } else if (/^(```|~~~)\s*math\s*$/i.test(first) && src.includes('\n')){
    const lines = src.split('\n');
    const tex = lines.slice(1, /^(```|~~~)/.test(lines[lines.length - 1]) ? -1 : undefined).join('\n');
    math = mathSourceParts(tex, 'display');
  }
  if (math === null){ hideMathPreview(); return; }
  showMathPreviewTex(editor.children[activeIndex], math.tex, true, src);
}
export let mpAnchor = null, mpText = '', mpTex = '', mpDisplay = false;
export let mathPreview;

export function showMathPreviewTex(anchorEl, tex, display, sourceText){
  mpAnchor = anchorEl;
  mpText = sourceText == null ? String(tex == null ? '' : tex) : String(sourceText);
  mpTex = String(tex == null ? '' : tex);
  mpDisplay = !!display;
  mathPreview.firstElementChild.innerHTML =
    mpTex.trim() ? mathHTML(mpTex, mpDisplay) : '<span class="mp-empty">(空白公式 — 開始輸入即預覽)</span>';
  mathPreview.classList.remove('mp-hidden');
  const r = anchorEl.getBoundingClientRect();
  const w = mathPreview.offsetWidth, h = mathPreview.offsetHeight;
  let left = Math.max(8, Math.min(r.left, innerWidth - w - 12));
  let top = r.bottom + 8;
  if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 8);
  mathPreview.style.left = left + 'px';
  mathPreview.style.top = top + 'px';
}
export function showMathPreview(anchorEl, text){
  const math = mathSourceParts(text, 'auto');
  showMathPreviewTex(anchorEl, math.tex, math.display, text);
}
export function hideMathPreview(){ mathPreview.classList.add('mp-hidden'); mpAnchor = null; }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
mathPreview = $('#math-preview');
scroller.addEventListener('scroll', () => {
  if (!mathPreview.classList.contains('mp-hidden') && mpAnchor && mpAnchor.isConnected)
    showMathPreviewTex(mpAnchor, mpTex, mpDisplay, mpText);
}, { passive: true });
}
