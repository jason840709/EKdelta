import { inPaperMode } from '../core/state.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { printLayout, setPrintLayout } from '../layout/geometry.ts';
import { paperTimer } from '../layout/schedule.ts';
import { exportPDFVector } from './revtex-print.ts';
import { vectorPrintFrame } from './vector.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { paginatePaper } from '../thesis/revtex/pages.ts';

/* CP104:主視窗直接列印只保留最後防線；正式 PDF 一律走固定頁框向量管線。
   舊版同時註冊兩組 beforeprint/afterprint，先註冊的 handler 會先把 printLayout
   設為 true，導致後註冊的 CP103 handler 立即 return，取消去抖動與狀態旗標形同
   虛設。現在整併成唯一 handler：先落地所有編輯宿主，再同步取消分頁 timer、
   對齊一次，afterprint 也只在本 handler 確實介入時還原一次。 */
export let beforePrintAligned = false;
export function exportPDFBase(){ exportPDFVector(); }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.addEventListener('beforeprint', () => {
  if (typeof commitPaperEdit === 'function') commitPaperEdit();
  commitMathEdit(); exitTableEdit(); deactivate(true);
  if (!inPaperMode() || vectorPrintFrame || printLayout) return;
  clearTimeout(paperTimer);
  beforePrintAligned = true;
  setPrintLayout(true);
  try { paginatePaper(); } catch (_){}
});
window.addEventListener('afterprint', () => {
  if (!beforePrintAligned) return;
  beforePrintAligned = false;
  setPrintLayout(false);
  try { paginatePaper(); } catch (_){}
});
}
