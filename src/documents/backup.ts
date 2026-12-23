import { userFileCount } from '../core/builtin-files.ts';
import { download } from '../core/download.ts';
import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { normalizeUserFonts } from '../core/settings-schema.ts';
import { files, setActiveId, setFiles } from '../core/state.ts';
import { losslessResetAll } from '../document/lossless-bridge.ts';
import { normalizeFilesWithBuiltins } from './builtin.ts';
import { switchFile } from './files.ts';
import {
  LS_KEY,
  applyPersistentSettings,
  captureWorkspace,
  clearInApp,
  commitCurrent,
  editSequence,
  idbSet,
  saveComposing,
  saveSequence,
} from '../storage/workspace.ts';

/* ----- 完整備份(所有瀏覽器通用) ----- */
/** 內容和 JSON.stringify(workspace, null, 2) 逐字相同。每份文件各自轉換、分段交給瀏覽器寫檔，
    不必把幾百份文件先接成一整串，再解析、再接一次。 */
export function workspaceJson(workspace): string[] {
  const text = JSON.stringify, empty = '"files": []';
  if (workspace.files.some(f => typeof f.id !== 'string' || typeof f.name !== 'string')) return [text(workspace, null, 2)];
  const shell = text({ ...workspace, files: [] }, null, 2), at = shell.indexOf(empty) + empty.length - 1;
  if (!workspace.files.length) return [shell];
  const files = workspace.files.map((f, i) => `${i ? ',' : ''}\n    {\n      "id": ${text(f.id)},\n      "name": ${text(f.name)},\n      "content": ${text(f.content)}\n    }`);
  return [shell.slice(0, at), ...files, '\n  ', shell.slice(at)];
}
export function exportBackup(){
  commitCurrent();
  download('ekdeta-backup.json', 'application/json', workspaceJson(captureWorkspace()));
  toast('已匯出完整備份');
}
export function importBackup(){
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = () => {
    const file = input.files[0]; if (!file) return;
    const reader = new FileReader();
    const sequence = saveSequence, edit = editSequence;
    reader.onload = () => {
      if (sequence !== saveSequence || edit !== editSequence || saveComposing()){
        toast(TT('工作區已變更，未還原備份','Workspace changed. Backup not restored.'));
        return;
      }
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.files)) throw 0;
        applyPersistentSettings(data.settings || {});
        normalizeUserFonts();
        setFiles(normalizeFilesWithBuiltins(data.files, data.v !== 2));
        Workbench.fbOptsApply();
        losslessResetAll();   /* CP73:外部 findOpts 淨化+三鈕同步 */
        Workbench.applyThemeFromSettings();
        setActiveId(null);
        switchFile(files.some(f => f.id === data.activeId) ? data.activeId : files[0].id);
        toast(TT('已還原備份（','Backup restored (') + userFileCount() + TT(' 份使用者文件）',' user documents)'));
      } catch(_){ toast('備份檔格式不正確'); }
    };
    reader.readAsText(file);
  };
  input.click();
}

/* ----- 恢復原廠 ----- */
export async function factoryReset(){
  if (!confirm(TT("確定恢復原廠設定？\n這會清除所有文件、設定與快取並重載六份範例。\n（已連結資料夾裡的 .md 檔不會被刪除，僅取消連結）","Reset to factory settings?\nThis clears all documents, settings, and caches and reloads the six sample docs.\n(Files inside linked folders stay untouched, but folder links are removed.)"))) return;
  try {
    localStorage.removeItem(LS_KEY);
    /* R8.3:「恢復原廠」也必須清除 CP169 校正／介面快取，不能讓舊 profile 污染新基線。 */
    ['ekdeta.cp169.r6.calibrationProfiles.v2','ekdeta.cp169.r7.revtexCalibrationBundle.v1','cp169-r8-panel-collapsed']
      .forEach(k=>localStorage.removeItem(k));
  } catch(_){}
  try { await clearInApp(); } catch(_){}
  try { if (window.storage) await window.storage.delete(LS_KEY); } catch(_){}
  try { await idbSet('dir', null); } catch(_){}
  location.reload();
}
