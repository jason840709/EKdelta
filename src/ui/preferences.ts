import { TT, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { Workbench } from '../core/services/workbench.ts';
import {
  applyThesisIndentSettings,
  escapeHtml,
  normalizeThesisIndentSettings,
} from '../core/settings-rules.ts';
import {
  USER_FONT_SLOTS,
  cleanFontSetting,
  cleanImageLinkPrefix,
  cleanImageSubfolder,
  emptyUserFonts,
  hasCustomTwThesisLogo,
  normalizeTwThesisLogoChoice,
  normalizeTwThesisLogoScale,
  normalizeUserFonts,
} from '../core/settings-schema.ts';
import { $, editor, isTwThesisEnglishTheme, isTwThesisTheme, settings } from '../core/state.ts';
import { type ThesisLayout, computerLayout, isThesisDocument, thesisLayout, userFonts } from '../core/thesis-settings.ts';
import { linkFolder, unlinkFolder } from '../documents/linked-folder.ts';
import { reflow } from '../editor/offscreen.ts';
import { imgDirHandle } from '../images/image-state.ts';
import { imageLinkJoin, pickImgDir, storageImageLogicalPath } from '../images/insert.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import {
  NSYSU_LOGO_ENGLISH,
  NSYSU_LOGO_TW_THESIS2,
  twthesisSelectedLogoSrc,
} from '../markdown/thesis-title-page.ts';
import { srcRenderDecorations, srcSyncMirrorGeometry, srcTrackLayout } from '../source/mirror.ts';
import { dirHandle, persist } from '../storage/workspace.ts';
import { changeComputerLayout, changeThesisLayout } from '../thesis/document-layout.ts';
import { showToolbarCustomizer } from './format-toolbar.ts';
import { olRenderList } from './outline.ts';
import { applyTwThesisLogoScale } from './thesis-logo.ts';
import { hideModal, showModal } from '../widgets/modal.ts';

/* ----- 偏好設定 ----- */
/* ============================================================
   CP134(0.9.114)— 九槽位、多語系／字集路由的自訂字體
   ・一般 Markdown：Latin／中文；A4 Paper：Latin／中文；
     TW_THESIS 中文版：Latin／中文；TW_THESIS English：Latin／中文 fallback；程式碼：mono。
   ・舊 CP27 settings.userFonts{body,paper,twthesis,mono} 於載入時自動遷移；
     twthesis 舊值同時進中、英文 Latin 槽，維持舊版「兩主題一起套用」的行為。
   ・Latin 與 CJK 透過動態 @font-face + unicode-range 各自路由，即使中文
     字體本身含 Latin glyph，也不會吃掉使用者另設的英文字體。
   ・CSS 變數仍 inline 掛在 #editor，PDF clone 可完整繼承；動態路由樣式
     由 buildPdfCSS() 額外注入，螢幕與向量 PDF 共用同一條字體鏈。
   ============================================================ */
export const USER_FONT_DEFAULTS = Object.freeze({
  body:'-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Helvetica Neue", "Open Sans", sans-serif',
  paper:'"Times New Roman","Georgia","Songti TC","Songti SC","Noto Serif TC","Noto Serif CJK TC","Source Han Serif TC","Source Han Serif TW","STSong","Apple LiSung","LiSong Pro","PMingLiU","MingLiU","SimSun",serif',
  twthesisZh:'"EKdelta Book","Palatino Linotype","Book Antiqua","Palatino","URW Palladio L","TeX Gyre Pagella","P052","Tinos","Times New Roman","Times","DFKai-SB","標楷體","TW-Kai","BiauKai","Kaiti TC","Kaiti SC","STKaiti","KaiTi","AR PL UKai TW","AR PL KaitiM Big5","Noto Serif TC","Noto Serif CJK TC","Source Han Serif TC","Source Han Serif TW","Songti TC","PMingLiU","MingLiU",serif',
  twthesisEn:'"TW_THESIS Pagella Embedded","TW_THESIS Pagella Local","Palatino Linotype","Book Antiqua","Palatino","URW Palladio L","TeX Gyre Pagella","P052","Tinos","Times New Roman","Times","Songti TC","Songti SC","Noto Serif TC","Noto Serif CJK TC","Source Han Serif TC","Source Han Serif TW","STSong","Apple LiSung","LiSong Pro","PMingLiU","MingLiU","SimSun",serif',
  mono:'"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", "PingFang TC", "Microsoft JhengHei", monospace',
});
export const USER_FONT_RANGES = Object.freeze({
  latin:'U+0000-024F,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-214F,U+2150-218F,U+2190-22FF,U+FB00-FB06',
  cjk:'U+2E80-2FFF,U+3000-303F,U+3040-30FF,U+3100-312F,U+31A0-31EF,U+3200-32FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FF00-FFEF,U+20000-2FA1F',
});
export const USER_FONT_TARGETS = Object.freeze({
  body: { cssVar:'--font-body',  keys:['bodyLatin','bodyCjk'],   def:USER_FONT_DEFAULTS.body },
  paper:{ cssVar:'--paper-font', keys:['paperLatin','paperCjk'], def:USER_FONT_DEFAULTS.paper },
  twthesisZh:{ cssVar:'--twthesis-font',   keys:['twthesisZhLatin','twthesisZhCjk'], def:USER_FONT_DEFAULTS.twthesisZh },
  twthesisEn:{ cssVar:'--twthesis-font',   keys:['twthesisEnLatin','twthesisEnCjk'], def:USER_FONT_DEFAULTS.twthesisEn },
  mono: { cssVar:'--font-mono',  keys:['mono'],                  def:USER_FONT_DEFAULTS.mono },
});
export function userFontSlot(key){ return USER_FONT_SLOTS.find(s => s.key === key) || null; }
export function cssFontName(n){
  n = String(n || '').trim().replace(/["']/g, '');
  return /[^A-Za-z0-9\-]/.test(n) ? '"' + n + '"' : n;
}
export function cssFontString(n){
  return '"' + String(n || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
export function ensureUserFontRoutingStyle(){
  let style = document.getElementById('user-font-routing');
  if (!style){ style = document.createElement('style'); style.id = 'user-font-routing'; document.head.appendChild(style); }
  const uf = userFonts();
  const rules = [];
  for (const slot of USER_FONT_SLOTS){
    const value = cleanFontSetting(uf[slot.key]);
    if (!value) continue;
    const range = slot.script === 'mono' ? '' : 'unicode-range:' + USER_FONT_RANGES[slot.script] + ';';
    rules.push('@font-face{font-family:' + cssFontString(slot.alias) + ';src:local(' + cssFontString(value) + ');' +
      'font-style:normal;font-weight:100 900;font-display:swap;' + range + '}');
  }
  /* 內容沒變就不寫回：改寫任何一張 <style>，瀏覽器都要重新檢查整份文件受不受影響 */
  const css = rules.join('\n');
  if (style.textContent !== css) style.textContent = css;
  return style;
}
export function userFontTargetStack(target){
  const uf = userFonts(), cfg = USER_FONT_TARGETS[target];
  const aliases = cfg.keys.filter(k => cleanFontSetting(uf[k])).map(k => cssFontString(userFontSlot(k).alias));
  return aliases.length ? aliases.join(', ') + ', ' + cfg.def : '';
}
/* 冪等；applyTheme / 啟動 / 還原備份 / 偏好設定變更都會呼叫。 */
export function applyUserFonts(){
  normalizeUserFonts();
  ensureUserFontRoutingStyle();
  for (const target of ['body','paper','mono']){
    const cfg = USER_FONT_TARGETS[target], stack = userFontTargetStack(target);
    if (stack) editor.style.setProperty(cfg.cssVar, stack); else editor.style.removeProperty(cfg.cssVar);
  }
  const twthesisTarget = isTwThesisEnglishTheme() ? 'twthesisEn' : 'twthesisZh';
  const twthesisStack = userFontTargetStack(twthesisTarget);
  if (twthesisStack){
    editor.style.setProperty('--twthesis-font', twthesisStack);
    document.body.style.setProperty('--twthesis-font', twthesisStack);   /* 紙張背景頁碼／running head 亦即時同步 */
  } else {
    editor.style.removeProperty('--twthesis-font');
    document.body.style.removeProperty('--twthesis-font');
  }
  /* 1.1.7.5：Source Mode 的真輸入層、可見鏡像與行號 gutter 必須
     從同一個幾何擁有者繼承 --font-mono。只把字體掛在透明 textarea，會讓
     長行在不同 glyph advance 下累積 soft-wrap 高度差。 */
  const sourceFontOwner = document.getElementById('src-shell');
  const sourceView = document.getElementById('srcview');
  const sourceMirror = document.getElementById('src-highlight');
  const monoStack = userFontTargetStack('mono');
  if (sourceFontOwner){
    if (monoStack) sourceFontOwner.style.setProperty('--font-mono', monoStack);
    else sourceFontOwner.style.removeProperty('--font-mono');
    sourceView?.style.removeProperty('--font-mono');
    sourceMirror?.style.removeProperty('--font-mono');
  } else {
    /* 防禦性 fallback：未來 DOM 改名時仍不允許 input 與 mirror 字體分叉。 */
    for (const el of [sourceView, sourceMirror]){
      if (!el) continue;
      if (monoStack) el.style.setProperty('--font-mono', monoStack);
      else el.style.removeProperty('--font-mono');
    }
  }
  if (settings.srcmode && sourceView && sourceMirror){
    srcRenderDecorations();
    if (typeof srcTrackLayout === 'function') srcTrackLayout(180);
    else if (typeof srcSyncMirrorGeometry === 'function') srcSyncMirrorGeometry(true);
    if (document.fonts?.ready?.then){
      document.fonts.ready.then(() => {
        if (!settings.srcmode || !sourceView.isConnected || !sourceMirror.isConnected) return;
        srcRenderDecorations();
        if (typeof srcTrackLayout === 'function') srcTrackLayout(96);
        else if (typeof srcSyncMirrorGeometry === 'function') srcSyncMirrorGeometry(true);
      }).catch(() => {});
    }
  }
}
/* 常見字體偵測:canvas 量測寬度,與三個 generic fallback 任一不同即視為已安裝 */
export const FONT_CANDIDATES = [
  'Arial','Arial Narrow','Helvetica','Helvetica Neue','Verdana','Tahoma','Trebuchet MS','Segoe UI',
  'Calibri','Cambria','Candara','Constantia','Corbel','Georgia','Times New Roman','Times',
  'Palatino','Palatino Linotype','Book Antiqua','Garamond','Baskerville','Didot','Optima','Futura',
  'Avenir','Avenir Next','Gill Sans','Rockwell','American Typewriter','Charter','Inter','Roboto',
  'Open Sans','Lato','Montserrat','Source Sans Pro','Noto Sans','Noto Serif','Comic Sans MS','Impact',
  'Courier New','Courier','Menlo','Monaco','Consolas','SF Mono','Cascadia Code','Fira Code',
  'Source Code Pro','Roboto Mono','Ubuntu Mono','IBM Plex Mono',
  'PingFang TC','PingFang SC','Heiti TC','Songti TC','Songti SC','Kaiti TC','BiauKai','DFKai-SB',
  'Microsoft JhengHei','Microsoft YaHei','MingLiU','PMingLiU','SimSun','SimHei','KaiTi','FangSong',
  'STHeiti','STKaiti','STSong','STFangsong','Apple LiGothic','Apple LiSung','LiHei Pro','LiSong Pro',
  'Hiragino Sans','Hiragino Mincho ProN','Hiragino Sans GB','Yu Gothic','Yu Mincho','Meiryo',
  'Noto Sans TC','Source Han Sans TC','Source Han Serif TC',
  '標楷體', 'Noto Serif TC', 'Noto Serif CJK TC', 'Source Han Serif TW', 'AR PL UKai TW', 'AR PL KaitiM Big5',
];
export let _fontListCache = null;
/* 測 80 多種字體要 0.3 秒，所以做成可以分段：每次測一種，測到哪裡記在 fontProbe。
   結果只取決於這台電腦裝了什麼字體，測完存在 _fontListCache，整個工作階段不變。 */
let fontProbe = null;
function probeNextFont(){
  const S = 'mmmmMMwwil10O永體測試字あア한';
  const bases = ['monospace', 'serif', 'sans-serif'];
  if (!fontProbe){
    const cx = document.createElement('canvas').getContext('2d'), bw = {};
    for (const b of bases){ cx.font = '72px ' + b; bw[b] = cx.measureText(S).width; }
    fontProbe = { cx, bw, next: 0, ok: [] };
  }
  const embedded = ['JetBrains Mono', 'TW_THESIS Pagella Embedded', 'TW_THESIS Pagella Local', 'TW_THESIS Euler Embedded'];   /* CP134:內嵌論文字體亦列於清單頂 */
  const { cx, bw } = fontProbe, f = FONT_CANDIDATES[fontProbe.next++];
  if (!embedded.includes(f) && bases.some(b => { cx.font = '72px "' + f + '", ' + b; return Math.abs(cx.measureText(S).width - bw[b]) > 0.6; })) fontProbe.ok.push(f);
  if (fontProbe.next < FONT_CANDIDATES.length) return;
  _fontListCache = embedded.concat(fontProbe.ok); fontProbe = null;
}
export function availableFontList(){
  while (!_fontListCache) probeNextFont();
  return _fontListCache;
}

/* ----- CP26(0.9.15):TW_THESIS 封面校徽自訂 ----- */
export function applyTwThesisLogo(){
  normalizeTwThesisLogoChoice();
  const src = twthesisSelectedLogoSrc();
  document.querySelectorAll('img.twthesis-tp-logo,img.twthesis2-logo,img.twthesis-en-logo').forEach(im => {
    ((im as HTMLElement) as any).src = src;
    (im as HTMLElement).dataset.logoChoice = settings.twthesisLogoChoice;
  });
  applyTwThesisLogoScale();                    /* 標誌來源與視覺比例共用同一刷新入口 */
}
export function importTwThesisLogo(file, done){
  if (!file || !/^image\//.test(file.type)){ toast(TT('請選擇圖片檔（JPG / PNG）','Please choose an image file (JPG / PNG)')); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const url = String(reader.result);
    const finish = (dataUrl) => {
      if (dataUrl.length > 4 * 1024 * 1024){ toast(TT('圖片過大，無法儲存（請先縮小圖片）','Image too large to store — please shrink it first')); return; }
      settings.twthesisLogo = dataUrl;
      settings.twthesisLogoChoice = 'custom';
      applyTwThesisLogo(); persist();
      if (done) done();
      toast(TT('已更換封面校徽','Cover crest updated'));
    };
    if (file.type === 'image/svg+xml'){ finish(url); return; }   /* SVG 直接內嵌,不經畫布 */
    const img = new Image();
    img.onload = () => {
      const MAXW = 800;                      /* >300KB 或寬 >800px → 縮至寬 800、重編碼 PNG(保留透明度) */
      if (url.length <= 300 * 1024 && img.naturalWidth <= MAXW){ finish(url); return; }
      const scale = Math.min(1, MAXW / (img.naturalWidth || MAXW));
      const w = Math.max(1, Math.round((img.naturalWidth  || MAXW) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || MAXW) * scale));
      try {
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        finish(cv.toDataURL('image/png'));
      } catch(_){ finish(url); }             /* 畫布失敗(如特殊 SVG)→ 退回原圖 */
    };
    img.onerror = () => toast(TT('無法讀取圖片','Could not read the image'));
    img.src = url;
  };
  reader.readAsDataURL(file);
}

export function texGlobal(k){
  try { const D = Journal.registry.revtexDocumentSettings; if (D && D.persistentGlobalValues) { const v = D.persistentGlobalValues(); if (k in v) return v[k]; } } catch(_){}
  return settings[k];
}
export function showPrefsBase(){
  /* 1.2.7 重新設計（M32，Jason 11-08：設定介面像另一套軟體、項目多到不知道該設定什麼）。
     原則：只放「設定一次、之後很少再動」的偏好；隨手切換的檢視狀態（焦點模式、打字機模式、
     頁面縮放、顯示工具列）留在「顯示」選單，國際期刊的版面留在國際論文左半邊右上角的「版面設定」
     （改了立刻重新編譯，看得到真的 PDF）。外觀與主介面同一套：左邊是外框色的分類，右邊是紙面，
     一列一個設定、細線分段，不用卡片、圖示方框與徽章；說明只在需要時寫一行。 */
  normalizeUserFonts();
  normalizeThesisIndentSettings();
  /* 1.2.8（M37，Jason 11-08：國際論文的設定在偏好設定裡保留和導流很重要）：論文拆成「臺灣論文」「國際論文」兩頁。 */
  const PAGES = ['general', 'images', 'fonts', 'thesis', 'intl'];
  const LEGACY_TAB = { global: 'general', revtex: 'intl' };
  const activeTab = PAGES.includes(settings.prefsTab) ? settings.prefsTab : (LEGACY_TAB[settings.prefsTab] || 'general');
  const m = settings.imgMode || 'folder';
  /* 正在看的這份論文，設定寫在它自己的檔案裡；另一種語言的論文、其他文件，看到與改到的是這台電腦的設定。 */
  const mine = (english: boolean) => isTwThesisTheme() && isTwThesisEnglishTheme() === english && isThesisDocument();
  const layoutOf = (english: boolean) => (mine(english) ? thesisLayout(english) : computerLayout(english));
  const setLayout = (english: boolean, change: Partial<ThesisLayout>) => (mine(english) ? changeThesisLayout : changeComputerLayout)(change, english);
  const zh = layoutOf(false), en = layoutOf(true), here = mine(true) ? en : zh, inFile = mine(false) || mine(true);
  const uf = userFonts();
  const note = t => t ? `<span class="ekp-note">${t}</span>` : '';
  const row = (label, hint, ctl, forId?) => `<div class="ekp-row"><div class="ekp-label">${forId ? `<label for="${forId}">${label}</label>` : `<span>${label}</span>`}${note(hint)}</div><div class="ekp-ctl">${ctl}</div></div>`;
  const sw = (id, label, hint, on) => `<label class="ekp-row ekp-switch" for="${id}"><span class="ekp-label"><span>${label}</span>${note(hint)}</span><span class="ekp-ctl"><input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''}></span></label>`;
  const seg = (name, opts, val, label) => `<div class="ekp-seg" role="radiogroup" aria-label="${label}">${opts.map(([v, t]) => `<button class="ekp-seg-btn" type="button" role="radio" data-seg="${name}" data-value="${v}" aria-checked="${v === val ? 'true' : 'false'}">${t}</button>`).join('')}</div>`;
  const font = (key, label, sample) => `<div class="ekp-row ekp-font"><div class="ekp-label"><label for="pf-font-${key}">${label}</label><span class="ekp-sample" data-fprev="${key}">${sample}</span></div><div class="ekp-ctl"><input class="ekp-input" id="pf-font-${key}" type="text" list="pf-fontlist" data-fslot="${key}" value="${escapeHtml(uf[key] || '')}" placeholder="${TT('內建字體','Built-in font')}" spellcheck="false" autocomplete="off"><button class="ekp-link" type="button" data-freset="${key}" ${uf[key] ? '' : 'hidden'}>${TT('清除','Clear')}</button></div></div>`;
  const logoOpt = (choice, thumb, name) => `<button class="ekp-logo" type="button" role="radio" data-logo-choice="${choice}" aria-checked="${settings.twthesisLogoChoice === choice ? 'true' : 'false'}"><span class="ekp-logo-thumb"${choice === 'custom' ? ' id="pf-logo-custom-thumb"' : ''}>${thumb}</span><span class="ekp-logo-name">${name}</span></button>`;
  const customThumb = () => hasCustomTwThesisLogo() ? `<img src="${escapeHtml(settings.twthesisLogo)}" alt="">` : `<span class="ekp-logo-add" aria-hidden="true">＋</span>`;

  showModal(`<div class="ekp">
    <nav class="ekp-nav" aria-label="${TT('偏好設定分類','Preference categories')}">
      <h2 id="prefs-title" class="ekp-title">${TT('偏好設定','Preferences')}</h2>
      <div class="ekp-tabs" role="tablist" aria-orientation="vertical">
        <button class="prefs-tab" type="button" role="tab" data-prefs-tab="general">${TT('一般','General')}</button>
        <button class="prefs-tab" type="button" role="tab" data-prefs-tab="images">${TT('圖片','Images')}</button>
        <button class="prefs-tab" type="button" role="tab" data-prefs-tab="fonts">${TT('字體','Fonts')}</button>
        <button class="prefs-tab" type="button" role="tab" data-prefs-tab="thesis">${TT('臺灣論文','Taiwan thesis')}</button>
        <button class="prefs-tab" type="button" role="tab" data-prefs-tab="intl">${TT('國際論文','International papers')}</button>
      </div>
    </nav>
    <div class="ekp-body">
      <section class="ekp-page" role="tabpanel" data-prefs-page="general">
        <h3 class="ekp-h">${TT('一般','General')}</h3>
        ${row(TT('介面語言','Language'), '', seg('lang', [['zh', '繁體中文'], ['en', 'English']], settings.lang === 'en' ? 'en' : 'zh', TT('介面語言','Language')))}
        ${row(TT('格式工具列','Format toolbar'), TT('選擇格式工具列上要放哪些按鈕。','Choose which buttons the format toolbar shows.'), `<button class="ekp-btn" id="pf-toolbar-custom" type="button">${TT('自訂…','Customize…')}</button>`)}
        <div class="ekp-group-h">${TT('匯出 LaTeX（.tex）','LaTeX export (.tex)')}</div>
        ${sw('pf-booktabs', TT('表格用 booktabs 三線表','booktabs rules in tables'), TT('也用於「複製為 LaTeX」；國際論文在「版面設定」另外設定。','Also used by Copy as LaTeX; international papers set this in Layout settings.'), !!texGlobal('texBooktabs'))}
        ${sw('pf-listings', TT('程式碼用 listings','listings for code'), '', !!texGlobal('texListings'))}
        <details class="ekp-adv" id="ekp-md-compat"><summary>${TT('進階：Markdown 語法','Advanced: Markdown syntax')}</summary><div class="ekp-adv-body"></div></details>
        <p class="ekp-foot">${TT('焦點模式、打字機模式、頁面縮放與顯示或隱藏工具列，在「顯示」選單。','Focus mode, typewriter mode, page zoom and showing the toolbar are in the View menu.')}</p>
      </section>

      <section class="ekp-page" role="tabpanel" data-prefs-page="images" hidden>
        <h3 class="ekp-h">${TT('圖片','Images')}</h3>
        <p class="ekp-lead">${TT('貼上或拖進文件的圖片要存在哪裡。','Where pasted or dropped images are stored.')}</p>
        <div class="ekp-choices" role="radiogroup" aria-label="${TT('圖片存放位置','Image storage')}">
          <label class="ekp-choice"><input type="radio" name="pf-img" value="folder" ${m === 'folder' ? 'checked' : ''}>
            <span class="ekp-choice-body"><span class="ekp-choice-title">${TT('專案資料夾裡的子資料夾','A subfolder of the project folder')}</span>
              <span class="ekp-note">${TT('圖片存成檔案，文件裡寫相對路徑。要交出原始檔時選這個。','Images are saved as files and linked with relative paths. Best when you hand in source files.')}</span>
              <span class="ekp-choice-more">
                <span class="ekp-inline"><button class="ekp-btn" id="pf-base-link" type="button"></button><span class="ekp-status" id="pf-base-state"></span><button class="ekp-link" id="pf-base-unlink" type="button">${TT('中斷連結','Unlink')}</button></span>
                <span class="ekp-inline"><span class="ekp-mini">${TT('子資料夾','Subfolder')}</span><input class="ekp-input ekp-input-s" id="pf-sub" aria-label="${TT('圖片子資料夾','Image subfolder')}" type="text" value="${escapeHtml(settings.imgSub || 'image')}" spellcheck="false"><span class="ekp-note" id="pf-base-md"></span></span>
              </span></span></label>
          <label class="ekp-choice"><input type="radio" name="pf-img" value="picked" ${m === 'picked' ? 'checked' : ''}>
            <span class="ekp-choice-body"><span class="ekp-choice-title">${TT('另外指定的資料夾','A folder you choose')}</span>
              <span class="ekp-note">${TT('圖片存到你選的資料夾，可以在專案外面。','Images go to a folder you pick, which may be outside the project.')}</span>
              <span class="ekp-choice-more">
                <span class="ekp-inline"><button class="ekp-btn" id="pf-pick" type="button"></button><span class="ekp-status" id="pf-pickname"></span></span>
                <span class="ekp-inline"><span class="ekp-mini">${TT('文件裡的路徑前綴','Link prefix')}</span><input class="ekp-input" id="pf-picked-link" aria-label="${TT('文件裡的路徑前綴','Link prefix')}" type="text" value="${escapeHtml(settings.imgPickedLink || '')}" placeholder="${TT('留空自動推算，例如 ../images','Blank = automatic, e.g. ../images')}" spellcheck="false"><span class="ekp-note" id="pf-picked-preview"></span></span>
              </span></span></label>
          <label class="ekp-choice"><input type="radio" name="pf-img" value="embed" ${m === 'embed' ? 'checked' : ''}>
            <span class="ekp-choice-body"><span class="ekp-choice-title">${TT('直接存在文件裡','Inside the document')}</span>
              <span class="ekp-note">${TT('不產生圖片檔，最省事；文件會變大。','No image files, nothing to set up; the document gets larger.')}</span></span></label>
        </div>
        <p class="ekp-foot">${TT('還沒選好資料夾時，圖片先存在文件裡。','Until a folder is chosen, images are stored inside the document.')}</p>
      </section>

      <section class="ekp-page" role="tabpanel" data-prefs-page="fonts" hidden>
        <h3 class="ekp-h">${TT('字體','Fonts')}</h3>
        <p class="ekp-lead">${TT('留空就用內建字體。中文字與英文字母、數字分開套用。','Leave blank to use the built-in fonts. Chinese and Latin characters are set separately.')}</p>
        <div class="ekp-group-h">${TT('一般文件','Documents')}</div>
        ${font('bodyCjk', TT('中文','Chinese'), '中文排版與閱讀 123')}
        ${font('bodyLatin', TT('英文與數字','Latin and digits'), 'The quick brown fox 123')}
        ${font('mono', TT('程式碼','Code'), 'const value = 123;')}
        <details class="ekp-adv"><summary>${TT('論文模式、臺灣論文的字體','Fonts for paper mode and Taiwan thesis')}</summary><div class="ekp-adv-body">
          <div class="ekp-group-h">${TT('論文模式（A4）','Paper mode (A4)')}</div>
          ${font('paperCjk', TT('中文','Chinese'), '研究方法與結果')}
          ${font('paperLatin', TT('英文與數字','Latin and digits'), 'Research Methods 2026')}
          <div class="ekp-group-h">${TT('臺灣論文中文版','Taiwan thesis, Chinese')}</div>
          ${font('twthesisZhCjk', TT('中文','Chinese'), '國立中山大學 碩士論文')}
          ${font('twthesisZhLatin', TT('英文與數字','Latin and digits'), 'Fig. 2.1 Results')}
          <div class="ekp-group-h">${TT('臺灣論文英文版','Taiwan thesis, English')}</div>
          ${font('twthesisEnLatin', TT('英文與數字','Latin and digits'), 'Master’s Thesis 2026')}
          ${font('twthesisEnCjk', TT('中文（摘要、姓名）','Chinese (abstract, names)'), '中文摘要 王小明')}
        </div></details>
        <datalist id="pf-fontlist"></datalist>
        <div class="ekp-inline ekp-actions"><button class="ekp-link" id="pf-f-sys" type="button">${TT('列出這台電腦的字體','List this computer’s fonts')}</button><button class="ekp-link" id="pf-f-rst" type="button">${TT('全部恢復內建字體','Reset all to built-in')}</button></div>
      </section>

      <section class="ekp-page" role="tabpanel" data-prefs-page="thesis" hidden>
        <h3 class="ekp-h">${TT('臺灣論文','Taiwan thesis')}</h3>
        <p class="ekp-lead">${inFile ? TT('版型、字級、字型、縮排與跨頁會寫進目前這份論文，換一台電腦打開也一樣。','Layout, size, fonts, indents and page breaks are saved in this thesis, so it looks the same on any computer.') : TT('這裡是這台電腦的設定。論文檔案裡寫了自己的設定時，以檔案為準。','These are this computer’s settings. A thesis with its own settings uses those instead.')}</p>
        <div class="ekp-group-h">${TT('輸出版本','Output')}</div>
        ${row(TT('中文版','Chinese'), TT('精簡沒有頁首，書冊有章節頁首；紙本是鏡像邊距、頁碼在外側。',"Compact omits running heads; book adds chapter heads; print mirrors margins with outer page numbers."), seg('twzh', [['compact', TT('電子版・精簡','Digital, compact')], ['book', TT('電子版・書冊','Digital, book')], ['print', TT('紙本雙面','Print')]], zh.variant, TT('中文版輸出版本','Chinese output')))}
        ${row(TT('英文版','English'), '', seg('twen', [['digital', TT('電子版','Digital')], ['print', TT('紙本雙面','Print')]], en.variant === 'print' ? 'print' : 'digital', TT('英文版輸出版本','English output')))}
        <div class="ekp-group-h">${TT('版面（也用於論文模式）','Layout (also used in paper mode)')}</div>
        ${sw('pf-pnum', TT('自動編號章節、圖、表','Number sections, figures and tables'), TT('編號只出現在畫面與 PDF，不寫進原文。原文已經自己編號時才關掉。','Numbers appear on screen and in the PDF only. Turn off if your text already has numbers.'), settings.paperNum !== false)}
        ${sw('pf-fillpage', TT('段落可以跨頁','Let paragraphs continue across pages'), TT('關掉時，放不下的段落整段移到下一頁。','When off, a paragraph that does not fit moves to the next page.'), isTwThesisTheme() ? here.split : !!settings.paperFillPages)}
        <div class="ekp-group-h">${TT('封面校徽','Cover logo')}</div>
        <div class="ekp-logos" role="radiogroup" aria-label="${TT('封面校徽','Cover logo')}">
          ${logoOpt('seal', `<img src="${escapeHtml(NSYSU_LOGO_TW_THESIS2)}" alt="">`, TT('黑白圓形校徽','Black-and-white seal'))}
          ${logoOpt('brand', `<img src="${escapeHtml(NSYSU_LOGO_ENGLISH)}" alt="">`, TT('藍綠山海標誌','Blue-green emblem'))}
          ${logoOpt('custom', customThumb(), TT('自訂圖片','Your own image'))}
        </div>
        <div class="ekp-inline ekp-custom-actions" id="pf-logo-custom-actions"><button class="ekp-link" id="pf-logo-up" type="button">${TT('更換圖片…','Replace image…')}</button><button class="ekp-link" id="pf-logo-rst" type="button">${TT('移除自訂圖片','Remove image')}</button></div>
        ${row(TT('校徽大小','Logo size'), '', `<input class="ekp-range" id="pf-logo-scale" type="range" min="60" max="140" step="5" value="${settings.twthesisLogoScale}" aria-label="${TT('校徽大小','Logo size')}"><output class="ekp-value" id="pf-logo-scale-out" for="pf-logo-scale">${settings.twthesisLogoScale}%</output><button class="ekp-link" id="pf-logo-scale-rst" type="button">${TT('恢復','Reset')}</button>`)}
        <div class="ekp-group-h">${TT('正文縮排','Paragraph indent')}</div>
        ${row(TT('中文版','Chinese'), '', `<select class="ekp-select" id="pf-indent-zh"><option value="two-em" ${zh.indent !== 'none' ? 'selected' : ''}>${TT('首行縮排兩字','Indent two characters')}</option><option value="none" ${zh.indent === 'none' ? 'selected' : ''}>${TT('不縮排','No indent')}</option></select>`, 'pf-indent-zh')}
        ${row(TT('英文版','English'), '', `<select class="ekp-select" id="pf-indent-en"><option value="none" ${en.indent === 'none' ? 'selected' : ''}>${TT('不縮排','No indent')}</option><option value="standard" ${en.indent === 'standard' ? 'selected' : ''}>${TT('每段首行縮 0.5 in','Every paragraph 0.5 in')}</option><option value="section-first-flush" ${en.indent === 'section-first-flush' ? 'selected' : ''}>${TT('標題後第一段不縮，其餘 0.5 in','0.5 in except after a heading')}</option></select>`, 'pf-indent-en')}
        <p class="ekp-foot">${TT('封面、審定書、關鍵字與目錄，用格式列右側的「TW」填寫。',"Insert covers, approval pages, keywords, and contents via “TW” on the format bar.")}</p>
      </section>

      <section class="ekp-page" role="tabpanel" data-prefs-page="intl" hidden>
        <h3 class="ekp-h">${TT('國際論文','International papers')}</h3>
        <div class="ekp-group-h">${TT('這份文件','This document')}</div>
        <div class="ekp-row"><div class="ekp-label"><span id="pf-intl-doc"></span><span class="ekp-note" id="pf-intl-doc-note"></span></div><div class="ekp-ctl"><button class="ekp-btn" id="pf-intl-open" type="button"></button></div></div>
        <div class="ekp-group-h">${TT('新論文的預設版面','Default layout for new papers')}</div>
        ${row(TT('學會','Society'), '', '<select class="ekp-select" id="pf-intl-soc"></select>', 'pf-intl-soc')}
        ${row(TT('期刊','Journal'), '', '<select class="ekp-select" id="pf-intl-jnl"></select>', 'pf-intl-jnl')}
        ${row(TT('排版模式','Layout'), TT('reprint 接近見刊樣貌；preprint 是單欄寬行距的審稿稿件。','reprint looks like the published paper; preprint is a one-column referee copy.'), seg('intlMode', [['reprint', 'reprint'], ['preprint', 'preprint']], '', TT('排版模式','Layout')))}
        ${row(TT('紙張','Paper'), '', seg('intlPaper', [['letterpaper', 'Letter'], ['a4paper', 'A4']], '', TT('紙張','Paper')))}
        <div class="ekp-group-h">${TT('編譯','Compiling')}</div>
        ${sw('pf-intl-auto', TT('停筆自動編譯','Compile when you pause'), TT('停止打字約一秒後，右邊的 PDF 自動重新編譯。','About a second after you stop typing, the PDF on the right recompiles.'), !!(Journal && Journal.flags && Journal.flags().autoCompile))}
        <p class="ekp-foot">${TT('預設版面只用在還沒有版面設定的新論文；欄數、字級、作者單位排法等其他選項在「版面設定」。','Defaults apply only to new papers without layout settings; columns, type size, affiliations and the rest are in Layout settings.')}</p>
      </section>
    </div>
  </div>`);
  const box = $('#modal');
  box.classList.add('ekp-modal');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'prefs-title');
  const close = $('#modal-close');
  if (close){ close.textContent = TT('完成','Done'); close.setAttribute('aria-label', TT('關閉偏好設定','Close Preferences')); }

  /* 分類切換：上下方向鍵在分類之間移動 */
  const activateTab = (name, save) => {
    const next = PAGES.includes(name) ? name : 'general';
    box.querySelectorAll('[data-prefs-tab]').forEach(btn => {
      const on = btn.dataset.prefsTab === next;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    box.querySelectorAll('[data-prefs-page]').forEach(page => { page.hidden = page.dataset.prefsPage !== next; });
    const body = box.querySelector('.ekp-body'); if (body) body.scrollTop = 0;
    if (save){ settings.prefsTab = next; persist(); }
  };
  box.querySelectorAll('[data-prefs-tab]').forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.prefsTab, true));
    btn.addEventListener('keydown', e => {
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const i = PAGES.indexOf(btn.dataset.prefsTab), d = (e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1 : 1;
      const next = PAGES[(i + d + PAGES.length) % PAGES.length];
      activateTab(next, true); box.querySelector(`[data-prefs-tab="${next}"]`).focus();
    });
  });
  activateTab(activeTab, false);

  /* 分段切換（語言、中文縮排） */
  const segSet = (name, value) => box.querySelectorAll(`[data-seg="${name}"]`).forEach(b => b.setAttribute('aria-checked', b.dataset.value === value ? 'true' : 'false'));
  box.querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', () => {
    const name = b.dataset.seg, v = b.dataset.value;
    segSet(name, v);
    if (name === 'lang' && v !== (settings.lang === 'en' ? 'en' : 'zh')){ settings.prefsTab = 'general'; Workbench.setLang(v); Workbench.showPrefs(); }
    if (name === 'twzh' || name === 'twen') setTwVariant(name, v);
    if (name === 'intlMode') saveIntlDefaults({ revtexMode: v });
    if (name === 'intlPaper') saveIntlDefaults({ revtexPaper: v });
  }));

  /* 一般：LaTeX 匯出的兩個套件選項（1.2.8 從「檔案」選單移過來）。國際論文工作階段中這兩個值被文件暫借，寫進真正的全域值。 */
  [['pf-booktabs','texBooktabs'],['pf-listings','texListings']].forEach(([id,k]) => {
    const el = $('#' + id); if (!el) return;
    el.addEventListener('change', () => {
      let D = null; try { D = Journal.registry.revtexDocumentSettings; } catch(_){}
      const intl = !!(Journal && Journal.isIntlMode && Journal.isIntlMode());
      if (intl && D && D.acceptPersistentGlobalValues) D.acceptPersistentGlobalValues({ [k]: el.checked });
      else settings[k] = el.checked;
      persist();
    });
  });

  /* 一般 */
  const toolbarCustom = $('#pf-toolbar-custom');
  if (toolbarCustom) toolbarCustom.addEventListener('click', showToolbarCustomizer);

  /* 圖片 */
  const refreshImages = () => {
    const link = $('#pf-base-link'), state = $('#pf-base-state'), unlink = $('#pf-base-unlink'), md = $('#pf-base-md');
    if (link) link.textContent = dirHandle ? TT('更換資料夾…','Change folder…') : TT('連結專案資料夾…','Link project folder…');
    if (state){ state.textContent = dirHandle ? TT('已連結「','Linked: “') + dirHandle.name + TT('」','”') : TT('尚未連結','Not linked'); state.classList.toggle('on', !!dirHandle); }
    if (unlink) unlink.hidden = !dirHandle;
    if (md) md.textContent = TT('文件裡寫成 ','Written as ') + storageImageLogicalPath() + TT('檔名.png','name.png');
    const pick = $('#pf-pick'), pickName = $('#pf-pickname');
    if (pick) pick.textContent = imgDirHandle ? TT('更換資料夾…','Change folder…') : TT('選擇資料夾…','Choose folder…');
    if (pickName){ pickName.textContent = imgDirHandle ? TT('已選擇「','Selected: “') + imgDirHandle.name + TT('」','”') : TT('尚未選擇','None selected'); pickName.classList.toggle('on', !!imgDirHandle); }
    const pl = $('#pf-picked-link'), pp = $('#pf-picked-preview');
    if (pp) pp.textContent = TT('文件裡寫成 ','Written as ') + imageLinkJoin(pl ? pl.value : settings.imgPickedLink, TT('檔名.png','name.png'));
    box.querySelectorAll('.ekp-choice').forEach(c => c.classList.toggle('on', !!c.querySelector('input:checked')));
  };
  const setImgMode = v => { settings.imgMode = v; box.querySelectorAll('input[name="pf-img"]').forEach(r => { r.checked = r.value === v; }); persist(); refreshImages(); };
  box.querySelectorAll('input[name="pf-img"]').forEach(r => r.addEventListener('change', () => { if (r.checked) setImgMode(r.value); }));
  const baseLink = $('#pf-base-link');
  if (baseLink) baseLink.addEventListener('click', async e => { e.preventDefault(); if (await linkFolder()) setImgMode('folder'); refreshImages(); });
  const baseUnlink = $('#pf-base-unlink');
  if (baseUnlink) baseUnlink.addEventListener('click', async e => { e.preventDefault(); await unlinkFolder(); refreshImages(); });
  const sub = $('#pf-sub');
  if (sub){
    sub.addEventListener('click', e => e.preventDefault());
    sub.addEventListener('change', () => { settings.imgSub = cleanImageSubfolder(sub.value); sub.value = settings.imgSub; persist(); refreshImages(); });
  }
  const pick = $('#pf-pick');
  if (pick) pick.addEventListener('click', async e => { e.preventDefault(); if (await pickImgDir()) setImgMode('picked'); refreshImages(); });
  const pickedLink = $('#pf-picked-link');
  if (pickedLink){
    pickedLink.addEventListener('click', e => e.preventDefault());
    pickedLink.addEventListener('input', refreshImages);
    pickedLink.addEventListener('change', () => { settings.imgPickedLink = cleanImageLinkPrefix(pickedLink.value); pickedLink.value = settings.imgPickedLink; persist(); refreshImages(); });
  }
  refreshImages();

  /* 論文：編號、跨頁、縮排 */
  const pnum = $('#pf-pnum');
  if (pnum) pnum.addEventListener('change', () => {
    settings.paperNum = pnum.checked;
    document.body.classList.toggle('papernum', pnum.checked);
    if (settings.sidebarTab === 'outline') olRenderList();
    schedulePaginate(); persist();
  });
  const fillpage = $('#pf-fillpage');
  if (fillpage) fillpage.addEventListener('change', () => { if (isTwThesisTheme()) setLayout(mine(true), { split: fillpage.checked }); else settings.paperFillPages = fillpage.checked; schedulePaginate(); persist(); });
  const indentZh = $('#pf-indent-zh');
  if (indentZh) indentZh.addEventListener('change', () => { setLayout(false, { indent: indentZh.value }); applyThesisIndentSettings(); schedulePaginate(); persist(); });
  const indentEn = $('#pf-indent-en');
  if (indentEn) indentEn.addEventListener('change', () => { setLayout(true, { indent: indentEn.value }); applyThesisIndentSettings(); schedulePaginate(); persist(); });

  /* 論文：封面校徽（兩個內建＋自訂，中英文封面共用） */
  const refreshLogo = () => {
    normalizeTwThesisLogoChoice();
    box.querySelectorAll('[data-logo-choice]').forEach(btn => btn.setAttribute('aria-checked', btn.dataset.logoChoice === settings.twthesisLogoChoice ? 'true' : 'false'));
    const thumb = $('#pf-logo-custom-thumb'); if (thumb) thumb.innerHTML = customThumb();
    const acts = $('#pf-logo-custom-actions'); if (acts) acts.hidden = !hasCustomTwThesisLogo();
    normalizeTwThesisLogoScale();
    const sc = $('#pf-logo-scale'), out = $('#pf-logo-scale-out'), rst = $('#pf-logo-scale-rst');
    if (sc) sc.value = String(settings.twthesisLogoScale);
    if (out) out.textContent = settings.twthesisLogoScale + '%';
    if (rst) rst.hidden = settings.twthesisLogoScale === 100;
  };
  const chooseLogo = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,.svg';
    inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) importTwThesisLogo(f, () => { settings.twthesisLogoChoice = 'custom'; applyTwThesisLogo(); persist(); refreshLogo(); }); };
    inp.click();
  };
  box.querySelectorAll('[data-logo-choice]').forEach(btn => btn.addEventListener('click', () => {
    const choice = btn.dataset.logoChoice;
    if (choice === 'custom' && !hasCustomTwThesisLogo()){ chooseLogo(); return; }
    settings.twthesisLogoChoice = choice; applyTwThesisLogo(); persist(); refreshLogo();
  }));
  const customBtn = box.querySelector('[data-logo-choice="custom"]');
  if (customBtn){
    ['dragenter','dragover'].forEach(type => customBtn.addEventListener(type, e => { e.preventDefault(); customBtn.classList.add('drag'); }));
    ['dragleave','drop'].forEach(type => customBtn.addEventListener(type, e => { e.preventDefault(); customBtn.classList.remove('drag'); }));
    customBtn.addEventListener('drop', e => { const f = [...(e.dataTransfer?.files || [])].find(x => /^image\//.test(x.type) || /\.svg$/i.test(x.name)); if (f) importTwThesisLogo(f, () => { settings.twthesisLogoChoice = 'custom'; applyTwThesisLogo(); persist(); refreshLogo(); }); });
  }
  const logoUp = $('#pf-logo-up'); if (logoUp) logoUp.addEventListener('click', chooseLogo);
  const logoRst = $('#pf-logo-rst');
  if (logoRst) logoRst.addEventListener('click', () => {
    if (!hasCustomTwThesisLogo()) return;
    settings.twthesisLogo = '';
    if (settings.twthesisLogoChoice === 'custom') settings.twthesisLogoChoice = 'seal';
    applyTwThesisLogo(); persist(); refreshLogo();
  });
  const setLogoScale = (value, save) => {
    settings.twthesisLogoScale = Number(value); normalizeTwThesisLogoScale();
    applyTwThesisLogoScale(); if (save) persist(); refreshLogo();
  };
  const logoScale = $('#pf-logo-scale');
  if (logoScale){
    logoScale.addEventListener('input', () => setLogoScale(logoScale.value, false));
    logoScale.addEventListener('change', () => setLogoScale(logoScale.value, true));
  }
  const logoScaleRst = $('#pf-logo-scale-rst'); if (logoScaleRst) logoScaleRst.addEventListener('click', () => setLogoScale(100, true));
  refreshLogo();

  /* 臺灣論文：輸出版本（與「模式」選單同一組設定；這裡只改設定，不切換目前的模式） */
  const setTwVariant = (name, v) => {
    if (name === 'twzh') setLayout(false, { variant: v });
    else setLayout(true, { variant: v === 'print' ? 'print' : 'book' });
    const cur = settings.theme;
    if ((name === 'twzh' && cur === 'twthesis') || (name === 'twen' && cur === 'twthesis-en')) Workbench.applyTheme();
    persist();
  };

  /* 國際論文：這份文件的版面（導向左半邊的「版面設定」）與新論文的預設版面 */
  const K171 = Journal;
  const regOf = id => { try { return K171 && K171.registry ? K171.registry[id] : null; } catch(_){ return null; } };
  const RS = regOf('revtexSettings'), RD = regOf('revtexDocumentSettings');
  const journalTable = (RS && RS.journals) ? RS.journals() : { aps: [['prl','PRL']] };
  const socOpts = (() => { try { const it = RS.groups()[0].items.find(x => x.k === 'revtexSociety'); return it.opts.map(o => [o[0], Array.isArray(o[1]) ? TT(o[1][0], o[1][1]) : o[1]]); } catch(_){ return [['aps','APS'],['aip','AIP'],['aapm','AAPM'],['sor','SOR']]; } })();
  const intlDefaults = () => {
    const d = RD && RD.newDocDefaults ? RD.newDocDefaults() : { revtexSociety:'aps', revtexJournal:'prl', revtexMode:'reprint', revtexPaper:'letterpaper' };
    return { revtexSociety:d.revtexSociety, revtexJournal:d.revtexJournal, revtexMode:d.revtexMode, revtexPaper:d.revtexPaper };
  };
  const journalName = (soc, j) => { const hit = (journalTable[soc] || []).find(x => x[0] === j); return hit ? hit[1].replace(/（.*）$/, '') : String(j || '').toUpperCase(); };
  const refreshIntl = () => {
    const d = intlDefaults();
    const soc = $('#pf-intl-soc'), jnl = $('#pf-intl-jnl');
    if (soc){ soc.innerHTML = socOpts.map(o => `<option value="${escapeHtml(o[0])}">${escapeHtml(o[1])}</option>`).join(''); soc.value = d.revtexSociety; }
    if (jnl){ jnl.innerHTML = (journalTable[d.revtexSociety] || []).map(o => `<option value="${escapeHtml(o[0])}">${escapeHtml(o[1])}</option>`).join(''); jnl.value = d.revtexJournal; }
    segSet('intlMode', d.revtexMode); segSet('intlPaper', d.revtexPaper);
    const intl = !!(K171 && K171.isIntlMode && K171.isIntlMode());
    const doc = $('#pf-intl-doc'), note = $('#pf-intl-doc-note'), open = $('#pf-intl-open');
    if (doc) doc.textContent = intl
      ? journalName(settings.revtexSociety, settings.revtexJournal) + TT('，',', ') + settings.revtexMode + TT('，',', ') + (settings.revtexPaper === 'a4paper' ? 'A4' : 'Letter')
      : TT('目前不是國際論文模式','Not in international paper mode');
    if (note) note.textContent = intl ? TT('期刊、排版模式、紙張','Journal, layout, paper') : '';
    if (open) open.textContent = intl ? TT('開啟版面設定','Open Layout settings') : TT('切換到國際論文模式','Switch to international papers');
  };
  const saveIntlDefaults = patch => {
    const next = Object.assign(intlDefaults(), patch);
    const list = journalTable[next.revtexSociety] || [];
    if (!list.some(x => x[0] === next.revtexJournal)) next.revtexJournal = list.length ? list[0][0] : next.revtexJournal;
    settings.intlNewDocDefaults = next; persist(); refreshIntl();
  };
  const intlSoc = $('#pf-intl-soc'); if (intlSoc) intlSoc.addEventListener('change', () => saveIntlDefaults({ revtexSociety: intlSoc.value }));
  const intlJnl = $('#pf-intl-jnl'); if (intlJnl) intlJnl.addEventListener('change', () => saveIntlDefaults({ revtexJournal: intlJnl.value }));
  const intlOpen = $('#pf-intl-open');
  if (intlOpen) intlOpen.addEventListener('click', () => {
    const intl = !!(K171 && K171.isIntlMode && K171.isIntlMode());
    hideModal();
    try {
      if (!intl && K171 && K171.enterIntlMode) K171.enterIntlMode();
      else if (RS && RS.show) RS.show();
    } catch(_){}
  });
  const intlAuto = $('#pf-intl-auto');
  if (intlAuto) intlAuto.addEventListener('change', () => { try { K171.setFlag('autoCompile', intlAuto.checked); } catch(_){} });
  refreshIntl();

  /* 字體：九個欄位，留空＝內建 */
  const fList = $('#pf-fontlist');
  const fillFonts = names => { if (fList) fList.innerHTML = names.map(n => `<option value="${escapeHtml(n)}">`).join(''); };
  /* 清單只有點進字體欄位才看得到：碰到欄位時才填。測量趁視窗開著的空檔先做，沒做完就當場補完；
     關掉視窗就停，下次從停的地方繼續。 */
  let fontsListed = false;
  const listFonts = () => { if (!fontsListed){ fontsListed = true; fillFonts(availableFontList()); } };
  const later = window.requestIdleCallback ? run => requestIdleCallback(run) : run => setTimeout(run, 30);
  const probeFonts = deadline => {
    if (_fontListCache || !fList?.isConnected || !$('#modal-overlay').classList.contains('show')) return;
    do probeNextFont(); while (!_fontListCache && deadline?.timeRemaining?.() > 8);
    later(probeFonts);
  };
  later(probeFonts);
  box.querySelectorAll('input[data-fslot]').forEach(inp => ['pointerenter', 'focus'].forEach(on => inp.addEventListener(on, listFonts)));
  const fPrev = (key, value) => {
    const el = box.querySelector(`[data-fprev="${key}"]`), slot = userFontSlot(key);
    if (!el || !slot) return;
    const def = USER_FONT_TARGETS[slot.target].def;
    el.style.fontFamily = value ? cssFontName(value) + ', ' + def : def;
    const clr = box.querySelector(`[data-freset="${key}"]`); if (clr) clr.hidden = !value;
  };
  const THESIS_FONTS: Record<string, [boolean, 'cjk' | 'latin']> = { twthesisZhCjk: [false, 'cjk'], twthesisZhLatin: [false, 'latin'], twthesisEnCjk: [true, 'cjk'], twthesisEnLatin: [true, 'latin'] };
  const commitFont = (key, value) => {
    const [english, slot] = THESIS_FONTS[key] ?? [];
    if (slot && mine(english)) changeThesisLayout({ [slot]: cleanFontSetting(value) }, english); else settings.userFonts[key] = cleanFontSetting(value);
    reflow(applyUserFonts); schedulePaginate(); persist();
  };
  box.querySelectorAll('input[data-fslot]').forEach(inp => {
    const key = inp.dataset.fslot;
    fPrev(key, inp.value.trim());
    inp.addEventListener('input', () => fPrev(key, inp.value.trim()));
    inp.addEventListener('change', () => commitFont(key, inp.value));
  });
  box.querySelectorAll('[data-freset]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.freset, inp = box.querySelector(`input[data-fslot="${key}"]`);
    if (inp) inp.value = '';
    fPrev(key, ''); commitFont(key, '');
  }));
  const fSys = $('#pf-f-sys');
  if (fSys){
    if (!('queryLocalFonts' in window)) fSys.hidden = true;
    else fSys.addEventListener('click', async () => {
      try {
        const fam = [...new Set((await window.queryLocalFonts()).map(f => f.family))].sort();
        if (fam.length){ fontsListed = true; fillFonts([...new Set(availableFontList().concat(fam))]); toast(TT('已列出 ','Listed ') + fam.length + TT(' 個字體，在欄位裡輸入即可挑選',' fonts; type in a field to pick one')); }
      } catch(_){ toast(TT('瀏覽器沒有允許讀取這台電腦的字體','The browser did not allow reading local fonts')); }
    });
  }
  const fRst = $('#pf-f-rst');
  if (fRst) fRst.addEventListener('click', () => {
    settings.userFonts = emptyUserFonts();
    if (inFile) changeThesisLayout({ cjk: '', latin: '' });
    box.querySelectorAll('input[data-fslot]').forEach(inp => { inp.value = ''; fPrev(inp.dataset.fslot, ''); });
    reflow(applyUserFonts); schedulePaginate(); persist();
    toast(TT('已恢復全部內建字體','All fonts reset to built-in'));
  });
}
