import { TT } from '../core/i18n.ts';
import { $ } from '../core/state.ts';
import { updateImgFixBar } from '../images/resolve.ts';
import { updateTplCopyBar } from './menus.ts';

/* CP14:更新所有靜態 HTML 介面文字(標題列、側邊欄、尋找列、段落浮框、圖片列、狀態列…) */
export function applyStaticI18n(){
  const setTxt = (sel, zh, en) => { const el = $(sel); if (el) el.textContent = TT(zh, en); };
  const setAttr = (sel, attr, zh, en) => { const el = $(sel); if (el) el.setAttribute(attr, TT(zh, en)); };
  // 標題列紅黃綠燈與右側按鈕
  setAttr('#menubar', 'aria-label', '選單列', 'Menu bar');
  setAttr('#ty-toolbar', 'aria-label', '格式工具列', 'Formatting toolbar');
  setAttr('#traffic .tl.green', 'title', '切換寬版模式', 'Toggle wide mode');
  setAttr('#btn-sidebar', 'title', '側邊欄 ⇧⌘L', 'Sidebar ⇧⌘L');
  setAttr('#btn-src', 'title', '原始碼模式 ⌘/', 'Source Mode ⌘/');
  setAttr('#btn-theme', 'title', '切換深/淺色', 'Toggle dark/light');
  setAttr('#btn-fz-minus', 'title', '縮小字體（會重新排版）', 'Decrease font size (reflows layout)');
  setAttr('#btn-fz-plus', 'title', '放大字體（會重新排版）', 'Increase font size (reflows layout)');
  setAttr('#btn-fz-reset', 'title', '還原預設字體大小', 'Reset to default font size');
  setAttr('#view-zoom', 'title', '按住 Command 並滾動滑鼠滾輪；點擊還原 100%', 'Hold Command and scroll the mouse wheel; click to reset to 100%');
  // 側邊欄頁籤與新增鈕
  setTxt('.sb-tab[data-tab="files"]', '檔案', 'Files');
  setTxt('.sb-tab[data-tab="outline"]', '大綱', 'Outline');
  setTxt('.sb-tab[data-tab="search"]', '搜尋', 'Search');
  setTxt('#btn-newfile', '＋ 新增檔案', '＋ New File');
  // 尋找 / 取代列
  setAttr('#fb-input', 'placeholder', '尋找', 'Find');
  setAttr('#fb-case', 'title', '區分大小寫', 'Match case');
  setAttr('#fb-word', 'title', '整字比對', 'Whole word');
  setAttr('#fb-rx', 'title', '正規表達式', 'Regular expression');
  setAttr('#fb-prev', 'title', '上一個 ⇧Enter', 'Previous ⇧Enter');
  setAttr('#fb-next', 'title', '下一個 Enter', 'Next Enter');
  setAttr('#fb-rep-toggle', 'title', '顯示取代', 'Toggle replace');
  setAttr('#fb-close', 'title', '關閉 Esc', 'Close Esc');
  setAttr('#fb-rep', 'placeholder', '取代為', 'Replace with');
  setTxt('#fb-rep-one', '取代', 'Replace');
  setTxt('#fb-rep-all', '全部取代', 'Replace All');
  setAttr('#editor', 'aria-label', '編輯區', 'Editor');
  // 段落浮動編輯框
  setTxt('#pe-title', '編輯段落', 'Edit Paragraph');
  setTxt('#pe-hint', '⌘↩ 完成 · Esc 取消 · 可拖曳', '⌘↩ Done · Esc Cancel · draggable');
  setTxt('#pe-cancel', '取消', 'Cancel');
  setTxt('#pe-delete', '刪除此段落', 'Delete this paragraph');
  setTxt('#pe-next', '完成並新增下一段', 'Done & Add Next');
  setTxt('#pe-done', '完成', 'Done');
  // 圖片工具列
  setTxt('#img-bar .ib-label', '縮放', 'Zoom');
  setAttr('#ib-custom', 'title', '自訂縮放 %', 'Custom zoom %');
  setTxt('#ib-src', '原始碼', 'Source');
  setTxt('#ib-swap', '切換語法', 'Swap syntax');
  setAttr('#ib-swap', 'title', '在 Markdown 與 HTML 圖片語法之間切換', 'Toggle between Markdown and HTML image syntax');
  setAttr('#ib-src', 'title', '編輯這張圖片的原始碼(路徑/alt)', "Edit this image's source (path / alt)");
  // 狀態列版本徽章 + 圖片修復橫幅按鈕
  setAttr('#app-ver', 'title', '點擊查看版本資訊', 'Click for version info');
  setTxt('#img-fix-btn', '選擇圖片資料夾修復…', 'Choose image folder to fix…');
  setTxt('#img-fix-list', '查看缺圖清單', 'Show missing images');
  updateImgFixBar();
  // CP112:模板一鍵建副本浮動列
  setTxt('#tpl-copy-msg', '模板上的修改不會保存', 'Edits on this template are not saved');
  setTxt('#tpl-copy-btn', '從此模板建立新文件', 'New Document from This Template');
  updateTplCopyBar();
}
