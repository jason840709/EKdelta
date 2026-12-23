/* 連結、中斷與載入使用者選的資料夾。 */
import { userFileCount } from '../core/builtin-files.ts';
import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { applyThesisIndentSettings, normalizeThesisIndentSettings } from '../core/settings-rules.ts';
import { normalizeUserFonts } from '../core/settings-schema.ts';
import { files, setActiveId, setFiles } from '../core/state.ts';
import { losslessResetAll } from '../document/lossless-bridge.ts';
import { normalizeFilesWithBuiltins } from './builtin.ts';
import { switchFile } from './files.ts';
import {
  FS_OK,
  applyPersistentSettings,
  dirHandle,
  editSequence,
  folderPermOK,
  idbGet,
  idbSet,
  persist,
  saveComposing,
  saveSequence,
  setDirHandle,
} from '../storage/workspace.ts';

export async function linkFolder(){
  if (!FS_OK){ toast('此瀏覽器不支援資料夾儲存(需 Chrome / Edge)'); return false; }
  try {
    const handle = await showDirectoryPicker({ mode:'readwrite' });
    setDirHandle(handle);
    Workbench.buildMenubar();
    const saved = persist();
    await idbSet('dir', handle);
    if (!(await saved) || dirHandle !== handle) return false;
    toast('已連結資料夾「' + handle.name + '」,將自動同步');
    return true;
  } catch(e){
    if (e && e.name !== 'AbortError') toast('連結失敗:' + e.message);
    return false;
  }
}
export async function unlinkFolder(){
  setDirHandle(null);
  Workbench.buildMenubar();
  const saved = persist();
  await idbSet('dir', null);
  if (await saved && !dirHandle) toast('已中斷資料夾連結(瀏覽器內資料保留)');
}
export async function loadFromFolder(){
  if (!FS_OK){ toast('此瀏覽器不支援資料夾儲存(需 Chrome / Edge)'); return; }
  const sequence = saveSequence, edit = editSequence;
  if (!dirHandle){
    const linked = await idbGet('dir');
    if (sequence !== saveSequence || edit !== editSequence) return;
    setDirHandle(linked);
  }
  const handle = dirHandle;
  if (!handle){ toast('尚未連結資料夾,請先使用「連結儲存資料夾…」'); return; }
  if (!(await folderPermOK(handle, true))){ toast('未取得資料夾授權'); return; }
  try {
    const fh = await handle.getFileHandle('ekdeta-data.json');
    const data = JSON.parse(await (await fh.getFile()).text());
    if (sequence !== saveSequence || edit !== editSequence || dirHandle !== handle || saveComposing()){
      toast(TT('工作區已變更，未載入資料夾','Workspace changed. Folder not loaded.'));
      return;
    }
    if (!data || !Array.isArray(data.files)) throw new Error('格式不符');
    applyPersistentSettings(data.settings || {});
    normalizeUserFonts();
    normalizeThesisIndentSettings();
    Workbench.applyThemeFromSettings();
    applyThesisIndentSettings();
    setFiles(normalizeFilesWithBuiltins(data.files, data.v !== 2));
    Workbench.fbOptsApply();
    losslessResetAll();   /* CP73:外部 findOpts 淨化+三鈕同步(switchFile 尾以新選項重算) */
    setActiveId(null);
    switchFile(files.some(f => f.id === data.activeId) ? data.activeId : files[0].id);
    toast(TT('已從資料夾載入 ','Loaded ') + userFileCount() + TT(' 份使用者文件',' user documents from folder'));
  } catch(_){
    toast('資料夾內找不到有效的 ekdeta-data.json');
  }
}
