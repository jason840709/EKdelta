/* ============================================================
   Checkpoint 2 — 核心引擎
   §1 狀態與工具  §2 Markdown 解析器  §3 區塊分割與渲染
   ============================================================ */

/* ---------- §1 狀態與工具 ---------- */
/** 使用者的一份文件 */
export interface FileRecord { id: string; name: string; content: string; [extra: string]: any }
/** 復原用的一筆快照 */
export interface Snapshot { md: string; i: number; off: number; blockSelection?: any; [extra: string]: any }
/** 全部設定。鍵與預設值見 init()；存檔裡可能還有舊版留下的鍵。 */
export interface Settings { theme: string; lang: string; dark: boolean; srcmode: boolean; sidebar: boolean; [key: string]: any }

export const $  = (s: string): any => document.querySelector(s);
export const $$ = (s: string): any[] => [...document.querySelectorAll(s)];
export let editor: HTMLElement, scroller: HTMLElement, srcview: HTMLTextAreaElement, srcShell: HTMLElement, srcHighlight: HTMLElement, srcGutterInner: HTMLElement;

export let files: FileRecord[] = [];            // [{id, name, content}]
export let activeId: string | null = null;       // 目前開啟的檔案
export let blocks: string[] = [];           // 目前文件的區塊原始碼陣列(權威資料)
export let activeIndex = -1;      // 正在編輯(顯示原始碼)的區塊索引
export let composing = false;     // IME 輸入法組字中
export const imeKey = (e: any) => e.isComposing || e.keyCode === 229;   // CP42:此按鍵屬於 IME 組字(229=舊制表示)
export let suppressSel = 0;       // 抑制 selectionchange 的計數器
export let undoStack: Snapshot[] = [], redoStack: Snapshot[] = [], undoArmed = true;
export let saveTimer = null, uiTimer = null;
export let settings: Settings;

export const isTwThesisTheme = () => settings.theme === 'twthesis' || settings.theme === 'twthesis-en' || settings.theme === 'twthesis2';
export const isTwThesis2Theme = () => settings.theme === 'twthesis2';
export const isTwThesisEnglishTheme = () => settings.theme === 'twthesis-en';
export const twthesisThemeFlavor = theme => theme === 'twthesis-en' ? 'en' : ((theme === 'twthesis' || theme === 'twthesis2') ? 'zh' : '');
export function losslessEnabled(){ return settings.losslessCore !== false; }
export const inPaperMode = () => document.body.classList.contains('papermode');

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setActiveId(value: string | null) { activeId = value; return value; }
export function setActiveIndex(value: number) { activeIndex = value; return value; }
export function setBlocks(value: string[]) { blocks = value; return value; }
export function setComposing(value: boolean) { composing = value; return value; }
export function setFiles(value: FileRecord[]) { files = value; return value; }
export function setRedoStack(value: Snapshot[]) { redoStack = value; return value; }
export function setSaveTimer(value) { saveTimer = value; return value; }
export function setSuppressSel(value: number) { suppressSel = value; return value; }
export function setUiTimer(value) { uiTimer = value; return value; }
export function setUndoArmed(value: boolean) { undoArmed = value; return value; }
export function setUndoStack(value: Snapshot[]) { undoStack = value; return value; }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
editor = $('#editor');
scroller = $('#scroller');
srcview = $('#srcview');
srcShell = $('#src-shell');
srcHighlight = $('#src-highlight');
srcGutterInner = $('#src-gutter-inner');
settings = { theme:'github', sidebar:true, sidebarTab:'files',
                   focus:false, typewriter:false, srcmode:false, maximized:false,
                   showToolbar:true,                    // CP136:首次使用／恢復原廠時預設顯示；已保存的明確 false 仍保留
                   toolbarItems:[],                    // CP135:使用者自訂的頂部工具列項目；空陣列由 normalizeToolbarItems() 補預設
                   texBooktabs:false,                   // CP62:LaTeX 表格 booktabs 三線表(匯出與複製為 LaTeX 皆適用)
                   texListings:false,                   // CP64:LaTeX 程式碼 listings(圍欄語言 → language 選項)
                   findOpts:{ cs:false, ww:false, rx:false },   // CP73:尋找選項記憶(大小寫/整字/regex 三鈕,跨工作階段)
                   losslessCore:true,                 // CP98:無損 Markdown 影子核心；false 可緊急回退舊路徑
                   txnCore:true,                      /* CP100:交易紀錄層(record-only 第一階段);false 可整層停用 */
                   mdMetaPilot:false,                 /* T8(CP101/102):md-meta 語法顯隱試點(v1.1 就地編輯);API __T8_MDMETA__.setEnabled/選單 */
                   markdownProfile:'legacy-current',  // CP163C: legacy-current / ekdeta-loose / strict
                   markdownOptions:{},                 // CP163C: explicit Ekdeta parser option overrides
                   acRecent:{ math:[], fence:[], emoji:[] },  // CP56:補全最近使用(MRU,各型別上限 8 筆)
                   imgMode:'folder', imgSub:'image',   // 圖片貼上/拖放的儲存偏好(CP6)
                   imgPickedLink:'',                    // CP135:獨立圖片資料夾寫入 Markdown 的相對／絕對連結前綴
                   prefsTab:'general',                 // 偏好設定最後使用的分類（1.2.7：general / images / fonts / thesis；舊值 global、revtex 開啟時自動對應）
                   paperNum:true,                       // 論文模式自動章節編號(CP6)
                   paperFillPages:true,                  // CP106:分頁模式;0.9.96.1 起預設 true(填滿每頁,段落可在頁界拆開續排)。false=段落不可跨頁(整段推到次頁,0.9.95/0.9.96 舊預設);已儲存的使用者設定不受此預設變更影響
                   twthesisLogo:'',                          // TW_THESIS 封面自訂標誌 dataURL(CP26)
                   twthesisLogoChoice:'',                    // CP135:seal / brand / custom；空值用於舊資料自動遷移
                   twthesisLogoScale:100,                   // CP136:中英文 TW_THESIS 共用封面標誌視覺比例(60–140%)
                   thesisIndentZh:'two-em',             // CP160:TW_THESIS 中文普通正文 two-em / none
                   thesisIndentEn:'none',               // CP160:TW_THESIS English none / standard / section-first-flush
                   twthesisPrint:false,                     // CP127:中文版 TW_THESIS 紙本版(否=電子版)
                   twthesisDigitalStyle:'book',             // CP133:中文版電子版 compact=精簡版面／book=書冊版面
                   twthesisEnPrint:false,                   // CP130:英文版 TW_THESIS 紙本版(與中文版各自記憶)
                   /* CP167:REVTeX 4.2 國際期刊 profile。預覽、.tex 與 ZIP 共用同一真相源。 */
                   /* R8.3:Factory reset 必須與 REVTEX_DEFAULTS 的期刊正式 profile 完全一致。 */
                   revtexSociety:'aps', revtexJournal:'prl', revtexMode:'reprint',
                   revtexAddress:'superscriptaddress', revtexPaper:'letterpaper', revtexFontSize:'auto',
                   revtexColumns:'twocolumn', revtexCitation:'numerical', revtexSides:'twoside',
                   revtexBottom:'auto', revtexFloats:'auto', revtexFont:'times',
                   revtexShowPacs:false, revtexShowKeys:true, revtexLongBibliography:true,
                   revtexEprint:true, revtexBibnotes:false, revtexFootInBib:false,
                   revtexPreprintNumbers:true, revtexBalanceLastPage:true, revtexTightenLines:false,
                   revtexLengthCheck:false, revtexEqSecNum:false, revtexSecNumArabic:false,
                   revtexFleqn:false, revtexFloatFix:true, revtexLineNumbers:false,
                   revtexDraft:false, revtexTitlePage:false, revtexLandscape:false,
                   revtexAmsmath:true, revtexAmssymb:true, revtexHyperref:true, revtexExtraOptions:'',
                   twthesis2Print:false,                    // 舊設定遷移欄位；不再提供獨立 臺灣論文 2 主題
                   userFonts:{ bodyLatin:'', bodyCjk:'', paperLatin:'', paperCjk:'',
                               twthesisZhLatin:'', twthesisZhCjk:'', twthesisEnLatin:'', twthesisEnCjk:'', mono:'' },
                   // CP134:九槽位多語系字體；normalizeUserFonts() 自動承接 CP27 的 body/paper/twthesis/mono 舊資料
                   /* CP21:字體縮放級數(整數,0=預設)。兩類獨立、互不干擾:
                      fzPaper — 論文類(paper / twthesis),每級 0.5pt(疊加在各自基準 11.5pt / 12pt 上)
                      fzMd    — 普通 Markdown(github / night / moss),每級 1px(基準 16px) */
                   fzPaper:0, fzMd:0,
                   viewZoom:100,                       // CP125:整個文件畫面的純顯示縮放百分比；不改排版／頁數／PDF
                   dark:false,                          // CP14:獨立的黑暗模式(右上按鈕),與 theme 正交
                   /* CP14:介面語言。全新開啟時依瀏覽器語系預設(非中文 → 英文),
                      使外國夥伴收到檔案直接是英文環境;使用者亦可由選單切換,設定會存下。 */
                   lang:(typeof navigator!=='undefined' &&
                         String(navigator.language||'').toLowerCase().startsWith('zh')) ? 'zh' : 'en' };
}
