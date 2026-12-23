import { TT, activeFile, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  THEME_SETTING_VALUES,
  applyThesisIndentSettings,
  ensureThemeRuntime,
  normalizeThemeSettings,
  normalizeThesisIndentSettings,
  resolvedThemeDataset,
  themeTokensHealthy,
} from '../core/settings-rules.ts';
import { $, editor, isTwThesisTheme, settings, twthesisThemeFlavor } from '../core/state.ts';
import { thesisLayout, thesisVariant } from '../core/thesis-settings.ts';
import { serialize } from '../document/current-text.ts';
import { deactivate } from '../editor/block-lifecycle.ts';
import { decorateTwThesis } from '../editor/decorate-thesis.ts';
import { mountDoc } from '../editor/mount.ts';
import { reflow } from '../editor/offscreen.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { deferViewZoomSync, syncViewZoomGeometry } from '../layout/zoom.ts';
import { mdMetaThemeEligible } from '../markdown/inline-syntax.ts';
import { isRevtexTheme, normalizeRevtexSettings } from '../markdown/revtex/options.ts';
import { persist } from '../storage/workspace.ts';
import { changeThesisLayout } from '../thesis/document-layout.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { clearPaper } from '../thesis/page-flow.ts';
import { revtexApplyThemeProfile } from '../thesis/revtex/pages.ts';
import { applyFontZoom } from './font-size.ts';
import { ekdIcon } from './format-toolbar.ts';
import { applyUserFonts } from './preferences.ts';
import { renderSidebar } from './sidebar.ts';

/* CP14:主題(theme)與「黑暗模式」(dark)拆成兩個正交維度。
   settings.theme 為基底 github / sepia / paper;settings.dark 為獨立的日/夜開關
   (右上按鈕)。黑暗模式對 GitHub 與論文模式皆有效;night = github + dark(相容舊值)。
   論文模式暗色僅影響螢幕 —— 匯出 PDF 仍為白紙:buildPdfCSS 以 github 亮色調改寫,
   且 body.paper-dark 規則錨在 <body>、不會進入匯出複本(複本包在 .PRT div)。 */
export let THEME_SUN;   /* 1.2.7：與工具列同一套圖示（M33） */
export let THEME_MOON;
/* 臺灣論文的版型、字級、縮排、字型：文件有寫就照文件，沒有才照這台電腦（core/thesis-settings.ts）。 */
let layoutShown = '';
const layoutNow = () => (isTwThesisTheme() ? JSON.stringify([settings.theme, thesisLayout()]) : '');
function applyThesisLayout(){
  const variant = thesisVariant(), chinese = settings.theme === 'twthesis';
  document.body.classList.toggle('twthesis-digital-compact', chinese && variant === 'compact');
  document.body.classList.toggle('twthesis-digital-book', chinese && variant === 'book');
  document.body.classList.toggle('twthesis-print', variant === 'print');
  applyFontZoom();
  applyThesisIndentSettings();
  applyUserFonts();
  layoutShown = layoutNow();
}
/** 換了文件、復原、在原始碼裡改過設定：分頁之前先把畫面換成這份文件的版面。沒有變就什麼都不做。 */
export function syncThesisLayout(){
  if (!isTwThesisTheme() || layoutShown === layoutNow()) return;
  reflow(applyThesisLayout);
  Workbench.buildMenubar();
}
export function applyThemeBase(){
  const themeNormalized = normalizeThemeSettings();
  if (settings.twthesisDigitalStyle !== 'compact' && settings.twthesisDigitalStyle !== 'book') settings.twthesisDigitalStyle = 'book';
  const twthesisEn = settings.theme === 'twthesis-en';
  const twthesis = settings.theme === 'twthesis' || twthesisEn;
  const paper = settings.theme === 'paper' || twthesis || settings.theme === 'revtex';
  const dark = !!settings.dark;
  /* CP109:Blackout/Blackout Game 是純暗色主題,原檔無對應「日間版」——
     不可套用既有「settings.dark=true 一律轉 night」規則(那是為 github/sepia
     設計的相容行為),否則從選單選了 Blackout,只要 dark 開關殘留 true 就會
     整個被 night 蓋掉。 */
  const customDark = settings.theme === 'blackout' || settings.theme === 'blackoutgame';
  document.documentElement.dataset.theme = resolvedThemeDataset();
  document.body.classList.toggle('papermode', paper);
  document.body.classList.toggle('twthesis-thesis', twthesis);
  document.body.classList.toggle('twthesis-en-thesis', twthesisEn);
  document.body.classList.remove('twthesis2-thesis', 'twthesis2-print');
  /* 這張表只有臺灣論文用得到；一般文件開著它，每次增刪一段都會牽動全部段落（原因寫在 CSS 檔裡） */
  const captionGap = document.getElementById('thesis-caption-gap-css') as HTMLStyleElement | null;
  const captionGapMedia = twthesis ? 'all' : 'not all';
  if (captionGap && captionGap.media !== captionGapMedia) captionGap.media = captionGapMedia;
  document.body.classList.toggle('papernum', settings.paperNum !== false);
  document.body.classList.toggle('paper-dark', paper && dark);
  /* CP97:applyTheme 也可能由設定還原／測試直接呼叫；離開兩種 TW_THESIS 時立即還原
     zero-ink 與 appendix DOM 標記，不能把論文專用顯示狀態帶進 Paper／Markdown。 */
  if (!twthesis && typeof decorateTwThesis === 'function') decorateTwThesis();
  editor.contentEditable = paper ? 'false' : 'true';
  applyThesisLayout();
  syncViewZoomGeometry();
  const btn = $('#btn-theme');
  if (btn){ btn.innerHTML = dark ? THEME_SUN : THEME_MOON; btn.classList.toggle('on', dark); }
  if (paper){ deactivate(true); schedulePaginate(); }
  else clearPaper();
  const runtime = ensureThemeRuntime('applyTheme');
  runtime.repaired = runtime.repaired || themeNormalized;
  return runtime;
}
/* 由選單明確選主題:GitHub/Sepia = 亮;Night = GitHub 的暗;Paper 保留當前日夜 */
export function setThemeBase(name){
  if (typeof commitPaperEdit === 'function' && name !== 'paper') commitPaperEdit();
  const prev = settings.theme;
  const prevTwThesisFlavor = twthesisThemeFlavor(prev);
  if (name === 'night'){ settings.theme = 'github'; settings.dark = true; }
  else if (name === 'github'){ settings.theme = 'github'; settings.dark = false; }
  else if (name === 'moss' || name === 'sepia'){ settings.theme = 'moss'; settings.dark = false; }   // 1.2.7：苔灰取代羊皮紙
  else if (name === 'blackout'){ settings.theme = 'blackout'; }
  else if (name === 'blackoutgame'){ settings.theme = 'blackoutgame'; }
  else if (name === 'paper'){ settings.theme = 'paper'; }
  else if (name === 'twthesis'){ settings.theme = 'twthesis'; }
  else if (name === 'twthesis-en'){ settings.theme = 'twthesis-en'; }
  else if (name === 'twthesis2'){ settings.theme = 'twthesis'; settings.twthesisPrint = !!settings.twthesis2Print; } // legacy alias
  const nextTwThesisFlavor = twthesisThemeFlavor(settings.theme);
  const twthesisRenderChanged = prevTwThesisFlavor !== nextTwThesisFlavor;
  /* CP114(0.9.103.1 整合):跨越「一般 Markdown ↔ 任一論文分頁主題」時重掛,確保 md-il
     即時進退場(gate 只作用於新渲染,舊 DOM 需重建);TW_THESIS 轉換已由專用重掛處理,
     避免同一次切換重掛兩次。 */
  const metaChanged = settings.mdMetaPilot === true && mdMetaThemeEligible(prev) !== mdMetaThemeEligible(settings.theme);
  const apply = () => {
    Workbench.applyTheme();
    /* 中／英文 TW_THESIS 使用不同封面 renderer 與文件標籤；兩者互切必須重掛文件。
       同一語言的電子／紙本切換只改幾何，不重掛。 */
    if (twthesisRenderChanged){ mountDoc(serialize()); schedulePaginate(); }
    else if (metaChanged){
      const f = typeof activeFile === 'function' ? activeFile() : null;
      if (f && typeof mountDoc === 'function') mountDoc(f.content);
    }
  };
  if (twthesisRenderChanged || metaChanged) deferViewZoomSync(apply); else apply();
  /* CP118:主題切換可能改變大綱顯示來源（一般 raw 標題 ↔ TW_THESIS 清理後標題＋章節號）。
     正文重掛完成後立即重畫目前側欄；大綱已開啟時無需再切到「檔案」才看到新編號。 */
  renderSidebar();
  persist();
}
/* CP133:中文版 TW_THESIS 三版型。電子版 1=compact（0.9.113.1）；電子版 2=book
   （0.9.113.2）；紙本版=print。三者共用 renderer，切換只改設定／body class／分頁。 */
export function setTwThesisChineseVariant(mode){
  const m = mode === 'compact' ? 'compact' : (mode === 'print' ? 'print' : 'book');
  changeThesisLayout({ variant: m }, false);
  if (settings.theme !== 'twthesis'){ Workbench.setTheme('twthesis'); }
  else { Workbench.applyTheme(); persist(); }
  const msg = m === 'compact'
    ? TT('臺灣論文電子版 1：精簡版面（對稱邊距／中央頁碼／無頁首）','Taiwan Thesis Digital 1: compact layout (symmetric margins / centered folios / no running head)')
    : m === 'book'
      ? TT('臺灣論文電子版 2：書冊版面（對稱邊距／中央頁碼／章節頁首）','Taiwan Thesis Digital 2: book-style layout (symmetric margins / centered folios / running heads)')
      : TT('臺灣論文紙本版：雙面裝訂（鏡像邊距／外側頁碼／openright）','Taiwan Thesis Print: two-sided binding (mirrored margins / outer folios / openright)');
  toast(msg);
}
/* 舊 API 保留：false 依 0.9.113.2 相容語意指向電子版 2，true 指向紙本版。 */
export function setTwThesisVariant(printed){ return setTwThesisChineseVariant(printed ? 'print' : 'book'); }
export function setTwThesisEnglishVariant(printed){
  changeThesisLayout({ variant: printed ? 'print' : 'book' }, true);
  if (settings.theme !== 'twthesis-en'){ Workbench.setTheme('twthesis-en'); }
  else { Workbench.applyTheme(); persist(); }
  toast(printed ? TT('臺灣論文英文版紙本版：雙面書冊（鏡像邊距/外側頁碼/openright 空白插頁）','Taiwan Thesis (English) Print: two-sided book (mirrored margins / outer folios / openright blanks)')
                : TT('臺灣論文英文版電子版：對稱版面（置中頁碼）','Taiwan Thesis (English) Digital: symmetric layout (centered folios)'));
}
/* 右上按鈕:純粹的黑暗模式開關,不改變目前是 GitHub 還是論文模式 */
export function toggleDarkBase(){
  settings.dark = !settings.dark;
  Workbench.applyTheme();
  persist();
}
/* 重新套用(還原備份 / 啟動):保留 settings.dark,並相容舊的 theme='night' */
export function applyThemeFromSettingsBase(){
  const migrated = normalizeThemeSettings();
  const indentNormalized = normalizeThesisIndentSettings();
  const runtime: any = Workbench.applyTheme();
  if (migrated) Workbench.buildMenubar();
  return migrated || indentNormalized || !!runtime.repaired;
}
export let themeRuntimeRAF = 0;
export function scheduleThemeRuntimeValidation(reason='startup'){
  if (themeRuntimeRAF) cancelAnimationFrame(themeRuntimeRAF);
  themeRuntimeRAF = requestAnimationFrame(() => requestAnimationFrame(() => {
    themeRuntimeRAF = 0;
    const result = ensureThemeRuntime(reason);
    if (result.repaired && typeof persist === 'function') persist();
  }));
}

export function applyThemeLayer1(){
  normalizeRevtexSettings();const baseResult=applyThemeBase();revtexApplyThemeProfile();
  if(isRevtexTheme()){editor.contentEditable='false';deactivate(true);schedulePaginate();}
  return baseResult;
}

export function setThemeLayer1(name){
  if(name!=='revtex'){
    const wasRevtex=isRevtexTheme(),raw=wasRevtex?serialize():'';
    if(!wasRevtex)return setThemeBase(name);
    return deferViewZoomSync(()=>{const result=setThemeBase(name);mountDoc(raw);schedulePaginate();return result;});
  }
  if(typeof commitPaperEdit==='function')commitPaperEdit();
  const changed=settings.theme!=='revtex';settings.theme='revtex';
  if(changed)deferViewZoomSync(()=>{Workbench.applyTheme();mountDoc(serialize());});else Workbench.applyTheme();
  renderSidebar();persist();Workbench.buildMenubar();
}

export function applyThemeFromSettingsLayer1(){
  const normalized=normalizeRevtexSettings();const base=applyThemeFromSettingsBase();revtexApplyThemeProfile();return base||normalized;
}

/* 選取底色寫在 html 上靠繼承傳下去（Chrome 131 起）。量量看 <body> 有沒有拿到同一個顏色；
   沒有就啟用逐一套用的版本，外觀相同、只是比較慢。 */
function ensureHighlightInheritance(){
  const fallback = document.getElementById('highlight-fallback-css') as HTMLStyleElement | null;
  if (!fallback) return;
  const own = getComputedStyle(document.documentElement).backgroundColor;
  const color = (el) => getComputedStyle(el, '::selection').backgroundColor;
  const root = color(document.documentElement);
  if (root === own || color(document.body) !== root) fallback.media = 'all';
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
requestAnimationFrame(ensureHighlightInheritance);
THEME_SUN = ekdIcon('sun');
THEME_MOON = ekdIcon('moon');
window.__CP162R3_THEME_STARTUP__=Object.freeze({
  checkpoint:'CP162R3',version:'1.0.9.1',build:'CP162R3-THEME-STARTUP-SELF-HEAL',
  policy:'validated-persisted-theme-runtime-token-self-heal-ui-only',
  allowed:THEME_SETTING_VALUES.slice(),normalize:normalizeThemeSettings,resolved:resolvedThemeDataset,
  healthy:themeTokensHealthy,ensure:ensureThemeRuntime,schedule:scheduleThemeRuntimeValidation
});
}
