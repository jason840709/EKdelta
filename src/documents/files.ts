import { isBuiltinFile, userFileCount } from '../core/builtin-files.ts';
import { download } from '../core/download.ts';
import { mathEditEl } from '../core/edit-state.ts';
import { TT, activeFile, isEN, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { Workbench } from '../core/services/workbench.ts';
import { escapeHtml, uid } from '../core/settings-rules.ts';
import {
  $,
  activeId,
  files,
  saveTimer,
  scroller,
  setActiveId,
  setFiles,
  setRedoStack,
  setUndoArmed,
  setUndoStack,
  settings,
  srcview,
} from '../core/state.ts';
import { pendingLocalEditSource } from '../document/current-text.ts';
import { losslessActiveNormalized, losslessDropFile } from '../document/lossless-bridge.ts';
import { txnClearStacks } from '../document/undo-transactions.ts';
import { resetBuiltinFile } from './builtin.ts';
import { activate, commitMathEdit } from '../editor/block-lifecycle.ts';
import { rememberBeforeSource } from '../editor/history.ts';
import { mountDoc } from '../editor/mount.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { srcAdoptHistoryFile, srcJumpToOffset } from '../source/source-view.ts';
import {
  commitCurrent,
  dirHandle,
  editSequence,
  persist,
  saveComposing,
  setSaveNeeded,
} from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { hideModal, showModal } from '../widgets/modal.ts';

export function switchFile(id){
  if (id === activeId) return;
  const f = files.find(item => item.id === id);
  if (!f) return false;
  if (saveComposing()){
    toast(TT('請先完成選字再切換文件','Finish text input before switching files.'));
    return false;
  }
  if (typeof commitPaperEdit === 'function') commitPaperEdit();
  if (commitMathEdit() === false) return false;
  if ((exitTableEdit() as any) === false) return false;
  /* 畫面的局部輸入先提交，再把舊文件尚在 0ms 合併佇列中的版面變更
     落回自己的 Markdown，最後保存與切檔，避免設定重排先使編輯位置失效。 */
  let revtexDocSettings=null;
  try{
    revtexDocSettings=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    if(revtexDocSettings&&Journal.isIntlMode&&Journal.isIntlMode()
       &&typeof revtexDocSettings.flushRuntime==='function')
      revtexDocSettings.flushRuntime('before-file-switch');
  }catch(e){console.warn('[CP171 1.1.7.6] flush REVTeX document settings before switch failed',e);}
  const previous = activeFile();
  try { commitCurrent(); }
  catch(_){
    setSaveNeeded(true);
    Workbench.markDirty();
    toast(TT('請先確認目前輸入，未切換文件','Check your text input. Document not switched.'));
    return false;
  }
  if (isBuiltinFile(previous)) resetBuiltinFile(previous);   // CP93:離開即丟棄暫時修改
  clearTimeout(saveTimer);
  setActiveId(id);
  setUndoStack([]); setRedoStack([]); setUndoArmed(true); // 不沿用前一份文件的連打狀態
  if (typeof Workbench.tbUpdateHistory === 'function') Workbench.tbUpdateHistory();
  if (typeof txnClearStacks === 'function') txnClearStacks();   /* CP100b */
  mountDoc(f ? f.content : '', true);   // 下面一律捲回開頭
  // 舊稿已交回自己的模型，新稿也已掛入，才隔離舊來源歷史。
  // 若後續磁碟拒寫，舊檔仍在工作區可重試。
  srcAdoptHistoryFile(f);
  Workbench.updateTitle(); Workbench.updateCounts(); Workbench.renderSidebar(); Workbench.updateTplCopyBar();   /* CP112 */
  schedulePaginate();
  scroller.scrollTop = 0;
  if (settings.srcmode){ srcview.value = f ? losslessActiveNormalized() : ''; rememberBeforeSource(srcview.value); srcJumpToOffset(0,false,false); }
  if (Workbench.findOpen()) Workbench.doSearch(); /* CP67：換檔重算尋找命中與高亮 */
  /* 新文件 mount 完成後才讀取它的設定區塊。非 REVTEX 模式完全不走這條路。 */
  try{
    if(!revtexDocSettings)
      revtexDocSettings=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    if(revtexDocSettings&&Journal.isIntlMode&&Journal.isIntlMode()
       &&typeof revtexDocSettings.activateActive==='function')
      revtexDocSettings.activateActive({reason:'switch-file'});
  }catch(e){console.warn('[CP171 1.1.7.6] activate REVTeX document settings after switch failed',e);}
  persist({switching:true});  // 掛載後才記錄選取的文件；未完成時不可先顯示已儲存。
}
export function newFile(){
  if (saveComposing()) return false;
  commitCurrent();
  const f = { id: uid(), name: TT('未命名-','Untitled-') + (userFileCount() + 1) + '.md', content: '' };
  files.push(f);
  switchFile(f.id);
  activate(0, 0);
  toast('已建立新檔案');
}
export function renameFile(id){
  const f = files.find(x => x.id === (typeof id === 'string' ? id : activeId));
  if (!f) return;
  if (isBuiltinFile(f)){ toast(TT('內建文件名稱固定','Built-in document names are fixed')); return; }
  let name = prompt(TT('重新命名檔案：','Rename file:'), f.name);
  if (!name) return;
  if (!/\.(md|markdown|txt)$/i.test(name)) name += '.md';
  f.name = name;
  Workbench.updateTitle(); Workbench.renderSidebar(); persist();
}
/* 關閉檔案(CP8 重寫):這是「關閉」而非「刪除」—
   內容為空 → 直接關;已連結資料夾 → 確認本次同步及檔案內容才關;
   否則(關閉即從瀏覽器儲存移除)→ 詢問「要在不儲存的情況下關閉嗎?」並提供匯出。 */
export function deleteFile(id){ closeFile(id); }          // 相容舊呼叫點
export async function closeFile(id){
  const target = typeof id === 'string' ? id : activeId;
  const f = files.find(x => x.id === target);
  if (!f) return;
  if (isBuiltinFile(f)){ toast(TT('六份內建文件固定保留','The six built-in documents always remain available')); return; }
  if (saveComposing() || (target === activeId && mathEditEl && !pendingLocalEditSource())){
    toast(TT('請先確認目前輸入再關閉','Check your text input before closing.'));
    return;
  }
  if (target === activeId){
    try { commitCurrent(); }
    catch(_){ setSaveNeeded(true); Workbench.markDirty(); return; }
  }
  const content = f.content || '';
  if (!content){ doCloseFile(target); toast(TT('已關閉（空白檔案）','Closed (empty file)')); return; }
  const edit = editSequence, current = activeFile(), name = f.name;
  const unchanged = () => !saveComposing() && edit === editSequence && current === activeFile()
    && files.includes(f) && f.content === content && f.name === name;
  if (dirHandle){
    // 不把「已連結」當成已寫入。先存含目標的整份快照，兩端均確認才移除。
    const handle = dirHandle;
    clearTimeout(saveTimer);
    if (!await persist({closing:target}) || dirHandle !== handle || !unchanged()) return;
    doCloseFile(target);
    toast(isEN() ? `Closed “${f.name}” — the file in the folder is kept` : `已關閉「${f.name}」— 資料夾中的檔案仍保留`);
    return;
  }
  /* 1.2.8（M36(c)）：改成主介面同一套對話框（一句說明、按鈕靠右、主要動作在最右），標點全形。 */
  showModal(`<h2>${isEN() ? `Close “${escapeHtml(f.name)}”?` : `關閉「${escapeHtml(f.name)}」？`}</h2>
    <p class="ekd-dlg-text">${TT('這份檔案只存在瀏覽器裡（沒有連結儲存資料夾），關閉後會從瀏覽器移除。','This file lives only in the browser (no storage folder is linked); closing removes it.')}</p>
    <div class="ekd-dlg-actions">
      <button id="cf-cancel" class="ekd-btn" type="button">${TT('取消','Cancel')}</button>
      <button id="cf-discard" class="ekd-btn danger" type="button">${TT('不儲存，直接關閉','Close without saving')}</button>
      <button id="cf-save" class="ekd-btn primary" type="button">${TT('下載 .md 再關閉','Download .md and close')}</button>
    </div>`);
  $('#modal-close').style.display = 'none';         // 以三鈕取代預設「好」
  const finish = downloaded => {
    hideModal();
    if (!unchanged() || dirHandle){
      toast(TT('文件已變更，未關閉','Document changed. Not closed.'));
      return;
    }
    doCloseFile(target);
    toast(downloaded ? TT('已下載並關閉','Downloaded & closed') : TT('已關閉（未儲存）','Closed (unsaved)'));
  };
  $('#cf-save').onclick = () => {
    try {
      download(name.endsWith('.md') ? name : name + '.md', 'text/markdown', content);
    } catch(_){
      hideModal();
      toast(TT('下載失敗，未關閉文件','Download failed. Document left open.'));
      return;
    }
    // 超連結只能啟動下載，無法得知使用者取消或磁碟寫入失敗。
    $('#modal .ekd-dlg-text').textContent = TT('請先確認下載的檔案已存好。若取消或下載失敗，請按「取消」保留文件。','Verify the downloaded file first. If the download failed or was canceled, choose Cancel to keep the document.');
    $('#cf-save').remove();
    const done = $('#cf-discard');
    done.id = 'cf-confirm';
    done.className = 'ekd-btn primary';
    done.textContent = TT('已確認下載完成，關閉','Download verified. Close');
    done.onclick = () => finish(true);
    $('#cf-cancel').focus();
  };
  $('#cf-discard').onclick = () => finish(false);
  $('#cf-cancel').onclick = hideModal;
}
export function doCloseFile(target){
  if (isBuiltinFile(files.find(x => x.id === target))) return;
  losslessDropFile(target);
  setFiles(files.filter(x => x.id !== target));
  if (!files.length) files.push({ id: uid(), name:'未命名.md', content:'' });
  if (target === activeId){ setActiveId(null); switchFile(files[0].id); }
  else { Workbench.renderSidebar(); persist(); }
}

/* 匯入 / 匯出 */
export async function readMarkdownFileExact(file){
  if (!file) return '';
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let encoding = 'utf-8';
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
    else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
    return new TextDecoder(encoding, { fatal:false, ignoreBOM:true }).decode(bytes);
  } catch(_){
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result == null ? '' : reader.result));
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsText(file);
    });
  }
}
/** 開啟一批檔案：全部讀完才一次加入，中途失敗的列出來，不影響其他檔案。 */
export async function openFiles(chosen){
  if (!chosen.length) return;
  if (chosen.length > 20) toast(isEN() ? `Reading ${chosen.length} files…` : `正在讀取 ${chosen.length} 個檔案…`);
  const opened = [], failed = [];
  for (let at = 0; at < chosen.length; at += 32){
    const batch = await Promise.allSettled(chosen.slice(at, at + 32).map(readMarkdownFileExact));
    batch.forEach((result, i) => {
      const { name } = chosen[at + i];
      if (result.status === 'fulfilled') opened.push({ id: uid(), name, content: result.value }); else failed.push(name);
    });
  }
  if (opened.length){
    commitCurrent();
    files.push(...opened);
    if (switchFile(opened.at(-1).id) === false) Workbench.renderSidebar();
  }
  if (failed.length) toast((isEN() ? 'Could not read: ' : '無法讀取：') + failed.slice(0, 3).join('、') + (failed.length > 3 ? (isEN() ? ` and ${failed.length - 3} more` : ` 等 ${failed.length} 個檔案`) : ''));
  else toast(opened.length === 1 ? (isEN() ? 'Opened ' : '已開啟 ') + opened[0].name : isEN() ? `Opened ${opened.length} files` : `已開啟 ${opened.length} 個檔案`);
}
export function openFile(){
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.md,.markdown,.txt'; input.multiple = true;
  input.onchange = () => openFiles([...input.files]);
  input.click();
}
