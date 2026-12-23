/* 臺灣論文的英文字型 EKdelta Book：字形是 TeX Gyre Pagella，字寬、字距與上下緣對齊 macOS 的 Palatino（做法見 tools/fonts/）。
   英文字型一換，換行就會跟著變，所以固定內嵌這一套，四個檔共約 0.2 MB，寫在 styles/03-fonts-thesis.css。
   中文用電腦裡的標楷體或相近的楷體，不內嵌：每個中文字都是一個字寬，換字型不影響換行與換頁，只有字的樣子略有不同；
   內嵌卻要多 23 MB。

   字型第一次用到時才載入，載入前是用別的字型排的，所以到齊就要重排，列印前也要等它。 */
import { TT } from '../core/i18n.ts';
import { Editing } from '../core/services/editing.ts';
import { editor, inPaperMode } from '../core/state.ts';

const embedded = (font: FontFace): boolean => /EKdelta Book|TW_THESIS .* Embedded/.test(font.family);

/** 等到畫面用得到的內嵌字型都載入。列印之前要等，否則版面是用別的字型量的。有一個載入失敗就不能印。 */
export async function thesisFontsReady(): Promise<void> {
  if (!inPaperMode()) return;
  do { void editor.offsetHeight; await document.fonts.ready; } while (document.fonts.status === 'loading'); // 換好字型後可能又用到另一個
  if ([...document.fonts].some((font) => embedded(font) && font.status === 'error')) throw new Error(TT('論文字型載入失敗，請重新開啟 EKdelta 再試一次', 'The thesis fonts could not be loaded. Reopen EKdelta and try again'));
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init(): void {
  document.fonts?.addEventListener?.('loadingdone', (event) => {
    if (inPaperMode() && (event as FontFaceSetLoadEvent).fontfaces.some(embedded) && !window.__cp177PdfExportBusy) Editing.paginatePaper();
  });
}
