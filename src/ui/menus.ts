import { cmdCopyTex, cmdCopyWordHtml } from '../commands/copy-as.ts';
import {
  cmdCodeBlock,
  cmdHR,
  cmdHeading,
  cmdHeadingDown,
  cmdHeadingUp,
  cmdIndent,
  cmdMathBlock,
  cmdNoIndent,
  cmdOL,
  cmdOutdent,
  cmdQuote,
  cmdTable,
  cmdTask,
  cmdUL,
} from '../commands/paragraph-commands.ts';
import {
  cmdBold,
  cmdClearFormat,
  cmdCode,
  cmdCopyMD,
  cmdImage,
  cmdInlineMath,
  cmdItalic,
  cmdLink,
  cmdMark,
  cmdStrike,
  cmdUnderline,
} from '../commands/rendered-format.ts';
import { isBuiltinFile } from '../core/builtin-files.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { uid } from '../core/settings-rules.ts';
import { $, files, settings } from '../core/state.ts';
import { thesisVariant } from '../core/thesis-settings.ts';
import { exportBackup, factoryReset, importBackup } from '../documents/backup.ts';
import { closeFile, newFile, openFile, renameFile, switchFile } from '../documents/files.ts';
import { linkFolder, loadFromFolder, unlinkFolder } from '../documents/linked-folder.ts';
import { activate } from '../editor/block-lifecycle.ts';
import { selectDocument } from '../editor/selection-source.ts';
import { cmdRedo, cmdUndo } from '../editor/history.ts';
import { cmdDeleteWord, cmdSelectRow, cmdSelectWord } from '../editor/word-line-select.ts';
import { exportHTMLEmbedded } from '../export/html.ts';
import { exportHTML, exportMD, exportTex } from '../export/tex.ts';
import { pickPdfImgFallback } from '../images/pdf-sources.ts';
import { ctxPaste } from '../input/context-menu.ts';
import { exportPDF } from '../journal/pdf-export.ts';
import { revtexProject } from '../journal/project-zip.ts';
import { viewZoom, vzNorm } from '../layout/zoom.ts';
import { exportPDFRaster } from '../pdf/raster.ts';
import { exportPDFVector } from '../pdf/revtex-print.ts';
import { showLastPdfDiagnostic } from '../pdf/vector.ts';
import {
  cmdFocusMode,
  cmdMdMetaPilot,
  cmdSidebar,
  cmdSrcMode,
  cmdTypewriter,
} from '../source/source-view.ts';
import { FS_OK, commitCurrent, dirHandle, saveNow } from '../storage/workspace.ts';
import { showAbout, showVersionInfo } from './dialogs.ts';
import { openFind } from './find.ts';
import { cmdWidePage } from './font-size.ts';
import { cmdToolbar } from './format-toolbar.ts';
import { showPrefs } from './markdown-profile.ts';
import { qoOpen } from './quick-open.ts';
import { showShortcuts } from './shortcut-reference.ts';
import { openGlobalSearch, switchTab } from './sidebar.ts';
import { setTwThesisChineseVariant, setTwThesisEnglishVariant } from './theme.ts';

/* ---------- §9 選單列(CP14:全面雙語,label/t 皆走 TT) ---------- */
/* CP112/CP130:模板一鍵建副本 — 中文與英文 TW_THESIS 論文模板都可建立一般文件副本。 */
export function tplActiveTemplate(){
  const f = activeFile();
  return (isBuiltinFile(f) && (f.builtinKind === 'twthesis' || f.builtinKind === 'twthesisEn' || f.builtinKind === 'revtex')) ? f : null;
}
export function tplCopyName(base){
  const stem = String(base || '').replace(/\.md$/i, '');
  const suffix = TT('-副本','-copy');
  let name = stem + suffix + '.md';
  for (let n = 2; files.some(x => x.name === name); n++) name = stem + suffix + '-' + n + '.md';
  return name;
}
export function createFromTemplate(){
  const src = tplActiveTemplate();
  if (!src){ toast(TT('請先開啟一份論文模板','Open a thesis template first')); return; }
  commitCurrent();                       // 模板頁上的暫時修改一併帶入副本
  const f = { id: uid(), name: tplCopyName(src.name), content: src.content };
  files.push(f);
  switchFile(f.id);                      // 離開模板即依 CP93 還原模板原文;新檔由 switchFile 內 persist() 落地
  activate(0, 0);
  toast(TT('已從模板建立新文件，之後的修改會自動儲存','Created from the template; changes now save automatically'));
}
export function updateTplCopyBar(){
  const bar = $('#tpl-copy-bar');
  if (!bar) return;
  /* 1.2.6：提示放進視窗標題列（取代檔名的位置），不再浮在格式列上擋住操作
     （使用者回報：想在模板上試功能時一直被擋）。檔名在左邊檔案欄看得到。 */
  const title = $('#titlebar');
  if (title && bar.parentElement !== title) title.appendChild(bar);
  const on = !!tplActiveTemplate();
  bar.classList.toggle('show', on);
  document.body.classList.toggle('tpl-in-title', on);
}
export function menuDefsBase(){
  const variant = thesisVariant();
  return [
    { label:'EKdelta', app:true, items:[
      { t:TT('關於 EKdelta','About EKdelta'), cmd: showAbout },
      { t:TT('版本資訊…','Version Info…'), cmd: showVersionInfo },
      { t:TT('偏好設定…','Preferences…'), cmd: showPrefs },
      { sep:true },
      { t:TT('語言：繁體中文','Language: 繁體中文'), cmd: ()=>Workbench.setLang('zh'), check: settings.lang==='zh' },
      { t:TT('語言：English','Language: English'), cmd: ()=>Workbench.setLang('en'), check: settings.lang==='en' },
      { sep:true },
      { t:TT('Markdown 與快捷鍵速查','Markdown & Shortcut Reference'), cmd: showShortcuts },
      { sep:true },
      { t:TT('恢復原廠設定…','Reset to Factory…'), cmd: factoryReset },
    ]},
    { label:TT('檔案','File'), items:[
      { t:TT('新增檔案','New File'), cmd: newFile, key:'⌘N*' },
      { t:TT('開啟 Markdown…','Open Markdown…'), cmd: openFile, key:'⌘O*' },
      { t:TT('快速開檔…','Quick Open…'), cmd: ()=>qoOpen(), key:'⌘P' },
      ...(tplActiveTemplate() ? [{ t:TT('從此模板建立新文件','New Document from This Template'), cmd: createFromTemplate }] : []),   /* CP112 */
      { sep:true },
      { t:TT('儲存','Save'), cmd: ()=>saveNow(true), key:'⌘S' },
      { t:TT('重新命名…','Rename…'), cmd: renameFile },
      { sep:true },
      /* 1.2.8（M36(c)）：匯出依格式分組，拿掉「└」樹狀前綴；booktabs／listings 兩個沒有勾選狀態的切換移到偏好設定「一般」。 */
      { t:TT('匯出 Markdown（.md）','Export Markdown (.md)'), cmd: exportMD, key:'⇧⌘S' },
      { t:TT('匯出 HTML','Export HTML'), cmd: exportHTML },
      { t:TT('匯出單一 HTML（圖片內嵌）…','Export Single-File HTML (images embedded)…'), cmd: exportHTMLEmbedded },
      { t:TT('匯出 LaTeX（.tex）','Export LaTeX (.tex)'), cmd: exportTex },
      { t:TT('匯出 REVTeX 專案（.zip）…','Export REVTeX Project (.zip)…'), cmd: ()=>revtexProject && revtexProject.openDialog() },
      { sep:true },
      { t:TT('匯出 PDF（向量、可搜尋）…','Export PDF (vector, searchable)…'), cmd: exportPDF },
      { t:TT('分批匯出 PDF（大檔案用）…','Export PDF in Batches (large files)…'), cmd: () => window.exportPDFBatch() },
      { t:TT('匯出點陣 PDF（相容用）…','Export Raster PDF (compatibility)…'), cmd: exportPDFRaster },
      { t:TT('列印（系統對話框）…','Print (system dialog)…'), cmd: exportPDFVector },
      { t:TT('選擇 PDF 圖片資料夾…','Choose Image Folder for PDF…'), cmd: pickPdfImgFallback },
      { t:TT('PDF 診斷報告…','PDF Diagnostic Report…'), cmd: showLastPdfDiagnostic },
      { sep:true },
      { t:TT('匯出完整備份（.json）','Export Full Backup (.json)'), cmd: exportBackup },
      { t:TT('還原備份…','Restore Backup…'), cmd: importBackup },
      ...(FS_OK ? [
        { sep:true },
        { t: dirHandle ? TT('已連結：','Linked: ') + dirHandle.name : TT('連結儲存資料夾…','Link Storage Folder…'), cmd: linkFolder, check: !!dirHandle },
        { t:TT('從資料夾載入…','Load from Folder…'), cmd: loadFromFolder },
        ...(dirHandle ? [{ t:TT('中斷資料夾連結','Unlink Folder'), cmd: unlinkFolder }] : []),
      ] : []),
      { sep:true },
      { t:TT('關閉此檔案','Close This File'), cmd: closeFile },
    ]},
    { label:TT('編輯','Edit'), items:[
      { t:TT('復原','Undo'), cmd: cmdUndo, key:'⌘Z' },
      { t:TT('重做','Redo'), cmd: cmdRedo, key:'⇧⌘Z' },
      { sep:true },
      { t:TT('尋找…','Find…'), cmd: ()=>openFind(false), key:'⌘F' },
      { t:TT('尋找並取代…','Find & Replace…'), cmd: ()=>openFind(true), key:'⌥⌘F' },
      { t:TT('在所有檔案中尋找…','Find in All Files…'), cmd: ()=>openGlobalSearch(), key:'⇧⌘F' },
      { sep:true },
      { t:TT('貼上為純文字','Paste as Plain Text'), cmd: ctxPaste, key:'⇧⌘V' },
      { sep:true },
      { t:TT('複製為 Markdown','Copy as Markdown'), cmd: cmdCopyMD, key:'⇧⌘C' },
      { t:TT('複製為 LaTeX','Copy as LaTeX'), cmd: cmdCopyTex },
      { t:TT('複製為 HTML（Word 可貼）','Copy as HTML (for Word)'), cmd: cmdCopyWordHtml },
      { t:TT('選取單字','Select Word'), cmd: cmdSelectWord, key:'⌘D' },
      { t:TT('刪除單字','Delete Word'), cmd: cmdDeleteWord, key:'⇧⌘D' },
      { t:TT('選取表格列','Select Row'), cmd: cmdSelectRow, key:'⌘L' },
      { t:TT('全選','Select All'), cmd: ()=>selectDocument() || document.execCommand('selectAll'), key:'⌘A' },
    ]},
    { label:TT('段落','Paragraph'), items:[
      { t:TT('一級標題','Heading 1'), cmd: cmdHeading(1), key:'⌘1' },
      { t:TT('二級標題','Heading 2'), cmd: cmdHeading(2), key:'⌘2' },
      { t:TT('三級標題','Heading 3'), cmd: cmdHeading(3), key:'⌘3' },
      { t:TT('四級標題','Heading 4'), cmd: cmdHeading(4), key:'⌘4' },
      { t:TT('一般段落','Paragraph'), cmd: cmdHeading(0), key:'⌘0' },
      { t:TT('切換首行縮排','Toggle First-line Indent'), cmd: cmdNoIndent, key:'⌥⌘0' },
      { t:TT('提升標題級別','Promote Heading'), cmd: cmdHeadingUp, key:'⌘=' },
      { t:TT('降低標題級別','Demote Heading'), cmd: cmdHeadingDown, key:'⌘-' },
      { sep:true },
      { t:TT('引言','Blockquote'), cmd: cmdQuote, key:'⌥⌘Q' },
      { t:TT('無序清單','Bulleted List'), cmd: cmdUL, key:'⌥⌘U' },
      { t:TT('有序清單','Numbered List'), cmd: cmdOL, key:'⌥⌘O' },
      { t:TT('任務清單','Task List'), cmd: cmdTask, key:'⌥⌘X' },
      { t:TT('增加縮排','Indent'), cmd: cmdIndent, key:'⌘]' },
      { t:TT('減少縮排','Outdent'), cmd: cmdOutdent, key:'⌘[' },
      { sep:true },
      { t:TT('程式碼區塊','Code Block'), cmd: cmdCodeBlock, key:'⌥⌘C' },
      { t:TT('數學區塊','Math Block'), cmd: cmdMathBlock, key:'⌥⌘B' },
      { t:TT('表格','Table'), cmd: cmdTable, key:'⌥⌘T' },
      { t:TT('水平分隔線','Horizontal Rule'), cmd: cmdHR },
    ]},
    { label:TT('格式','Format'), items:[
      { t:TT('粗體','Bold'), cmd: cmdBold, key:'⌘B' },
      { t:TT('斜體','Italic'), cmd: cmdItalic, key:'⌘I' },
      { t:TT('底線','Underline'), cmd: cmdUnderline, key:'⌘U' },
      { t:TT('行內程式碼','Inline Code'), cmd: cmdCode, key:'⌘E' },
      { t:TT('刪除線','Strikethrough'), cmd: cmdStrike, key:'⇧⌘X' },
      { t:TT('螢光標記','Highlight'), cmd: cmdMark, key:'⇧⌘H' },
      { t:TT('行內公式','Inline Math'), cmd: cmdInlineMath, key:'⌃⌘M' },
      { sep:true },
      { t:TT('超連結','Hyperlink'), cmd: cmdLink, key:'⌘K' },
      { t:TT('圖片','Image'), cmd: cmdImage, key:'⌃⌘I' },
      { sep:true },
      { t:TT('清除格式','Clear Format'), cmd: cmdClearFormat, key:'⌘\\' },
    ]},
    { label:TT('顯示','View'), items:[
      { t:TT('原始碼模式','Source Code Mode'), cmd: cmdSrcMode, key:'⌘/', check: settings.srcmode },
      { sep:true },
      { t:TT('側邊欄','Sidebar'), cmd: cmdSidebar, key:'⇧⌘L', check: settings.sidebar },
      { t:TT('大綱面板','Outline Panel'), cmd: ()=>{ if(!settings.sidebar) cmdSidebar(); switchTab('outline'); } },
      { sep:true },
      { t:TT('焦點模式','Focus Mode'), cmd: cmdFocusMode, key:'F8', check: settings.focus },
      { t:TT('打字機模式','Typewriter Mode'), cmd: cmdTypewriter, key:'F9', check: settings.typewriter },
      { t:TT('寬版頁面','Wide Page'), cmd: cmdWidePage, check: !!settings.maximized },
      { sep:true },
      { t:TT('放大頁面','Zoom Page In'), cmd: ()=>viewZoom(+1), key:TT('⌘＋滾輪↑','⌘ + Wheel ↑') },
      { t:TT('縮小頁面','Zoom Page Out'), cmd: ()=>viewZoom(-1), key:TT('⌘＋滾輪↓','⌘ + Wheel ↓') },
      { t:TT('還原頁面大小（100%）','Reset Page Zoom (100%)'), cmd: ()=>viewZoom(0), check: vzNorm(settings.viewZoom) === 100 },
      { sep:true },
      { t:TT('格式工具列','Format Toolbar'), cmd: cmdToolbar, check: settings.showToolbar },
      { sep:true },
      { t:TT('md-meta 語法顯隱（實驗）','md-meta Syntax Reveal (Experimental)'), cmd: cmdMdMetaPilot, check: settings.mdMetaPilot === true },
    ]},
    { label:TT('主題','Theme'), items:[
      { t:TT('GitHub（預設）','GitHub (default)'), cmd: ()=>Workbench.setTheme('github'), check: settings.theme==='github' && !settings.dark },
      { t:TT('Night 夜間','Night'),   cmd: ()=>Workbench.setTheme('night'),  check: settings.theme==='github' && settings.dark },
      { t:TT('苔灰','Moss'), cmd: ()=>Workbench.setTheme('moss'),  check: settings.theme==='moss' && !settings.dark },
      { t:TT('Blackout','Blackout'), cmd: ()=>Workbench.setTheme('blackout'), check: settings.theme==='blackout' },
      { t:TT('Blackout Game','Blackout Game'), cmd: ()=>Workbench.setTheme('blackoutgame'), check: settings.theme==='blackoutgame' },
      { sep:true },
      { t:TT('論文輸出模式（A4）','Paper Mode (A4)'), cmd: ()=>Workbench.setTheme('paper'), check: settings.theme==='paper' },
      { t:TT('REVTeX 4.2 國際期刊','REVTeX 4.2 International Paper'), cmd: ()=>Workbench.setTheme('revtex'), check: settings.theme==='revtex' },
      { t:TT('臺灣論文（中文）','Taiwan Thesis (Chinese)'), cmd: ()=>Workbench.setTheme('twthesis'), check: settings.theme==='twthesis' },
      { t:TT('　├ 電子版 1（精簡版面）','　├ Digital 1 (compact layout)'), cmd: ()=>setTwThesisChineseVariant('compact'), check: settings.theme==='twthesis'&&variant==='compact' },
      { t:TT('　├ 電子版 2（書冊版面）','　├ Digital 2 (book-style layout)'), cmd: ()=>setTwThesisChineseVariant('book'), check: settings.theme==='twthesis'&&variant==='book' },
      { t:TT('　└ 紙本版（雙面裝訂）','　└ Print (two-sided binding)'), cmd: ()=>setTwThesisChineseVariant('print'), check: settings.theme==='twthesis'&&variant==='print' },
      { t:TT('臺灣論文（英文）','Taiwan Thesis (English)'), cmd: ()=>Workbench.setTheme('twthesis-en'), check: settings.theme==='twthesis-en' },
      { t:TT('　├ 電子版（對稱版面）','　├ Digital (symmetric)'), cmd: ()=>setTwThesisEnglishVariant(false), check: settings.theme==='twthesis-en'&&variant==='book' },
      { t:TT('　└ 紙本版（雙面書冊）','　└ Print (two-sided book)'), cmd: ()=>setTwThesisEnglishVariant(true),  check: settings.theme==='twthesis-en'&&variant==='print' },
    ]},
    { label:TT('說明','Help'), items:[
      { t:TT('Markdown 與快捷鍵速查','Markdown & Shortcut Reference'), cmd: showShortcuts },
      { t:TT('關於 EKdelta','About EKdelta'), cmd: showAbout },
    ]},
  ];
}
