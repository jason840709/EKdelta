import { $, activeId, files, settings } from './state.ts';

/* ---------- CP14 介面雙語(繁中 / English) ----------
   TT(zh,en):就地雙語,程式碼在改的地方直接給兩語(選單、對話框、靜態 UI)。
   T(zh):以中文原字串查字典,給 toast() 自動翻譯用(未收錄者原樣顯示,永不出錯)。 */
export const isEN = () => settings.lang === 'en';
export const TT = (zh, en) => (isEN() && en) ? en : zh;
export const I18N_TOAST = {
  '已儲存至瀏覽器':'Saved to browser', '已儲存(瀏覽器 + 資料夾)':'Saved (browser + folder)',
  '已匯出 Markdown':'Markdown exported', '已匯出 HTML':'HTML exported',
  '已匯出完整備份':'Full backup exported', '已取消匯出':'Export canceled',
  '已取消匯出 PDF':'PDF export canceled', '已取消':'Canceled',
  '正在準備頁面…':'Preparing pages…', '正在內嵌圖片…':'Embedding images…',
  '已匯出單一檔(圖片全內嵌,可攜)':'Single-file HTML exported (images embedded)',
  '未取得資料夾授權':'Folder permission not granted',
  '此瀏覽器不支援資料夾儲存(需 Chrome / Edge)':'This browser does not support folder storage (Chrome / Edge required)',
  '此瀏覽器不支援資料夾(需 Chrome / Edge)':'This browser does not support folders (Chrome / Edge required)',
  '已中斷資料夾連結(瀏覽器內資料保留)':'Folder unlinked (in-browser data kept)',
  '尚未連結資料夾,請先使用「連結儲存資料夾…」':'No folder linked. Use “Link Storage Folder…” first',
  '介面語言：繁體中文':'Language: Traditional Chinese',
  '已是預設字體大小':'Already at default font size',
  '已達最大字級':'Maximum font size reached', '已達最小字級':'Minimum font size reached',
  '已取消首行縮排':'First-line indent disabled', '已恢復首行縮排':'First-line indent restored',
  '此指令只適用一般段落或引言文字':'This command applies to normal paragraphs or quote text only',
};
export const T = s => (isEN() && I18N_TOAST[s]) ? I18N_TOAST[s] : s;
/* 快捷鍵面板用:指令群組與標籤的英譯 */
export const LABEL_EN = {
  '格式':'Format', '段落':'Paragraph', '編輯':'Edit', '檔案':'File', '檢視':'View', '檔案與檢視':'File & View',
  '一般段落':'Paragraph', '上一個結果':'Previous match', '下一個結果':'Next match',
  '任務清單':'Task List', '側邊欄':'Sidebar', '儲存':'Save', '刪除線':'Strikethrough',
  '原始碼模式':'Source Mode', '圖片':'Image', '增加縮排（清單）':'Indent (list)',
  '尋找':'Find', '尋找並取代':'Find & Replace', '底線':'Underline', '引言':'Blockquote',
  '復原':'Undo', '打字機模式':'Typewriter Mode', '提升標題級別':'Promote Heading',
  '數學區塊':'Math Block', '斜體':'Italic', '有序清單':'Numbered List', '標題 1–6':'Heading 1–6',
  '清除格式':'Clear Format', '減少縮排（清單）':'Outdent (list)', '無序清單':'Bulleted List',
  '焦點模式':'Focus Mode', '程式碼區塊':'Code Block', '粗體':'Bold', '螢光標記':'Highlight',
  '行內公式 $…$':'Inline Math $…$', '行內程式碼':'Inline Code', '表格':'Table',
  '複製為 Markdown':'Copy as Markdown', '超連結':'Hyperlink', '重做':'Redo', '降低標題級別':'Demote Heading',
  '切換首行縮排':'Toggle First-line Indent', '偏好設定':'Preferences', '快速開檔':'Quick Open',
  '側欄:大綱':'Sidebar: Outline', '側欄:檔案':'Sidebar: Files', '在所有檔案中尋找':'Find in All Files',
  '貼上為純文字':'Paste as Plain Text', '選取單字':'Select Word', '刪除單字':'Delete Word',
  '選取表格列':'Select Table Row', '跳至選取':'Jump to Selection', '另存 Markdown 副本':'Save Markdown Copy',
};
export const TL = s => (isEN() && LABEL_EN[s]) ? LABEL_EN[s] : s;
export function toast(msg, ms=1600){
  const t = $('#toast'); t.textContent = T(msg); t.classList.add('show');
  clearTimeout(t._t); t._t = setTimeout(()=>t.classList.remove('show'), ms);
}
export const activeFile = () => files.find(f => f.id === activeId);
