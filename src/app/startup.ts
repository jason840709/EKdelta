import { activeFile, isEN } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { normalizeUserFonts } from '../core/settings-schema.ts';
import { $, files, inPaperMode, setActiveId, setFiles, settings } from '../core/state.ts';
import { normalizeFilesWithBuiltins } from '../documents/builtin.ts';
import { mountDoc } from '../editor/mount.ts';
import { setImgDirHandle } from '../images/image-state.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { syncViewZoomGeometry, vzNorm } from '../layout/zoom.ts';
import {
  FS_OK,
  applyPersistentSettings,
  idbGet,
  persist,
  restore,
  restoredFromLegacy,
  setDirHandle,
} from '../storage/workspace.ts';
import { fbOptsApply } from '../ui/find.ts';
import { tbBuild, tbSync } from '../ui/format-toolbar.ts';
import { buildMenubar } from '../ui/menubar.ts';
import { updateTplCopyBar } from '../ui/menus.ts';
import { applyThemeFromSettings } from '../ui/mode.ts';
import { renderSidebar } from '../ui/sidebar.ts';
import { applyStaticI18n } from '../ui/static-text.ts';
import { markSaved, updateBlockInfo, updateCounts, updateTitle } from '../ui/statusbar.ts';
import { scheduleThemeRuntimeValidation } from '../ui/theme.ts';
import { applyTwThesisLogoScale } from '../ui/thesis-logo.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

(async function init(){
  if (FS_OK){
    setDirHandle(await idbGet('dir'));        // 載回已連結資料夾(授權仍在則自動續同步)
    setImgDirHandle(await idbGet('imgdir'));  // 載回獨立圖片資料夾(CP6)
  }
  buildMenubar();
  const saved = await restore();
  let storageMigrated = false;
  if (saved && Array.isArray(saved.files)){
    applyPersistentSettings(saved.settings || {});
    if (!['legacy-current','ekdeta-loose','strict'].includes(settings.markdownProfile)) settings.markdownProfile='legacy-current';
    if (!settings.markdownOptions || typeof settings.markdownOptions!=='object' || Array.isArray(settings.markdownOptions)) settings.markdownOptions={};
    storageMigrated = saved.v !== 2;
    var fontSettingsMigrated = normalizeUserFonts();
    setFiles(normalizeFilesWithBuiltins(saved.files, storageMigrated));
    setActiveId(saved.activeId && files.some(f=>f.id===saved.activeId) ? saved.activeId : files[0].id);
  } else {
    var fontSettingsMigrated = normalizeUserFonts();
    setFiles(normalizeFilesWithBuiltins([], false));
    setActiveId(files[0].id);
  }
  /* CP14:套用最終語言(restore 後 settings.lang 可能已改)到靜態 UI、選單、文件語言屬性 */
  document.documentElement.lang = isEN() ? 'en' : 'zh-Hant';
  document.body.classList.toggle('lang-en', isEN());
  applyStaticI18n();
  buildMenubar();
  const twthesisThemeMigrated = applyThemeFromSettings(); // 保留 dark，並把舊 twthesis2 設定併入 twthesis
  applyTwThesisLogoScale(false);
  document.body.classList.toggle('no-sidebar', !settings.sidebar);
  document.body.classList.toggle('focusmode', !!settings.focus);
  document.body.classList.toggle('maximized', !!settings.maximized);
  if (typeof tbBuild === 'function'){ tbBuild(); tbSync(); }   // CP135:還原顯隱、自訂項目與寬度收納
  $('#btn-sidebar').classList.toggle('on', settings.sidebar);
  fbOptsApply();   // CP73:還原尋找選項(cs/ww/rx)三鈕 on 態
  if (settings.srcmode){ settings.srcmode = false; }   // 開啟時一律回到渲染模式
  settings.viewZoom = vzNorm(settings.viewZoom);
  mountDoc(activeFile().content, true);
  /* 模組在文件尾端注入；用 task 延後到所有 classic scripts 載入後再投影。
     若 splitOpen 未還原為 true，activateActive 自己會零副作用返回。 */
  setTimeout(()=>{
    try{
      const D=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
      if(D&&typeof D.activateActive==='function')D.activateActive({reason:'startup'});
    }catch(e){console.warn('[CP171 1.1.7.6] startup REVTeX document settings activation failed',e);}
  },0);
  syncViewZoomGeometry();
  updateTitle(); updateCounts(); renderSidebar(); markSaved(); updateBlockInfo(); updateTplCopyBar();   /* CP112 */
  scheduleThemeRuntimeValidation('startup');
  if (storageMigrated || twthesisThemeMigrated || fontSettingsMigrated || restoredFromLegacy) persist();
  /* CP22:內嵌字型(楷/明/等寬 base64)解碼完成前,首次分頁採後備字型度量;
     就緒後重排一次即收斂到最終版面(WYSIWYG 前提)。github 模式無分頁,免。 */
  if (document.fonts && document.fonts.ready){
    document.fonts.ready.then(() => { if (inPaperMode()) schedulePaginate(); });
  }
})();
}
