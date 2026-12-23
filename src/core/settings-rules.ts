import { editor, isTwThesisEnglishTheme, isTwThesisTheme, settings } from './state.ts';
import { thesisLayout } from './thesis-settings.ts';

/* CP162R3：所有介面色彩都依賴 html[data-theme] 提供的 CSS token。舊版直接把
   外部儲存／備份中的任意 settings.theme 寫進 data-theme；只要值為空、舊別名或
   受損字串，--accent、--border、--quote-border 等變數就會整批失效，畫面因此退回
   瀏覽器的白底黑字。切換主題或恢復原廠會重新寫入合法值，所以症狀暫時消失。
   本層把設定正規化、保存前封印，並在啟動後驗證實際 CSS token；只修介面投影，
   不改 Markdown、Paper/TW_THESIS 分頁、特製表格、PDF 或主題本身的配色。 */
/* 1.2.7：苔灰（moss）取代羊皮紙（sepia）；舊設定的 sepia 由下方別名轉成 moss。 */
export const THEME_SETTING_VALUES = Object.freeze(['github','moss','blackout','blackoutgame','paper','twthesis','twthesis-en','revtex']);
export const THEME_SETTING_ALIASES = Object.freeze({
  'blackout-game':'blackoutgame','blackout_game':'blackoutgame','blackout game':'blackoutgame','sepia':'moss',
  'twthesis_en':'twthesis-en','twthesisenglish':'twthesis-en','twthesis-english':'twthesis-en'
});
export function normalizeThemeSettings(){
  const beforeTheme = settings.theme, beforeDark = settings.dark, beforePrint = settings.twthesisPrint;
  let theme = typeof beforeTheme === 'string' ? beforeTheme.trim().toLowerCase() : '';
  theme = THEME_SETTING_ALIASES[theme] || theme;
  let dark = beforeDark === true;
  if (theme === 'night'){ theme = 'github'; dark = true; }
  if (theme === 'twthesis2'){ theme = 'twthesis'; settings.twthesisPrint = !!settings.twthesis2Print; }
  if (!THEME_SETTING_VALUES.includes(theme)) theme = 'github';
  settings.theme = theme;
  settings.dark = dark;
  return beforeTheme !== settings.theme || beforeDark !== settings.dark || beforePrint !== settings.twthesisPrint;
}
export function resolvedThemeDataset(){
  const twthesis = settings.theme === 'twthesis' || settings.theme === 'twthesis-en';
  const paper = settings.theme === 'paper' || twthesis || settings.theme === 'revtex';
  const customDark = settings.theme === 'blackout' || settings.theme === 'blackoutgame';
  return paper ? (settings.dark ? 'night' : 'github')
               : customDark ? settings.theme
               : (settings.dark ? 'night' : settings.theme);
}
export function themeTokensHealthy(){
  const css = getComputedStyle(document.documentElement);
  return ['--accent','--bg-desktop','--bg-editor','--text','--border','--quote-border']
    .every(name => css.getPropertyValue(name).trim() !== '');
}
export let themeRuntimeRepairing = false;
export function ensureThemeRuntime(reason='runtime'){
  const html = document.documentElement;
  const normalized = normalizeThemeSettings();
  const desired = resolvedThemeDataset();
  const before = html.dataset.theme || '';
  let repaired = normalized || before !== desired;
  if (before !== desired) html.dataset.theme = desired;
  let healthy = themeTokensHealthy();
  if (!healthy && !themeRuntimeRepairing){
    themeRuntimeRepairing = true;
    repaired = true;
    /* Chromium/Safari 偶爾會保留一個沒有 token 的舊 cascade。先真正移除 attribute，
       強制一次 style recalc，再套回同一個合法主題；若仍無 token，安全回 GitHub。 */
    html.removeAttribute('data-theme');
    void html.offsetWidth;
    html.dataset.theme = desired;
    healthy = themeTokensHealthy();
    if (!healthy){
      settings.theme = 'github'; settings.dark = false;
      html.dataset.theme = 'github';
      void html.offsetWidth;
      healthy = themeTokensHealthy();
    }
    themeRuntimeRepairing = false;
  }
  html.dataset.themeHealth = healthy ? 'ok' : 'failed';
  if (repaired) html.dataset.themeRepair = String(reason || 'runtime');
  else delete html.dataset.themeRepair;
  return {ok:healthy,repaired,normalized,theme:settings.theme,dark:!!settings.dark,dataset:html.dataset.theme};
}
/* CP160:縮排是輸出版型的設定；論文稿寫在自己的設定區塊，其他文件照這台電腦的偏好。固定物理長度 .5in 對應
   APA／MLA／Turabian 的 1.27cm；section-first-flush 只依標題結構取消首段縮排，
   不把 A4 分頁起首誤判成新章節。三個 inline 變數會隨 #editor 進入兩條 PDF 路徑。 */
export const THESIS_INDENT_EN = Object.freeze(['none','standard','section-first-flush']);
export function normalizeThesisIndentSettings(){
  const beforeZh = settings.thesisIndentZh;
  const beforeEn = settings.thesisIndentEn;
  settings.thesisIndentZh = beforeZh === 'none' ? 'none' : 'two-em';
  /* 接受早期測試名稱，讓外部備份不會因字串更名而失效。 */
  if (beforeEn === 'academic') settings.thesisIndentEn = 'standard';
  else if (beforeEn === 'latex' || beforeEn === 'koma') settings.thesisIndentEn = 'section-first-flush';
  else settings.thesisIndentEn = THESIS_INDENT_EN.includes(beforeEn) ? beforeEn : 'none';
  return beforeZh !== settings.thesisIndentZh || beforeEn !== settings.thesisIndentEn;
}
export function applyThesisIndentSettings(){
  normalizeThesisIndentSettings();
  /* 目前這份論文用文件自己的設定；另一種語言的版型用不到，照電腦的設定。 */
  const english = isTwThesisEnglishTheme(), own = isTwThesisTheme() ? thesisLayout(english).indent : null;
  const indentZh = own && !english ? own : settings.thesisIndentZh, indentEn = own && english ? own : settings.thesisIndentEn;
  const zh = indentZh === 'none' ? '0' : '2em';
  const enBody = indentEn === 'none' ? '0' : '.5in';
  const enHeading = indentEn === 'section-first-flush' ? '0' : enBody;
  editor.style.setProperty('--twthesis-zh-body-indent', zh);
  editor.style.setProperty('--twthesis-en-body-indent', enBody);
  editor.style.setProperty('--twthesis-en-heading-first-indent', enHeading);
  editor.dataset.thesisIndentZh = indentZh;
  editor.dataset.thesisIndentEn = indentEn;
}
/* 文件語言與介面語言分離：英文論文主題即使在中文 UI 也固定使用英文目錄／圖表標籤；
   中文論文主題仍保留既有行為，介面切成 English 時顯示英文系統標籤。 */
export const twthesisDocumentEnglish = () => isTwThesisEnglishTheme();
export const uid = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
export const escapeHtml = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;')
                         .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
