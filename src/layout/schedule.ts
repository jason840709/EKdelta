/* 安排論文重新分頁的時機。 */
import { inPaperMode } from '../core/state.ts';
import { Editing } from '../core/services/editing.ts';
import { paginateIfNeeded } from './layout-memo.ts';

// printLayout:列印用頁距 0 版面
export let paperTimer = null;
export function schedulePaginate(){
  if (window.__cp177PdfExportBusy) return;
  if (!inPaperMode()) return;
  clearTimeout(paperTimer);
  paperTimer = setTimeout(() => paginateIfNeeded(Editing.paginatePaper), 220);
}
