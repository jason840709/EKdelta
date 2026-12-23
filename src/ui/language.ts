/* 切換介面語言。 */
import { isBuiltinFile } from '../core/builtin-files.ts';
import { activeFile, isEN, toast } from '../core/i18n.ts';
import { inPaperMode, settings, srcview } from '../core/state.ts';
import { losslessActiveNormalized } from '../document/lossless-bridge.ts';
import { resetAllBuiltinDocs } from '../documents/builtin.ts';
import { mountDoc } from '../editor/mount.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { persist } from '../storage/workspace.ts';
import { tbBuild, tbSync } from './format-toolbar.ts';
import { buildMenubar, closeMenus } from './menubar.ts';
import { renderSidebar } from './sidebar.ts';
import { applyStaticI18n } from './static-text.ts';
import { markSaved, markSavedState, updateBlockInfo, updateCounts, updateTitle } from './statusbar.ts';

export function setLang(lang){
  const activeWasBuiltin = isBuiltinFile(activeFile());
  settings.lang = (lang === 'en') ? 'en' : 'zh';
  document.documentElement.lang = isEN() ? 'en' : 'zh-Hant';
  document.body.classList.toggle('lang-en', isEN());
  resetAllBuiltinDocs();
  applyStaticI18n();
  buildMenubar();
  if (typeof tbBuild === 'function'){ tbBuild(); tbSync(); }
  renderSidebar();
  updateCounts();
  activeWasBuiltin ? markSaved() : markSavedState();
  updateBlockInfo();
  /* 目前開著內建文件時，語言切換視同重新載入該文件的目前版本標準內容。一般文件完全不動。 */
  if (activeWasBuiltin){
    const f = activeFile();
    if (f){ mountDoc(f.content); updateTitle(); if (settings.srcmode) srcview.value = losslessActiveNormalized(); }
  }
  if (inPaperMode()) schedulePaginate();
  persist();
  closeMenus();
  toast(isEN() ? 'Language: English' : '介面語言：繁體中文');
}
