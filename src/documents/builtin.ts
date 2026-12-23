import {
  BUILTIN_DOC_IDS,
  BUILTIN_DOC_ID_SET,
  BUILTIN_DOC_ORDER,
  SEED_REVTEX,
  isBuiltinFile,
} from '../core/builtin-files.ts';
import { TT, isEN } from '../core/i18n.ts';
import { uid } from '../core/settings-rules.ts';
import { files, setFiles } from '../core/state.ts';
import {
  LEGACY_SEED_TW_THESIS2,
  SEED_MANUAL,
  SEED_MANUAL_EN,
  SEED_NOTES,
  SEED_TW_THESIS,
  SEED_TW_THESIS_EN,
  SEED_WELCOME,
  SEED_WELCOME_EN,
} from './seeds.ts';

/* 保留舊錨點名稱。中英配對只作目前版本內建規格，不再以內容相等判定一般文件。 */
export function seedLangPairs(){
  return [
    { zh: SEED_WELCOME, en: SEED_WELCOME_EN, zhName: '歡迎使用.md',  enName: 'Welcome.md' },
    { zh: SEED_MANUAL,  en: SEED_MANUAL_EN,  zhName: '使用說明.md',  enName: 'User Manual.md' },
  ];
}
export function builtinDocSpec(kind){
  const en = isEN();
  if (kind === 'welcome') return { id:BUILTIN_DOC_IDS.welcome, builtinKind:kind,
    name:en ? 'Welcome.md' : '歡迎使用.md', content:en ? SEED_WELCOME_EN : SEED_WELCOME };
  if (kind === 'manual') return { id:BUILTIN_DOC_IDS.manual, builtinKind:kind,
    name:en ? 'User Manual.md' : '使用說明.md', content:en ? SEED_MANUAL_EN : SEED_MANUAL };
  if (kind === 'notes') return { id:BUILTIN_DOC_IDS.notes, builtinKind:kind,
    name:en ? 'Dev Notes.md' : '開發筆記.md', content:SEED_NOTES };
  if (kind === 'twthesis') return { id:BUILTIN_DOC_IDS.twthesis, builtinKind:kind,
    name:en ? 'Taiwan Thesis Template (Chinese).md' : '臺灣論文模板（中文）.md', content:SEED_TW_THESIS };
  if (kind === 'twthesisEn') return { id:BUILTIN_DOC_IDS.twthesisEn, builtinKind:kind,
    name:en ? 'Taiwan Thesis Template (English).md' : '臺灣論文模板（英文）.md', content:SEED_TW_THESIS_EN };
  if (kind === 'revtex') return { id:BUILTIN_DOC_IDS.revtex, builtinKind:kind,
    name:en ? 'International Journal Paper Template.markdown' : '國際期刊論文模板.markdown', content:SEED_REVTEX };
  return null;
}
export function makeBuiltinDocs(){
  return BUILTIN_DOC_ORDER.map(builtinDocSpec).filter(Boolean);
}
export function resetBuiltinFile(f){
  if (!isBuiltinFile(f)) return false;
  const spec = builtinDocSpec(f.builtinKind);
  if (!spec) return false;
  f.id = spec.id; f.builtinKind = spec.builtinKind; f.name = spec.name; f.content = spec.content;
  return true;
}
export function resetAllBuiltinDocs(){
  let changed = false;
  for (const f of files) if (isBuiltinFile(f)) changed = resetBuiltinFile(f) || changed;
  return changed;
}
export function seedFingerprint(s){
  let h = 0x811c9dc5;
  const text = String(s == null ? '' : s);
  for (let i = 0; i < text.length; i++){
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
/* v1 快照沒有 builtinKind，只能在「舊版啟動時固定存在的前五槽」內，以名稱 + 完整內容指紋辨識。
   為避免限制外溢，至少要同時命中三種不同舊種子才視為舊版內建文件群；單一同名／同內容使用者文件絕不移除。
   命中的未修改舊種子由新版內建文件取代；改過一字的舊文件保留為一般使用者文件，避免升級遺失資料。
   v2 快照完全不走內容判定，因此使用者日後建立同名、同內容文件也不會被套用內建限制。 */
export const LEGACY_BUNDLED_SEED_FINGERPRINTS = Object.freeze({
  '2585:534ff888':'welcome', '4168:6c415090':'welcome',
  '7730:b6e41ac9':'manual', '16875:186eae3f':'manual', '49609:ea9a40a5':'notes',
  '1549:08ecdd69':'welcome', '3159:482e3d8d':'welcome',
  '6295:ad6b7c80':'manual', '14426:2c7ef2ec':'manual', '57460:0eb3b762':'notes',
  '1612:da24761e':'welcome', '3318:25a6b72f':'welcome',
  '6655:51e20eb6':'manual', '15280:f9ceee2f':'manual', '59508:a02c1837':'notes',
  '6720:0b036d67':'manual', '15532:815b2087':'manual', '60640:f19259ad':'notes',
  '1674:c6de11d5':'welcome', '3488:93c939ad':'welcome',
  '7042:dc602e17':'manual', '16361:23490e82':'manual', '62040:416aefb5':'notes',
  /* 0.9.79／CP92：同時接受舊版來源與「版本迭代歷程」正序修正版。 */
  '1683:9f96fe68':'welcome', '3514:1424cec8':'welcome',
  '7170:b48943b9':'manual', '16610:d88740ae':'manual',
  '63182:5aeea231':'notes', '63174:86b0c60b':'notes',
});
export const LEGACY_BUNDLED_SLOT_ORDER = Object.freeze(['welcome', 'manual', 'twthesis', 'twthesis2', 'notes']);
export const LEGACY_BUNDLED_NAMES = Object.freeze({
  welcome:['歡迎使用.md', 'Welcome.md'], manual:['使用說明.md', 'User Manual.md'],
  notes:['開發筆記.md', 'Dev Notes.md'], twthesis:['臺灣論文模板.md', 'Taiwan Thesis Template.md', '臺灣論文模板（中文）.md', 'Taiwan Thesis Template (Chinese).md'],
  twthesis2:['臺灣論文 2 論文模板.md', '臺灣論文 2 Thesis Template.md'],
});
export function legacyBundledLayoutMatches(source){
  return Array.isArray(source) && source.length >= 5 && LEGACY_BUNDLED_SLOT_ORDER.every((kind, index) =>
    LEGACY_BUNDLED_NAMES[kind].includes(String((source[index] && source[index].name) || '')));
}
export function legacyBundledKind(f, index){
  if (!f || index < 0 || index >= LEGACY_BUNDLED_SLOT_ORDER.length) return null;
  const expectedKind = LEGACY_BUNDLED_SLOT_ORDER[index];
  const content = String(f.content == null ? '' : f.content);
  let kind = LEGACY_BUNDLED_SEED_FINGERPRINTS[content.length + ':' + seedFingerprint(content)] || null;
  if (!kind && content === SEED_TW_THESIS) kind = 'twthesis';
  if (!kind && content === LEGACY_SEED_TW_THESIS2) kind = 'twthesis2';
  if (kind !== expectedKind) return null;
  return LEGACY_BUNDLED_NAMES[kind].includes(String(f.name || '')) ? kind : null;
}
export function legacyBundledIndexes(source){
  /* 先要求前五槽完整符合舊版固定排列，再以內容指紋挑出仍未修改的槽位。
     這個版面證據把一次性 v1 遷移限制在真正舊工作區；一般文件即使同名、同內容也不會因單筆巧合被移除。 */
  if (!legacyBundledLayoutMatches(source)) return new Set();
  const firstByKind = new Map();
  source.slice(0, LEGACY_BUNDLED_SLOT_ORDER.length).forEach((f, index) => {
    const kind = legacyBundledKind(f, index);
    if (kind && !firstByKind.has(kind)) firstByKind.set(kind, index);
  });
  /* 至少三份仍為原始種子才確認是舊版內建群組；其餘修改過的槽位一律保留成一般文件。 */
  return firstByKind.size >= 3 ? new Set(firstByKind.values()) : new Set();
}
export function sanitizeUserFile(raw, usedIds){
  const src = raw && typeof raw === 'object' ? raw : {};
  let id = typeof src.id === 'string' ? src.id : '';
  while (!id || BUILTIN_DOC_ID_SET.has(id) || usedIds.has(id)) id = uid();
  usedIds.add(id);
  let name = typeof src.name === 'string' && src.name.trim() ? src.name : TT('未命名.md','Untitled.md');
  return { id, name, content:String(src.content == null ? '' : src.content) };
}
export function normalizeFilesWithBuiltins(rawFiles, migrateLegacy){
  const source = Array.isArray(rawFiles) ? rawFiles : [];
  const usedIds = new Set(BUILTIN_DOC_ID_SET);
  const legacyIndexes = migrateLegacy ? legacyBundledIndexes(source) : new Set();
  const userFiles = [];
  source.forEach((raw, index) => {
    if (legacyIndexes.has(index)) return;
    userFiles.push(sanitizeUserFile(raw, usedIds));
  });
  return makeBuiltinDocs().concat(userFiles);
}
export function migrateBundledSeedDocs(){
  const before = files.map(f => [f && f.id, f && f.name, f && f.content]).join('\u001f');
  setFiles(normalizeFilesWithBuiltins(files, true));
  const after = files.map(f => [f && f.id, f && f.name, f && f.content]).join('\u001f');
  return before !== after;
}
