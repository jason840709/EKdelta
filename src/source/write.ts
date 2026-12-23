/* 由程式改原始碼輸入框裡的一段：保留瀏覽器自己的復原紀錄，游標留在原來的文字旁邊，焦點還給原本的面板或按鈕。 */
import { srcview } from '../core/state.ts';

/** 把第 from 到 to 個字元換成 text。 */
export function replaceInSource(from: number, to: number, text: string): void {
  const { selectionStart, selectionEnd, selectionDirection } = srcview, focused = document.activeElement as HTMLElement | null;
  const moved = (p: number) => (p <= from ? p : p >= to ? p + text.length - (to - from) : from);
  srcview.focus({ preventScroll: true });
  srcview.setSelectionRange(from, to);
  if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) { srcview.setRangeText(text, from, to); srcview.dispatchEvent(new Event('input', { bubbles: true })); }
  srcview.setSelectionRange(moved(selectionStart), moved(selectionEnd), selectionDirection);
  if (focused && focused !== srcview && focused !== document.body) focused.focus({ preventScroll: true });
}

/** 換成新的全文，只動到有改的那一段。 */
export function rewriteSource(next: string): void {
  const old = srcview.value, limit = Math.min(old.length, next.length); let start = 0, end = 0;
  while (start < limit && old[start] === next[start]) start++;
  while (end < limit - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  replaceInSource(start, old.length - end, next.slice(start, next.length - end));
}
