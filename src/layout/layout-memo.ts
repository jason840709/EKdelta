/* 論文模式：確定不影響版面的編輯，不重排全文。
   只有「一般內文段落、改完高度和樣式都沒變、其他條件也都沒變」才略過；有任何疑問就照常分頁。 */
import { editor, settings } from '../core/state.ts';
import { takeEditedBlocks } from './changes.ts';
import { evenAgain } from './even-lines.ts';

interface Paragraph { height: number; style: string }

let paragraphs: Map<Element, Paragraph> | null = null;
let key = '';
let total = 0;

/** 會影響全部版面的條件：模式、寬度、設定、字型、圖片載入狀況。 */
const layoutKey = (): string => {
  const { viewZoom: _zoom, ...rest } = settings as Record<string, unknown>;
  const images = [...editor.querySelectorAll('img')];
  return [document.body.className, editor.clientWidth, editor.children.length, document.fonts.size, document.fonts.status,
    images.length, images.filter((i) => i.complete && i.naturalWidth).length, JSON.stringify(rest)].join('|');
};

/** 一般內文段落，而且沒有被分頁程式推移或切開。圖說、關鍵字、含圖或獨立公式的都不算。 */
function plain(el: Element): Paragraph | null {
  const p = el.firstElementChild;
  if (el.children.length !== 1 || !p || p.tagName !== 'P') return null;
  if (p.className !== 'md-p' && p.className !== 'md-p twthesis-heading-first') return null;
  if ((el as HTMLElement).dataset.ppush || el.querySelector('[data-pstrut],img,table,.md-math-block,.twthesis-toc-row')) return null;
  if (/^\s*(?:圖|表|附圖|附表|fig|table)/i.test(p.textContent ?? '')) return null;
  return { height: (el as HTMLElement).offsetHeight, style: `${el.className}|${p.className}` };
}

function unchanged(): boolean {
  if (!paragraphs) return false;
  const edited = takeEditedBlocks();
  if (!edited) return false;
  evenAgain(edited.filter((el) => el.parentElement === editor && !(el as HTMLElement).dataset.ppush && !el.querySelector('[data-pstrut]')));   // 段落剛重畫過，先整理鬆緊再比高度
  takeEditedBlocks();                                       // 上一行自己造成的變動不算
  if (key !== layoutKey() || total !== editor.scrollHeight) return false;
  for (const el of edited) {
    const before = paragraphs.get(el), now = before && plain(el);
    if (!before || !now || before.height !== now.height || before.style !== now.style) return false;
  }
  return true;
}

/** paginate：完整分頁。由呼叫端傳入，這個模組才不必反過來依賴分頁程式。 */
export function paginateIfNeeded(paginate: () => void): void {
  if (unchanged()) return;
  paginate();
  if (!document.body.classList.contains('papermode') || !takeEditedBlocks()) { paragraphs = null; return; } // 分頁程式自己造成的變動不算
  paragraphs = new Map();
  for (const el of editor.children) { const p = plain(el); if (p) paragraphs.set(el, p); }
  key = layoutKey();
  total = editor.scrollHeight;
}

/** 有人直接重排過（列印、匯出、換版型），之前記住的不再可靠。 */
export function forgetLayout(): void {
  paragraphs = null;
}
