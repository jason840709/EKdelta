import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, editor, inPaperMode, isTwThesisTheme, settings } from '../core/state.ts';
import { paperStep, thesisPoints } from '../core/thesis-settings.ts';
import { reflow } from '../editor/offscreen.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { persist } from '../storage/workspace.ts';
import { changeThesisLayout } from '../thesis/document-layout.ts';

/* ============================================================
   CP21 — 字體縮放(標題列 A− / A+ / 還原)
   兩類獨立、互不干擾:
   ① 論文類(paper / twthesis):settings.fzPaper,每級 0.5pt。A4 紙張尺寸與頁邊距
      (PAPER mm 常數)完全不動,只平移 .block 的 pt 字級,分頁引擎重排內容。
   ② 普通 Markdown(github / night / sepia):settings.fzMd,每級 1px(基準 16px)。
   實作要點(WYSIWYG 不變式,動到這裡務必先讀):
   - 差量以「inline CSS 變數」設在 #editor 上。PDF 匯出的 buildEditorCloneHTML()
     複製的正是 #editor 節點 → 變數原封進 SVG 複本;buildPdfCSS() 把
     body.papermode/.twthesis-thesis 改寫成 .PRT.* 後,calc(基準 + var(--fz-pd, 0pt))
     在複本內解析出與螢幕完全相同的字級 → 螢幕 = PDF,逐像素一致。
     (掛在 body / html 的 inline style 不會進複本,會讓 PDF 破功 — 不可改位置!)
   - 兩變數互斥:同一時間只設定當前類別的變數、移除另一個。共用選擇器
     (如 pre.md-pre code 的 calc 同時引用兩變數)靠 0 fallback 保證不交叉污染。
   - 論文模式與普通 Markdown 的縮放不動 blocks[]，只 persist() 設定。臺灣論文的字級屬於文件
     （core/thesis-settings.ts），會寫進文件的設定區塊。
   ============================================================ */
export const FZ = {
  paper:{ key:'fzPaper', min:-8, max:8  },   // 0.5pt/級 → twthesis 12pt 可調 8–16pt
  md:   { key:'fzMd',    min:-6, max:12 }    // 1px/級  → 16px 可調 10–28px
};
export const fzClamp = (v, c) => Math.max(c.min, Math.min(c.max, Math.round(Number(v) || 0)));
export const fzCat = () => inPaperMode() ? 'paper' : 'md';
export function fzLabel(){
  if (inPaperMode()){
    const step = paperStep(), pt = thesisPoints(step) - (isTwThesisTheme() ? 0 : 0.5);
    return TT('字級 ','Font size ') + (+pt.toFixed(1)) + ' pt' +
           (step === 0 ? TT('（預設）',' (default)') : '');
  }
  return TT('字級 ','Font size ') + (16 + settings.fzMd) + ' px' +
         (settings.fzMd === 0 ? TT('（預設）',' (default)') : '');
}
/* 把目前設定轉成 #editor 的 inline 變數(冪等;applyTheme / 啟動 / 還原備份都會呼叫) */
export function applyFontZoom(){
  settings.fzPaper = fzClamp(settings.fzPaper, FZ.paper);   // 順帶消毒舊存檔的非法值
  settings.fzMd    = fzClamp(settings.fzMd,    FZ.md);
  if (inPaperMode()){
    editor.style.setProperty('--fz-pd', (paperStep() * 0.5) + 'pt');
    editor.style.removeProperty('--fz-mdd');
  } else {
    editor.style.setProperty('--fz-mdd', settings.fzMd + 'px');
    editor.style.removeProperty('--fz-pd');
  }
  const rb = $('#btn-fz-reset');   // 縮放非預設時,還原鈕亮起提示
  if (rb) rb.classList.toggle('on', (inPaperMode() ? paperStep() : settings.fzMd) !== 0);
}
/* dir:+1 放大 / −1 縮小 / 0 還原(只還原目前類別,另一類設定保留) */
export function fontZoom(dir){
  const c = FZ[fzCat()];
  const cur = inPaperMode() ? paperStep() : settings[c.key];
  const next = dir === 0 ? 0 : fzClamp(cur + dir, c);
  if (next === cur){
    toast(dir === 0 ? '已是預設字體大小' : (dir > 0 ? '已達最大字級' : '已達最小字級'));
    return;
  }
  if (isTwThesisTheme()) changeThesisLayout({ step: next }); else settings[c.key] = next;   // 論文的字級寫進文件
  reflow(applyFontZoom);
  schedulePaginate();               // 論文類:A4 版面重新分頁(頁數隨字級增減);普通模式內部直接 return
  toast(fzLabel());
  persist();
}

/* 1.2.7：寬版頁面原本只能按標題列左上角的綠色假圓鈕切換，改成「顯示」選單的項目。
   紅、黃兩顆假圓鈕沒有功能（只跳玩笑提示），已拿掉。#traffic 只在 Mac 桌面殼保留位置，
   讓真正的視窗圓鈕疊在上面（見 html.ekd-desktop）。 */
export function cmdWidePage(){
  settings.maximized = !settings.maximized;
  reflow(() => document.body.classList.toggle('maximized', settings.maximized));
  persist(); Workbench.buildMenubar();
}
