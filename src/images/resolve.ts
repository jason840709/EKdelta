import { TT, isEN, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, editor, inPaperMode } from '../core/state.ts';
import { imgDirHandle, imgURLCache } from './image-state.ts';
import { findPickedFile, pickPdfImgFallback } from './pdf-sources.ts';
import { dirHandle, readPermOK } from '../storage/workspace.ts';
import { hideModal, showModal } from '../widgets/modal.ts';
import { reveal } from '../editor/offscreen.ts';

/* 共用:在已連結資料夾中依相對路徑找檔(逐層剝前綴 → 純檔名 → 獨立圖片資料夾)。
   回傳 File 或 null。渲染解析與 PDF 匯出共用同一套邏輯。 */
export async function findFolderFile(path){
  let p = String(path || '');
  try { p = decodeURIComponent(p); } catch(_){}
  p = p.replace(/^file:\/\//i, '').replace(/^\.\//, '').replace(/^\//, '');
  const parts = p.split('/').filter(Boolean);
  if (!parts.length) return null;
  if (dirHandle && await readPermOK(dirHandle)){
    for (let start = 0; start < parts.length; start++){
      try {
        let dir = dirHandle;
        for (let k = start; k < parts.length - 1; k++)
          dir = await dir.getDirectoryHandle(parts[k]);
        const fh = await dir.getFileHandle(parts[parts.length - 1]);
        return await fh.getFile();
      } catch(_){ /* 換下一層繼續找 */ }
    }
  }
  try {
    if (imgDirHandle && await readPermOK(imgDirHandle)){
      const fh = await imgDirHandle.getFileHandle(parts[parts.length - 1]);
      return await fh.getFile();
    }
  } catch(_){}
  return findPickedFile(path);   // CP12:webkitdirectory 備援清單(§6c)
}
/* CP14:圖片載入失敗一律嘗試就地復原,失敗則記入「待修復」並顯示修復橫幅。
   關鍵改動:不再因「尚未連結任何資料夾」就靜默 return —— file:// 雙擊開檔、
   圖檔被移動/改名/被雲端同步驅逐時,原生相對路徑載入會失敗且無授權可查,
   舊版於此無聲放棄。現在改為:失敗即標記壞圖 + 亮出橫幅,一鍵選圖片資料夾
   (webkitdirectory,全瀏覽器與 file:// 皆可),以 File 位元組產生 ObjectURL 復原。 */
export const brokenImgs = new Set();
export async function resolveImgFromFolder(img){
  if (img.dataset.folderTried) return;
  const p = img.getAttribute('src') || '';
  if (/^(data:|blob:)/i.test(p)) return;                   // 內嵌 / 記憶體圖:與本機檔無關
  img.dataset.folderTried = '1';
  const key = p.replace(/^file:\/\//i, '').replace(/^\.\//, '').replace(/^\//, '');
  img.dataset.osrc = key;                                  // 保留原始路徑(PDF 匯出用)
  if (imgURLCache.has(key)){ img.src = imgURLCache.get(key); markImgOK(img); return; }
  let file = null;
  try { file = await findFolderFile(key); } catch(_){}
  if (file){
    const url = URL.createObjectURL(file);
    imgURLCache.set(key, url);
    img.src = url; markImgOK(img);
  } else if (!/^https?:/i.test(p)){                        // 本機圖取不到 → 待修復
    markImgBroken(img);
  }
}
export function markImgOK(img){
  img.classList.remove('img-broken');
  brokenImgs.delete(img);
  updateImgFixBar();
}
export function markImgBroken(img){
  img.classList.add('img-broken');
  if (!img.getAttribute('alt')) img.setAttribute('alt', '圖片無法載入:' + (img.dataset.osrc || ''));
  brokenImgs.add(img);
  updateImgFixBar();
}
/* CP126-DIAG4：缺圖警告不只報數量，也提供可操作的逐檔診斷清單。
   不依賴 PDF clone／分頁座標；頁碼只從目前 paper-bg 的實際 sheet rect 判定，
   普通 Markdown 模式則回報 block 序號。相同路徑的多次引用會合併，但保留引用數。 */
export function missingImagePage(im){
  if (!inPaperMode()) return 0;
  const bg = $('#paper-bg');
  const sheets = bg ? [...bg.children] : [];
  if (!sheets.length) return 0;
  const r = im.getBoundingClientRect();
  const y = r.top + Math.max(.5, r.height / 2);
  let nearest = 0, best = Infinity;
  for (let i = 0; i < sheets.length; i++){
    const sr = sheets[i].getBoundingClientRect();
    if (y >= sr.top - 1 && y <= sr.bottom + 1) return i + 1;
    const d = y < sr.top ? sr.top - y : y - sr.bottom;
    if (d < best){ best = d; nearest = i + 1; }
  }
  return nearest;
}
/* Cheap image state shared by the notice and detailed diagnostics.
 * Only the detailed list reads block/page geometry. Preserve DOM order and
 * occurrence numbers, including loaded and remote images between failures. */
export function collectUnresolvedLocalImages(){
  return [...editor.querySelectorAll('img')].map((im, occurrence) => {
    const shownSrc = im.getAttribute('src') || '';
    const raw = (/^(?:data:|blob:)/i.test(shownSrc) ? (im.dataset.osrc || shownSrc) : shownSrc) || im.dataset.osrc || '';
    const local = !!raw && !/^(?:data:|blob:|https?:)/i.test(raw);
    const missing = im.classList.contains('img-broken') || !im.complete || !(im.naturalWidth > 0);
    return local && missing ? { im, raw, occurrence:occurrence + 1 } : null;
  }).filter(Boolean);
}
export function unresolvedLocalImages(){
  const children = [...editor.children];
  return collectUnresolvedLocalImages().map(({ im, raw, occurrence }) => {
    let path = raw;
    try { path = decodeURIComponent(path); } catch(_){ }
    path = path.replace(/^file:\/\//i, '').replace(/\\/g, '/');
    const block = im.closest('.block');
    return { im, path:path || TT('（路徑空白）','(empty path)'), alt:im.getAttribute('alt') || '',
             occurrence, block:Math.max(0, children.indexOf(block)) + 1,
             page:missingImagePage(im) };
  });
}
export function missingImageGroups(){
  const map = new Map();
  for (const row of unresolvedLocalImages()){
    const key = row.path.toLowerCase();
    let g = map.get(key);
    if (!g){ g = { path:row.path, rows:[], pages:new Set(), blocks:new Set(), alts:new Set() }; map.set(key, g); }
    g.rows.push(row);
    if (row.page) g.pages.add(row.page);
    if (row.block) g.blocks.add(row.block);
    if (row.alt) g.alts.add(row.alt);
  }
  return [...map.values()];
}
export function showMissingImageList(){
  const groups = missingImageGroups();
  if (!groups.length){ toast(TT('目前沒有缺少的本機圖片','No local images are currently missing')); return; }
  const refs = groups.reduce((n, g) => n + g.rows.length, 0);
  const items = groups.map((g, i) => {
    const pages = [...g.pages].sort((a,b) => a-b);
    const blocks = [...g.blocks].sort((a,b) => a-b);
    const where = pages.length
      ? TT(`頁面：${pages.join('、')}`, `Page(s): ${pages.join(', ')}`)
      : TT(`區塊：${blocks.join('、')}`, `Block(s): ${blocks.join(', ')}`);
    const alt = [...g.alts].slice(0, 2).join('／');
    return `<li style="margin:0 0 12px;line-height:1.55"><button type="button" class="missing-img-jump fb-btn txt" data-mi="${i}" ` +
      `style="display:block;width:100%;text-align:left;padding:8px 10px;overflow-wrap:anywhere;color:var(--text);background:var(--bg);border:1px solid var(--border)"><b>${escapeHtml(g.path)}</b>` +
      `<br><span style="font-size:12px;opacity:.78">${escapeHtml(where)}${g.rows.length > 1 ? ` · ${TT('引用','References')}: ${g.rows.length}` : ''}` +
      `${alt ? ' · alt: ' + escapeHtml(alt) : ''}</span></button></li>`;
  }).join('');
  showModal(`<h2>${TT('缺少的圖片','Missing images')}</h2>` +
    `<p style="font-size:13px;line-height:1.75">${TT(`共有 ${refs} 個缺圖引用，涉及 ${groups.length} 個檔案。點擊項目可跳到文件中的第一個位置。`,
      `${refs} missing image reference(s), covering ${groups.length} file(s). Select an item to jump to its first occurrence.`)}</p>` +
    `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px">` +
    `<button id="missing-img-copy" type="button" class="fb-btn txt" style="padding:6px 12px;color:var(--text);background:var(--bg);border:1px solid var(--border-strong)">${TT('複製路徑清單','Copy path list')}</button>` +
    `<button id="missing-img-pick" type="button" class="fb-btn txt" style="padding:6px 12px;color:var(--text);background:var(--bg);border:1px solid var(--border-strong)"><b>${TT('選擇圖片資料夾修復…','Choose image folder to fix…')}</b></button></div>` +
    `<ol style="padding-left:22px;max-height:52vh;overflow:auto;margin:0">${items}</ol>`);
  document.querySelectorAll('.missing-img-jump').forEach(btn => btn.addEventListener('click', () => {
    const g = groups[+((btn as HTMLElement).dataset.mi || 0)], row = g && g.rows[0];
    hideModal();
    if (row && row.im && row.im.isConnected){
      reveal(row.im, { block:'center', behavior:'smooth' });
      if (row.im.animate){
        row.im.animate([{outline:'4px solid #ffcc66'},{outline:'0 solid transparent'}], {duration:1400,easing:'ease-out'});
      } else {
        row.im.style.outline = '4px solid #ffcc66';
        setTimeout(() => { if (row.im) row.im.style.outline = ''; }, 1400);
      }
    }
  }));
  $('#missing-img-pick').onclick = () => { hideModal(); pickPdfImgFallback(); };
  $('#missing-img-copy').onclick = async () => {
    const text = groups.map(g => g.path).join('\n');
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch(_){ }
    if (!ok){
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch(_){ }
      ta.remove();
    }
    toast(ok ? TT('已複製缺圖路徑清單','Missing-image paths copied') : TT('無法自動複製，請手動選取清單','Could not copy automatically'));
  };
}
export function updateImgFixBar(){
  const bar = $('#img-fix-bar');
  const rows = collectUnresolvedLocalImages();
  const unresolved = new Set(rows.map(row => row.im));
  for (const im of [...brokenImgs]) if (!(im as any).isConnected || !unresolved.has((im as any))) brokenImgs.delete(im);
  rows.forEach(row => brokenImgs.add(row.im));
  const n = rows.length;
  if (n > 0){
    $('#img-fix-msg').textContent = isEN()
      ? `${n} local image(s) failed to load (files may have been moved, renamed, or evicted by cloud sync).`
      : `有 ${n} 張本機圖片無法載入(檔案可能被移動、改名或雲端同步移除)。`;
    bar.classList.add('show');
  } else bar.classList.remove('show');
}
/* 選好圖片資料夾後,主動重解析所有壞圖(不必等再次 error) */
export function reResolveBrokenImgs(){
  editor.querySelectorAll('img').forEach(im => {
    if (!im.complete || im.naturalWidth === 0 || im.classList.contains('img-broken')){
      delete im.dataset.folderTried;
      resolveImgFromFolder(im);
    }
  });
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
$('#img-fix-btn').addEventListener('click', () => pickPdfImgFallback());
$('#img-fix-list').addEventListener('click', showMissingImageList);
$('#img-fix-close').addEventListener('click', () => $('#img-fix-bar').classList.remove('show'));
$('#tpl-copy-btn').addEventListener('click', () => Workbench.createFromTemplate());   /* CP112 */
editor.addEventListener('load', e => {
  if (e.target && (e.target as HTMLElement).tagName === 'IMG') markImgOK(e.target);
}, true);
editor.addEventListener('error', e => {
  if (e.target && (e.target as HTMLElement).tagName === 'IMG') resolveImgFromFolder(e.target);
}, true);
}
