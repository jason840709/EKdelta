/* 記下上次分頁之後，哪些段落被改過、整份版面的條件有沒有變。
   只在論文模式期間監看；停止監看期間發生什麼並不知道，所以重新開始時一律當成全部改過。 */
import { editor, settings } from '../core/state.ts';

/** 被改過的段落。裡面有 editor 本身，代表有整段被加入或移除。 */
const touched = new Set<Element>();
/** 其中內容（文字或子節點）被改過的。layout-memo 只看這一份。 */
const edited = new Set<Element>();
let observer: MutationObserver | null = null;
let session = 0;
let fontLoads = 0;

function owner(node: Node | null): Element {
  while (node && node.parentNode !== editor) node = node.parentNode;
  return (node ?? editor) as Element;
}

/* 會影響排版的屬性：HTML 本身的，加上樣式表用到的。
   不含 style：監看它會讓瀏覽器提早把內嵌樣式寫回屬性，匯出的 HTML 屬性順序就變了；內嵌樣式由 inlineStyle 比對。 */
const ATTRIBUTES = ['class', 'hidden', 'open', 'type', 'href', 'src', 'srcset', 'width', 'height', 'alt', 'align', 'valign', 'dir', 'lang', 'start', 'value', 'reversed', 'colspan', 'rowspan', 'span',
  'data-tpage', 'data-tlayout', 'data-tcols', 'data-twidth', 'data-tfont', 'data-tline', 'data-tpadx', 'data-tpady', 'data-tact', 'data-struct-empty-line', 'data-struct-edit', 'data-kind', 'data-si', 'data-mi', 'data-knockout-white'];

function collect(records: MutationRecord[]): void {
  for (const record of records) {
    const target = record.target as Element;
    if (record.type === 'attributes') { // 寫回同一個值不算改變；#editor 自己的條件由 layoutKey 負責
      if (target === editor || record.oldValue === target.getAttribute(record.attributeName!)) continue;
    } else if (target === editor) {
      for (const node of record.addedNodes) if (node.nodeType === 1) touched.add(node as Element);
    }
    const block = target === editor ? editor : owner(target);
    touched.add(block);
    if (record.type !== 'attributes') edited.add(block);
  }
}

/** 段落第一層，以及每個表格（引言裡的也算）和它各欄的內嵌樣式：清單續行的縮排、表格寬度與欄寬會直接寫在這裡。 */
export function inlineStyle(block: Element): string {
  let all = '';
  for (const child of block.children as HTMLCollectionOf<HTMLElement>) all += child.style?.cssText + '|';
  for (const table of block.getElementsByTagName('table')) {
    all += table.style.cssText + '|';
    for (const col of table.getElementsByTagName('col')) all += col.style.cssText + '|';
  }
  return all;
}

function forget(): void { touched.clear(); edited.clear(); }

/** 開始監看（已在監看就沿用），回傳這段監看的編號：編號變了，之前量到的都不能用。 */
export function watchChanges(): number {
  if (observer) return session;
  observer = new MutationObserver(collect);
  observer.observe(editor, { childList: true, characterData: true, attributeFilter: ATTRIBUTES, attributeOldValue: true, subtree: true });
  forget();
  return ++session;
}

export function stopWatching(): void {
  observer?.disconnect();
  observer = null;
  forget();
}

/** 到目前為止改過的段落。沒有在監看就回傳 null。 */
export function changedBlocks(): ReadonlySet<Element> | null {
  if (!observer) return null;
  collect(observer.takeRecords());
  return touched;
}

/** 分頁剛做完：分頁程式自己造成的變動不算。 */
export function acceptChanges(): void {
  observer?.takeRecords();
  forget();
}

/** 上次分頁（或上次呼叫這個函式）之後，內容被改過的段落，並從名單移除。沒有在監看就回傳 null。 */
export function takeEditedBlocks(): Element[] | null {
  if (!changedBlocks()) return null;
  const list = [...edited];
  edited.clear();
  return list;
}

/** 和版面無關、又經常切換的 body class：存檔狀態、尋找列、診斷視窗、工具列陰影。 */
const NOISE = new Set(['dirty', 'findopen', 'findrep', 'pdf-diag-open', 'cp172-scrolled']);

/** 會影響全部版面的條件：模式、寬度、設定、字型、縮放、語言、樣式表。任何一項不同，就全部重量。 */
export function layoutKey(width = editor.getBoundingClientRect().width, withFonts = true): string {
  const { viewZoom: _zoom, ...rest } = settings as Record<string, unknown>;
  const root = document.documentElement;
  return [[...document.body.classList].filter((name) => !NOISE.has(name)).sort().join(' '), width, window.devicePixelRatio,
    withFonts ? `${document.fonts.size},${document.fonts.status},${fontLoads}` : '', document.styleSheets.length,
    root.lang, root.dataset.theme, root.getAttribute('style'),
    (editor.getAttribute('style') ?? '').split(';').filter((rule) => !/^\s*(?:min-height|top)\s*:/.test(rule)).join(';').trim(), JSON.stringify(rest)].join('|');
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init(): void {
  document.fonts?.addEventListener?.('loadingdone', () => { fontLoads++; });
  const image = (e: Event) => { // 圖片載入或失敗都會改變大小，但不會改變 DOM
    if (observer && (e.target as HTMLElement)?.tagName === 'IMG') touched.add(owner(e.target as Node));
  };
  editor.addEventListener('load', image, true);
  editor.addEventListener('error', image, true);
}
