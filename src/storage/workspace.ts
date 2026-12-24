import { isBuiltinFile } from '../core/builtin-files.ts';
import { mathEditEl } from '../core/edit-state.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { Workbench } from '../core/services/workbench.ts';
import { normalizeThemeSettings, normalizeThesisIndentSettings } from '../core/settings-rules.ts';
import { normalizeUserFonts, safeName } from '../core/settings-schema.ts';
import {
  $,
  activeId,
  composing,
  editor,
  files,
  saveTimer,
  setSaveTimer,
  settings,
  srcview,
} from '../core/state.ts';
import { pendingLocalEditSource } from '../document/current-text.ts';
import { losslessContentForActive } from '../document/lossless-bridge.ts';
import { DocumentStore, mark } from './document-store.ts';

/* ============================================================
   Checkpoint 3(續)— 檔案系統、檢視切換、初始化
   ============================================================ */

/* ---------- §12 檔案管理與持久化(Checkpoint 4.1 重寫) ----------
   儲存位置:
   1. 文件儲存庫        — document-store.ts(IndexedDB)，每份文件一筆，這是主要的一份
   2. localStorage      — 1.3.2 以前的格式。檔案不大時仍同步一份，供舊版與嵌入的網頁讀取；
                          儲存庫不能用時才靠它
   3. window.storage    — 嵌入環境自己提供的儲存(若存在)
   4. 已連結資料夾      — File System Access API(Chrome/Edge):每份使用者文件輸出
      真實 .md 檔 + ekdeta-data.json(使用者文件與完整設定),放在使用者挑選的資料夾
   六份內建文件由目前 HTML 的 SEED_* 每次重建，不進任何持久化層；「恢復原廠」會清空使用者資料並重新載入六份內建文件。 */
export const LS_KEY = 'ekdeta';
export let FS_OK;

/** 文件儲存庫；環境不支援時是 null，改用 localStorage。 */
let store = null;
const opening = DocumentStore.open().then(s => { store = s; }, error => {
  console.warn('[EKdelta] 文件儲存庫無法使用，改用瀏覽器的小型儲存區', error);
});
/** 舊格式副本的大小上限（字元）。localStorage 上限約 500 萬字元，留足餘裕，
    也避免每次自動存檔都重寫一大份。 */
const LEGACY_LIMIT = 1_500_000;
let legacyMark = '';
/** restore() 用的不是儲存庫裡那一份時為 true，啟動後要立刻存一次。 */
export let restoredFromLegacy = false;
export let dirHandle = null;          // FileSystemDirectoryHandle(連結中的資料夾)

/* 迷你 IndexedDB:只為了跨重新整理保存資料夾 handle */
export function idbOpen(){
  return new Promise((res, rej) => {
    const q = indexedDB.open('ekdetaDB', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
export async function idbSet(k, v){
  try {
    const db: any = await idbOpen();
    await new Promise((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch(_){}
}
export async function idbGet(k){
  try {
    const db: any = await idbOpen();
    const v = await new Promise((res, rej) => {
      const q = db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
    db.close();
    return v;
  } catch(_){ return null; }
}

/* 1.1.7.6：REVTeX 版面參數是文件資料，不是應用程式偏好。
   舊版把 settings.revtex* 整包存進 localStorage／備份，造成開 A 論文後再開 B
   論文仍沿用 A 的期刊與版式。現在全域快照排除文件級鍵；每篇 Markdown 最前端
   的 revtex-settings 區塊才是持久化權威。 */
export function isRevtexDocumentSettingKey(k){
  return /^revtex[A-Z]/.test(String(k||''));
}
export function persistentSettingsSnapshot(){
  const out={};
  let bridgeValues=null;
  try{
    const D=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    if(D&&typeof D.persistentGlobalValues==='function')bridgeValues=D.persistentGlobalValues();
  }catch(_){}
  for(const k of Object.keys(settings)){
    if(isRevtexDocumentSettingKey(k)||['__proto__','prototype','constructor'].includes(k))continue;
    out[k]=(bridgeValues&&Object.prototype.hasOwnProperty.call(bridgeValues,k))?bridgeValues[k]:settings[k];
  }
  return out;
}
export function applyPersistentSettings(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return;
  for(const k of Object.keys(raw)){
    if(isRevtexDocumentSettingKey(k)||['__proto__','prototype','constructor'].includes(k))continue;
    settings[k]=raw[k];
  }
  /* texBooktabs／texListings 在 REVTEX 工作階段中會被文件暫借。匯入備份時
     仍要更新它們真正的全域值，交由 bridge 在離開模式後恢復。 */
  try{
    const D=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    if(D&&typeof D.acceptPersistentGlobalValues==='function')D.acceptPersistentGlobalValues(raw);
  }catch(_){}
}
/** 此刻的工作區。內容是不可變的字串，所以只是抄參照，不會複製全文。 */
export function captureWorkspace(savedAt?){
  normalizeUserFonts();   // CP134:任何保存路徑一律寫入九槽位 schema
  normalizeThesisIndentSettings(); // CP160:任何保存路徑只寫入合法縮排模式
  normalizeThemeSettings(); // CP162R3:任何保存路徑只寫入合法主題／dark schema
  return { v:2, savedAt, files:persistentUserFiles(), activeId, settings:JSON.parse(JSON.stringify(persistentSettingsSnapshot())) };
}
export function snapshotData(savedAt?){ return JSON.stringify(captureWorkspace(savedAt)); }
const sizeOf = workspace => workspace.files.reduce((sum, f) => sum + f.content.length, 0);
/* 所有入口存的是整個工作區。同步拍一次快照；兩個非同步目的地各自
   依序寫，不讓較舊的 close 較晚完成。另檢查編輯序號：等候期間只打了
   一個字、還沒觸發自動儲存，也不能以舊回條清除未存標記或關閉文件。 */
export let saveSequence = 0, editSequence = 0, saveNeeded = false, lastSaveTime = 0;
export let composingHost = null, saveNotice = null;
export function clearSaveNotice(){
  const t = $('#toast');
  if (saveNotice && t.textContent === saveNotice) t.classList.remove('show');
  saveNotice = null;
}
export function notifySave(text){
  toast(text);
  saveNotice = $('#toast').textContent;
}
export function saveComposing(){ return composing || !!composingHost?.isConnected; }

export function onEditedLayer1(skipDirty){
  editSequence++;
  clearSaveNotice();
  if (!isBuiltinFile(activeFile())) saveNeeded = true;
  // 復原／重做原本傳 true，先前的存檔回條也不再適用。
  return Workbench.onEditedBase(skipDirty && isBuiltinFile(activeFile()));
}
export function savingStatus(text){
  Workbench.markDirty();
  $('#save-state').textContent = text;
}
export function saveIsCurrent(job){
  return job.sequence === saveSequence && job.edit === editSequence &&
    job.file === activeFile() && job.folder === dirHandle && !saveComposing();
}
export function serialWriter(write){
  // 大稿連按儲存也只留正在寫的一份和最新的一份，不累積整串快照。
  let active = false, pending = null;
  async function drain(){
    active = true;
    while (pending){
      const next = pending;
      pending = null;
      let ok = false;
      try {
        if (next.job.sequence === saveSequence) ok = await write(next.job, next.data);
      } catch(_){}
      next.resolve(ok);
    }
    active = false;
  }
  return (job, data) => new Promise(resolve => {
    if (pending) pending.resolve(false);
    pending = {job, data, resolve};
    if (!active) drain();
  });
}
export let writeApp;
export let writeStorage;
export let writeFolder;

/** 存進程式內：儲存庫為主，舊格式為輔。 */
async function saveInApp(job, workspace){
  await opening;
  let local = false;
  if (!store || sizeOf(workspace) <= LEGACY_LIMIT){
    try {
      const data = JSON.stringify(workspace);
      localStorage.setItem(LS_KEY, data);
      local = localStorage.getItem(LS_KEY) === data;
      if (local) legacyMark = mark(data);
    } catch(_){}
  }
  if (!store) return local;
  await store.save({ ...workspace, legacyMark, legacyComplete: local });
  return true;
}
/** 寫入通常只要幾毫秒；超過這個時間才顯示「儲存中」，免得每次停筆都閃一下。 */
const SHOW_SAVING_AFTER = 250;

export async function persist({manual = false, closing = null, switching = false} = {}){
  const job: any = { manual, sequence:++saveSequence, edit:editSequence, file:activeFile(), folder:dirHandle, closing };
  // 切回內建文件仍需回報其他使用者稿的寫入；編輯內建時則保留「暫時修改」。
  const showStatus = switching || !isBuiltinFile(job.file);
  clearSaveNotice();
  saveNeeded = true;
  let workspace;
  try {
    if (saveComposing() || (mathEditEl && !pendingLocalEditSource())) throw new Error('pending input');
    lastSaveTime = Math.max(Date.now(), lastSaveTime + 1);
    workspace = captureWorkspace(lastSaveTime);
  } catch(_){
    if (showStatus) Workbench.markDirty();
    notifySave(TT('未儲存，請先確認目前輸入再重試','Not saved. Check your current input and retry.'));
    return false;
  }
  try { job.storage = window.storage; } catch(_){ job.storageBlocked = true; }
  let inApp = false;
  const waiting = setTimeout(() => {
    if (showStatus && saveIsCurrent(job)) savingStatus(inApp && job.folder
      ? TT('程式內完成，資料夾寫入中…','In app: done. Writing folder…')
      : TT('儲存中…','Saving…'));
  }, SHOW_SAVING_AFTER);
  const [local, storage, folder] = await Promise.all([
    writeApp(job, workspace).then(ok => (inApp = ok)),
    job.storage ? writeStorage(job, workspace) : !job.storageBlocked,
    job.folder ? writeFolder(job, workspace) : null,
  ]);
  clearTimeout(waiting);
  if (!saveIsCurrent(job)) return false;
  const app = local && storage;
  saveNeeded = !app || folder === false;
  if (saveNeeded){
    const status = (app ? TT('程式內完成','In app: done') : TT('程式內儲存失敗','In app: failed')) +
      (folder === null ? '' : folder ? TT('，資料夾完成',', folder: done') : TT('，資料夾失敗',', folder: failed'));
    if (showStatus) savingStatus(status);
    notifySave(status + (job.hint || TT('。請重試或匯出備份。','. Retry or export a backup.')));
    return false;
  }
  if (showStatus){
    Workbench.markSaved();
    if (manual) notifySave(folder ? TT('已儲存(瀏覽器 + 資料夾)','Saved (browser + folder)') : TT('已儲存至瀏覽器','Saved in browser'));
  }
  return true;
}
export async function restore(){
  const timestamp = item => Number.isSafeInteger(item?.savedAt) ? item.savedAt : 0;
  await opening;
  let saved = null;
  try { saved = store && await store.load(); }
  catch(error){ console.error('[EKdelta] 讀取文件儲存庫失敗', error); }
  const stored = saved;
  let text = null, legacy = null;
  try {
    text = localStorage.getItem(LS_KEY);
    const local = JSON.parse(text);
    if (Array.isArray(local?.files)) legacy = local;
  } catch(_){}
  /* 舊格式那一份被別人改過（舊版 EKdelta，或嵌入的網頁換了使用者的資料），以它為準。
     它原本就完整時，缺少的文件代表真的被移除，不可補回；裝不下而不完整時才補。 */
  const edited = legacy && stored && (timestamp(legacy) > timestamp(stored) || stored.legacyMark !== mark(text));
  if (legacy && !stored) saved = legacy;
  else if (edited) saved = stored.legacyComplete ? legacy : keepMissing(legacy, stored);
  try {
    if (window.storage){
      const r = await window.storage.get(LS_KEY);
      const remote = r && r.value && JSON.parse(r.value);
      if (Array.isArray(remote?.files) && (!saved || timestamp(remote) >= timestamp(saved))) saved = remote;
    }
  } catch(_){}
  legacyMark = mark(text);
  lastSaveTime = Math.max(timestamp(saved), timestamp(stored));
  restoredFromLegacy = !!saved && saved !== stored;
  return saved;
}
/** 舊格式裝不下大的工作區，所以它缺少的文件不代表被刪除；補回來，不讓任何一份消失。 */
function keepMissing(primary, other){
  const ids = new Set(primary.files.map(f => f.id));
  return { ...primary, files:[...primary.files, ...other.files.filter(f => !ids.has(f.id))] };
}
/** 恢復原廠：清空程式內的所有副本。 */
export async function clearInApp(){
  await opening;
  if (store) await store.clear();
  legacyMark = '';
}
export function saveNow(manual){
  clearTimeout(saveTimer);
  /* 自動存檔碰到還沒選好的注音：晚一點再存，不必跳提示。 */
  if (!manual && saveComposing()){ setSaveTimer(setTimeout(saveNow, 1200)); return Promise.resolve(false); }
  const builtin = isBuiltinFile(activeFile());
  const result = persist({manual:!!manual});
  if (builtin){
    Workbench.markDirty();
    if (manual) toast(TT('內建文件的修改只保留到切換文件','Built-in document edits last only until you switch files'));
    return Promise.resolve(false);
  }
  return result;
}
export function commitCurrent(){ const f = activeFile(); if (f) f.content = losslessContentForActive('commit'); }
export async function folderPermOK(h, ask){
  if (!h) return false;
  try {
    if (await h.queryPermission({ mode:'readwrite' }) === 'granted') return true;
    if (ask) return (await h.requestPermission({ mode:'readwrite' })) === 'granted';
  } catch(_){}
  return false;
}
/* CP12:讀取用的權限檢查 — 匯出 PDF 只需要「讀」;readwrite 已授權時
   read 查詢同樣回 granted,故此檢查嚴格寬鬆於舊的 readwrite 查詢。 */
export async function readPermOK(h){
  if (!h) return false;
  try { return (await h.queryPermission({ mode:'read' })) === 'granted'; } catch(_){ return false; }
}
/* CP12:趁「使用者手勢」補請求讀取授權。瀏覽器重啟後 FSA 授權會退回
   prompt,而 findFolderFile 只做安靜查詢 — 這正是「連結過資料夾、
   下次匯出 PDF 卻整份佔位框」的根因;匯出入口先呼叫本函式即可喚起授權框。 */
export async function ensureReadPerm(h){
  if (!h) return false;
  try {
    if (await h.queryPermission({ mode:'read' }) === 'granted') return true;
    return (await h.requestPermission({ mode:'read' })) === 'granted';
  } catch(_){ return false; }
}
export async function writeFolderFile(handle, name, content){
  if (handle !== dirHandle) throw new Error('folder changed');
  const fh = await handle.getFileHandle(name, { create:true });
  const w = await fh.createWritable();
  try {
    if (handle !== dirHandle || await w.write(content) === false || handle !== dirHandle)
      throw new Error('write failed');
    if (await w.close() === false) throw new Error('close failed');
  } catch(error){
    try { await w.abort(); } catch(_){}
    throw error;
  }
}
/* 這個資料夾裡已經寫好的內容：只重寫有變的檔案。換資料夾就重來。 */
let folderWritten = { handle:null, files:new Map(), indexAt:0 };
/** 工作區很大時，總索引檔不必每次停筆都重寫；各份 .md 仍然即時更新。 */
const INDEX_ALWAYS_BELOW = 2_000_000, INDEX_EVERY = 60_000;
let indexTimer = 0;
export async function syncToFolder(job, workspace){
  const handle = job.folder;
  if (!await folderPermOK(handle, false)){
    job.hint = TT('。請重新授權資料夾。','. Grant folder access again.');
    return false;
  }
  // 在任何寫入前檢查同名，包括過濾無效字元後才會撞名的檔案。
  const names = new Set(['ekdeta-data.json']);
  for (const f of workspace.files){
    const key = safeName(f.name).normalize('NFC').toLowerCase();
    if (names.has(key)){
      job.hint = TT('。檔名重複，請先改名。','. Rename duplicate files first.');
      return false;
    }
    names.add(key);
  }
  if (folderWritten.handle !== handle) folderWritten = { handle, files:new Map(), indexAt:0 };
  const written = folderWritten;
  for (const f of workspace.files){
    const name = safeName(f.name);
    if (written.files.get(name) === f.content && job.closing !== f.id) continue;
    written.files.delete(name);
    await writeFolderFile(handle, name, f.content);
    written.files.set(name, f.content);
  }
  if (job.closing !== null){
    // 關閉後程式內副本會移除；先重讀磁碟上這一份，不用會吃掉 BOM 的 File.text()。
    const f = workspace.files.find(item => item.id === job.closing);
    if (!f || handle !== dirHandle) return false;
    const fh = await handle.getFileHandle(safeName(f.name));
    const bytes = await (await fh.getFile()).arrayBuffer();
    if (new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes) !== f.content) return false;
  }
  clearTimeout(indexTimer);
  const wait = written.indexAt + INDEX_EVERY - Date.now();
  if (sizeOf(workspace) <= INDEX_ALWAYS_BELOW || job.manual || job.closing !== null || wait <= 0){
    await writeFolderFile(handle, 'ekdeta-data.json', JSON.stringify(workspace, null, 2));
    written.indexAt = Date.now();
  } else indexTimer = setTimeout(() => { if (dirHandle === handle) persist(); }, wait);
  return handle === dirHandle;
}
export function persistentUserFiles(){
  return files.filter(f => !isBuiltinFile(f)).map(f => ({
    id:f.id, name:f.name,
    content:String(f.id === activeId ? losslessContentForActive('persistent') : (f.content == null ? '' : f.content)),
  }));
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setDirHandle(value) { dirHandle = value; return value; }
export function setSaveNeeded(value) { saveNeeded = value; return value; }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
FS_OK = typeof window.showDirectoryPicker === 'function';
window.addEventListener('compositionstart', e => {
  if (editor.contains((e.target as any)) || e.target === srcview || (e.target as HTMLElement).id === 'pe-text'){
    composingHost = e.target;
    editSequence++;
    clearSaveNotice();
    Workbench.markDirty();
  }
}, true);
window.addEventListener('compositionend', e => {
  if (e.target !== composingHost) return;
  composingHost = null;
  clearTimeout(saveTimer);
  setSaveTimer(setTimeout(saveNow, 1200));
}, true);
window.addEventListener('beforeunload', e => {
  if (!saveNeeded && !saveComposing()) return;
  e.preventDefault();
  e.returnValue = true;
});
writeApp = serialWriter(saveInApp);
writeStorage = serialWriter(async (job, workspace) => {
  const data = JSON.stringify(workspace);
  const receipt = await job.storage.set(LS_KEY, data);
  if (receipt === false || receipt === null) return false;
  if (typeof job.storage.get === 'function') return (await job.storage.get(LS_KEY))?.value === data;
  return receipt !== undefined;
});
writeFolder = serialWriter(syncToFolder);
}
