import { T, toast } from '../core/i18n.ts';
import { $, blocks, scroller, setSuppressSel, suppressSel } from '../core/state.ts';
import { pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { blockElOf, blockIndexOf } from './rendered-mapping.ts';
import { toggleImgSyntax, upsertImgZoom } from '../markdown/inline-render.ts';
import { styleRangesOf } from '../markdown/math-render.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';

/* ---------- §5c 圖片工具列:點圖縮放 / 編輯原始碼(CP8,沿用一般編輯器操作) ---------- */
export let imgBar;
export let imgBarTarget = null;
export let ibZoomApplied = null;   // CP33:目前圖片已套用的縮放值(防 blur 後 change 重打同值)

export function showImgBar(img){
  imgBarTarget = img;
  imgBar.classList.remove('ib-hidden');
  /* 表格區塊內只提供縮放(原始碼走表格編輯) */
  $('#ib-src').style.display =
    blockType(blocks[blockIndexOf(blockElOf(img))] ?? '') === 'table' ? 'none' : '';
  const cur = (img.style.zoom || (img.getAttribute('style') || '').match(/zoom\s*:\s*(\d+)/i)?.[1] || '');
  $('#ib-custom').value = parseInt(cur) || 100;   // CP33:未設定=100,不再顯示空白
  ibZoomApplied = parseInt(cur) || 100;
  positionImgBar();
}
export function positionImgBar(){
  if (!imgBarTarget || !imgBarTarget.isConnected) return hideImgBar();
  const r = imgBarTarget.getBoundingClientRect();
  const w = imgBar.offsetWidth, h = imgBar.offsetHeight;
  let left = Math.max(8, Math.min(r.left + (r.width - w) / 2, innerWidth - w - 8));
  let top = r.top - h - 8;
  if (top < 8) top = Math.min(innerHeight - h - 8, r.bottom + 8);
  imgBar.style.left = left + 'px';
  imgBar.style.top = top + 'px';
}
export function hideImgBar(){ imgBar.classList.add('ib-hidden'); imgBarTarget = null; }

export function applyImgZoom(pct){
  const img = imgBarTarget;
  if (!img || !img.isConnected) return hideImgBar();
  const bound: any=Editing.applyBoundImageEdit(img,seg=>upsertImgZoom(seg,pct));
  if(bound.handled){
    if(bound.changed){$('#ib-custom').value=pct;ibZoomApplied=pct;toast('縮放:'+pct+'%');}
    return;
  }
  const blockEl = blockElOf(img);
  const i = blockIndexOf(blockEl);
  const r = styleRangesOf(blocks[i] ?? '')[+img.dataset.si];
  if (!r){ toast('找不到這張圖片的原始碼'); return hideImgBar(); }
  pushUndo();
  const raw = blocks[i];
  blocks[i] = raw.slice(0, r.start) + upsertImgZoom(raw.slice(r.start, r.end), pct) + raw.slice(r.end);
  setSuppressSel(suppressSel + 1);
  blockEl.innerHTML = renderBlockHTML(blocks[i]);
  requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
  Editing.onEdited();
  /* 重新鎖定同一張圖(token 起點不變,但 Markdown→HTML 轉換後序號可能重排) */
  const idx2 = styleRangesOf(blocks[i]).findIndex(x => x.start === r.start);
  const fresh = idx2 >= 0 ? blockEl.querySelector(`img[data-si="${idx2}"]`) : null;
  if (fresh){ imgBarTarget = fresh; requestAnimationFrame(positionImgBar); }
  else hideImgBar();
  $('#ib-custom').value = pct;   // CP33:預設鈕/自訂值皆同步顯示
  ibZoomApplied = pct;
  toast('縮放:' + pct + '%');
}
export function applyCustomZoom(){
  const v = Math.max(5, Math.min(400, parseInt($('#ib-custom').value) || 100));
  if (v === ibZoomApplied) return;              // CP33:同值不重複套用(免多餘 undo/提示)
  applyImgZoom(v);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
imgBar = $('#img-bar');
scroller.addEventListener('scroll', () => {
  if (!imgBar.classList.contains('ib-hidden')) positionImgBar();
}, { passive: true });
imgBar.addEventListener('mousedown', e => {
  /* CP33:自訂縮放輸入框需要「取得焦點」與「原生上下步進」— 兩者皆是 mousedown 的
     預設行為,一律 preventDefault 會把輸入框整個擋死(點不進、箭頭無反應)。
     故僅輸入框放行;其餘按鈕維持攔截,點工具列不奪走編輯區的選取。 */
  if (e.target.id !== 'ib-custom') e.preventDefault();
});
imgBar.addEventListener('click', e => {
  const z = e.target.closest && e.target.closest('[data-z]');
  if (z){ applyImgZoom(+z.dataset.z); return; }
  if (e.target.id === 'ib-src'){
    const img = imgBarTarget;
    hideImgBar();
    if (img && img.isConnected) Editing.startMathEdit(img, null);
    return;
  }
  if (e.target.id === 'ib-swap'){                            // CP45:圖片語法切換
    const img = imgBarTarget;
    if (!img || !img.isConnected) return hideImgBar();
    const bound: any=Editing.applyBoundImageEdit(img,(toggleImgSyntax as any));
    if(bound.handled){
      if(bound.err==='zoom')toast(T('此圖帶縮放,Markdown 語法無法保留 — 先還原 100% 再切換'));
      else if(bound.err)toast(T('無法辨識這張圖片的語法'));
      else if(bound.changed)toast(T(bound.segment[0]==='<'?'已切換為 HTML 圖片語法':'已切換為 Markdown 圖片語法'));
      return;
    }
    const blockEl = blockElOf(img);
    const i = blockIndexOf(blockEl);
    const r = styleRangesOf(blocks[i] ?? '')[+img.dataset.si];
    if (!r){ toast('找不到這張圖片的原始碼'); return hideImgBar(); }
    const raw = blocks[i];
    const out = toggleImgSyntax(raw.slice(r.start, r.end));
    if (out.err === 'zoom'){ toast(T('此圖帶縮放,Markdown 語法無法保留 — 先還原 100% 再切換')); return; }
    if (out.err){ toast(T('無法辨識這張圖片的語法')); return; }
    pushUndo();
    blocks[i] = raw.slice(0, r.start) + out.seg + raw.slice(r.end);
    setSuppressSel(suppressSel + 1);
    blockEl.innerHTML = renderBlockHTML(blocks[i]);
    requestAnimationFrame(() => setSuppressSel(Math.max(0, suppressSel - 1)));
    Editing.onEdited();
    const idx2 = styleRangesOf(blocks[i]).findIndex(x => x.start === r.start);
    const fresh = idx2 >= 0 ? blockEl.querySelector(`img[data-si="${idx2}"]`) : null;
    if (fresh){ imgBarTarget = fresh; requestAnimationFrame(positionImgBar); showImgBar(fresh); }
    else hideImgBar();
    toast(T(out.seg[0] === '<' ? '已切換為 HTML 圖片語法' : '已切換為 Markdown 圖片語法'));
  }
});
$('#ib-custom').addEventListener('change', applyCustomZoom);
$('#ib-custom').addEventListener('keydown', e => {
  if (e.key === 'Enter'){ e.preventDefault(); $('#ib-custom').blur(); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
    setTimeout(applyCustomZoom, 0);             // CP33:鍵盤步進後即時套用(原生先改值)
  e.stopPropagation();
});
document.addEventListener('mousedown', e => {
  if (imgBarTarget && !(e.target as HTMLElement).closest('#img-bar') && e.target !== imgBarTarget) hideImgBar();
}, true);
}
