import { $, editor } from '../core/state.ts';
import { stopWatching } from '../layout/changes.ts';
import { exact } from '../layout/pixel-ratio.ts';
import { paperTimer } from '../layout/schedule.ts';
import { clearPaperTableFits } from './table-fit.ts';

/* CP157：行級分頁的 data-pstrut 是連續 DOM 裡的人工空白帶。
   普通段落本來沒有外框，但引言、fenced code、details，甚至未來的
   自訂包覆樣式會把這段高度當成真實內容，導致邊框／底色穿過頁底、
   sheet gap 與下頁頁首。下列多邊形只裁掉 strut 的水平空帶；文字、
   caret、blocks[] 與 serialize 均不切割。左右與首尾外擴 256px，保留陰影及
   Blackout 類偏移裝飾的正常 overflow。 */
export function paperGapClipPolygon(width, height, gaps, overflow = 256){
  const ext = Math.max(0, +overflow || 0);
  const left = -ext, right = Math.max(0, +width || 0) + ext;
  const top = -ext, bottom = Math.max(0, +height || 0) + ext;
  const px = v => (Math.round(exact(v) * 1000) / 1000) + 'px';
  const pts = [[left, top], [right, top]];
  for (const gap of gaps || []){
    const a = Math.max(top, Math.min(bottom, +gap.top || 0));
    const b = Math.max(a, Math.min(bottom, +gap.bottom || 0));
    if (b <= a + 0.5) continue;
    pts.push([right, a], [left, a], [left, b], [right, b]);
  }
  pts.push([right, bottom], [left, bottom]);
  return 'polygon(' + pts.map(p => px(p[0]) + ' ' + px(p[1])).join(',') + ')';
}
export function clearPaperFlowArtifacts(){
  editor.querySelectorAll('.block[data-pgap-clip]').forEach(clearGapClip);
  const hadStrut = editor.querySelector('span[data-pstrut]');
  editor.querySelectorAll('span[data-pstrut]').forEach(s => s.remove());
  if (hadStrut) editor.normalize();
}
function clearGapClip(block){
  (block as HTMLElement).style.removeProperty('clip-path');
  (block as HTMLElement).style.removeProperty('-webkit-clip-path');
  delete (block as HTMLElement).dataset.pgapClip;
}
function clearPush(el){
  (el as HTMLElement).style.paddingTop = ''; delete (el as HTMLElement).dataset.ppush; delete (el as HTMLElement).dataset.ppushPx; delete (el as HTMLElement).dataset.twthesisTocPush;
}
/** 清空前次推移(區塊與表格儲存格皆以 data-ppush 標記)。 */
export function clearPushes(){ editor.querySelectorAll('[data-ppush]').forEach(clearPush); }
/** 只還原一段：撐條、推移、裁切全部拿掉，回到自然版面。 */
export function clearBlockFlow(block: HTMLElement){
  if (block.dataset.pgapClip !== undefined) clearGapClip(block);
  const struts = block.querySelectorAll('span[data-pstrut]');
  if (struts.length){ struts.forEach(s => s.remove()); block.normalize(); }
  if (block.dataset.ppush !== undefined) clearPush(block);
  block.querySelectorAll('[data-ppush]').forEach(clearPush);
}
/* 先量完全部再寫：裁切不影響版面，但寫一次就讓下一次讀取重算樣式。 */
export function paperClipFlowGaps(){
  const byBlock = new Map();
  editor.querySelectorAll('span[data-pstrut]').forEach(strut => {
    const block = strut.closest('.block');
    if (!block || block.parentElement !== editor) return;
    if (!byBlock.has(block)) byBlock.set(block, []);
    byBlock.get(block).push(strut);
  });
  const clips = [];
  for (const [block, struts] of byBlock){
    const br = block.getBoundingClientRect();
    const bands = struts.map(strut => {
      const sr = strut.getBoundingClientRect();
      return { top:sr.top - br.top, bottom:sr.bottom - br.top };
    }).filter(g => g.bottom > g.top + 0.5).sort((a, b) => a.top - b.top);
    const merged = [];
    for (const band of bands){
      const prev = merged[merged.length - 1];
      if (prev && band.top <= prev.bottom + 0.5) prev.bottom = Math.max(prev.bottom, band.bottom);
      else merged.push({ top:band.top, bottom:band.bottom });
    }
    if (merged.length) clips.push([block, paperGapClipPolygon(br.width, br.height, merged), String(merged.length)]);
    else if (block.dataset.pgapClip !== undefined) clips.push([block, '', '']);
  }
  for (const [block, clip, count] of clips){
    if (clip && block.dataset.pgapClip === count && lastClip.get(block) === clip){   // 和上次一樣：樣式不動，標記重貼到最後面
      delete block.dataset.pgapClip; block.dataset.pgapClip = count;
      continue;
    }
    if (block.dataset.pgapClip !== undefined) clearGapClip(block);
    lastClip.set(block, clip);
    if (!clip) continue;
    block.style.setProperty('clip-path', clip);
    block.style.setProperty('-webkit-clip-path', clip);
    block.dataset.pgapClip = count;
  }
}
/** 每一段目前寫著的裁切。瀏覽器讀回來的字串會被縮短，所以記原來的。 */
const lastClip = new WeakMap<Element, string>();
export function clearPaper(){
  clearTimeout(paperTimer);
  stopWatching();
  clearPaperFlowArtifacts();
  clearPushes();
  editor.querySelectorAll('table.md-table[data-pfit]').forEach(table => {
    delete (table as HTMLElement).dataset.pfit; (table as HTMLElement).style.removeProperty('--pfit-x');
  });
  if (typeof clearPaperTableFits === 'function') clearPaperTableFits();
  editor.style.minHeight = '';
  const pb = $('#paper-bg');
  pb.innerHTML = ''; pb.style.display = 'none';
  const pgl = $('#pgth-bg');   /* CP77:浮動表頭層與紙張同生滅 */
  if (pgl){ pgl.innerHTML = ''; pgl.style.display = 'none'; }
}
