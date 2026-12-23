import DOC_WELCOME_ZH_MD from '../../docs/welcome.zh.md';
import DOC_MANUAL_ZH_MD from '../../docs/manual.zh.md';
import DOC_DEVELOPER_NOTES_ZH_MD from '../../docs/developer-notes.zh.md';
import DOC_WELCOME_EN_MD from '../../docs/welcome.en.md';
import DOC_MANUAL_EN_MD from '../../docs/manual.en.md';
import DOC_TAIWAN_THESIS_ZH_MD from '../../templates/taiwan-thesis.zh.md';
import DOC_TAIWAN_THESIS_EN_MD from '../../templates/taiwan-thesis.en.md';

/* 1.2.7：選單列右端的時鐘已拿掉（純裝飾，與系統時鐘重複，還每 15 秒重畫一次）。
   #mb-right 保留，嵌入 EKdelta 的網頁會在這裡放自己的狀態。 */

/* ---------- §13 初始化 ---------- */
export let SEED_WELCOME;

export let SEED_MANUAL;

export let SEED_NOTES;

/* ===== CP14:英文版種子文件(全新開啟且系統語系非中文時採用) ===== */
export let SEED_WELCOME_EN;

export let SEED_MANUAL_EN;

export let SEED_TW_THESIS;

export let SEED_TW_THESIS_EN;

/* CP127:僅供舊 v1 五槽工作區辨識與無損遷移；不再建立內建文件。 */
export const LEGACY_SEED_TW_THESIS2 = [
'<!-- 臺灣論文 論文模板。現行量測版型以「範例論文 1」為主要幾何參考，並以「範例論文 2」交叉核對。填完後由主題選單選電子版或紙本版；封面用 twthesis2-titlepage，審定書用 twthesis2-approval 並建議放完整 A4 掃描圖。其餘目錄、引用、圖表目錄與附錄語法沿用 TW_THESIS；摘要關鍵字原始碼仍寫成單行「**關鍵字：** 詞列」／「**Keywords:** terms」，顯示時依範例論文排成標籤與詞列兩行、齊左、無正文縮排並置於各自版心底部。目錄／圖目錄／表目錄會整列換頁，純註解不建立空白頁。此註解不會顯示。 -->',
'',
'```twthesis2-titlepage',
'系所中文: 國立中山大學物理學系',
'論文類型中文: 碩士論文',
'系所英文: Department of Physics',
'大學英文: National Sun Yat-sen University',
'論文類型英文: Master’s Thesis',
'中文標題: （範例）低維材料在金矽基板上的成長行為與電性量測',
'英文標題: (Example) Growth Behavior and Electronic Properties of Low-Dimensional Materials on Au/Si Substrates',
'研究生中文: 王小明',
'研究生英文: Xiao-Ming Wang',
'指導教授中文: 陳大文 博士',
'指導教授英文: Dr. Ta-Wen Chen',
'日期中文: 中華民國 115 年 7 月',
'日期英文: July 2026',
'```',
'',
'```twthesis2-approval',
'圖片:',
'目錄名稱: 論文審定書',
'```',
'',
'# 誌謝',
'',
'（請替換成你的誌謝內容。）在此感謝指導教授、研究夥伴與家人的支持。臺灣論文的前置章標題、橫線、羅馬頁碼與紙本頁尾均會自動排版。',
'',
'# 摘要',
'',
'（中文摘要範例——請替換。）在此概述研究背景、目的、方法、主要結果與結論。引用請用雙括號，例如 [[1]] 或 [[2, 3]]；公式可寫成 $E=mc^2$。',
'',
'**關鍵字：** 關鍵字一、關鍵字二、關鍵字三、掃描穿隧顯微鏡',
'',
'# Abstract',
'',
'(Abstract example — replace with your own text.) Summarize the background, objective, methods, key results and conclusions. Cite references with [[1]] or [[2, 3]].',
'',
'**Keywords:** keyword one, keyword two, keyword three, scanning tunneling microscopy',
'',
'```twthesis-toc',
'```',
'',
'```twthesis-lof',
'```',
'',
'```twthesis-lot',
'```',
'',
'# 簡介',
'',
'（正文範例。）請直接寫章名，不必輸入章號；系統會生成右上大型灰色章號、章名與分隔線。正文引用示範 [[1, 2]]。',
'',
'# 原理及性質',
'',
'## 拓撲絕緣體（Topological insulator）',
'',
'（節內容範例。）紙本續頁的偶數頁顯示章名，奇數頁顯示目前節名；電子版則採對稱版心。',
'',
'![示意圖](data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22520%22%20height%3D%22270%22%3E%3Crect%20width%3D%22520%22%20height%3D%22270%22%20fill%3D%22%23f3f3f1%22%20stroke%3D%22%23aaa%22%2F%3E%3Ctext%20x%3D%22260%22%20y%3D%22140%22%20font-size%3D%2222%22%20fill%3D%22%23777%22%20text-anchor%3D%22middle%22%20font-family%3D%22serif%22%3EFigure%20placeholder%3C%2Ftext%3E%3C%2Fsvg%3E)',
'',
'**圖 2.1：** 二維材料結構示意圖（範例圖說）。',
'',
'# 實驗儀器及原理',
'',
'## 實驗環境',
'',
'（在此說明設備、真空系統、樣品製備與量測方式。）',
'',
'| 真空環境 | 壓力範圍 | 常用工具 |',
'| :-- | :--: | :-- |',
'| 高真空 | 10^-3–10^-7 Torr | 渦輪幫浦 |',
'| 超高真空 | 低於 10^-7 Torr | 離子幫浦 |',
'',
'**表 3.1：** 真空程度與常用工具對照表（範例表說）。',
'',
'# 實驗結果與討論',
'',
'## 主要結果',
'',
'（在此放入結果、圖表與討論。）',
'',
'# 總結',
'',
'（在此總結研究成果與未來方向。）',
'',
'# 參考文獻',
'',
'[1] G. Binnig and H. Rohrer, Scanning tunneling microscopy, Surface Science 126, 236–244 (1983).',
'',
'[2] J. Tersoff and D. R. Hamann, Theory of the scanning tunneling microscope, Physical Review B 31, 805–813 (1985).',
'',
'```twthesis-appendix',
'```',
'',
'# 附錄',
'',
'## 退火嘗試',
'',
'（附錄章會自動使用 A、B、C 字母章號；本模板不強制 openright，所以章節可接續落在任一奇偶頁。）',
'',
'> 完成後由「主題 → 臺灣論文模式」選電子版或紙本版。紙本版使用目前的量測版型；審定書請把 `圖片:` 改成你的 A4 圖檔路徑。'
].join('\n');

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
SEED_WELCOME = DOC_WELCOME_ZH_MD;
SEED_MANUAL = DOC_MANUAL_ZH_MD;
SEED_NOTES = DOC_DEVELOPER_NOTES_ZH_MD;
SEED_WELCOME_EN = DOC_WELCOME_EN_MD;
SEED_MANUAL_EN = DOC_MANUAL_EN_MD;
SEED_TW_THESIS = DOC_TAIWAN_THESIS_ZH_MD;
SEED_TW_THESIS_EN = DOC_TAIWAN_THESIS_EN_MD;
}
