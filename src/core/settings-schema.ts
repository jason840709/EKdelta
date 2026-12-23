/* 把存檔裡的設定整理成合法的樣子。只碰資料，不碰畫面。 */
import { settings } from './state.ts';

export function cleanImageSubfolder(value){
  let v = String(value == null ? '' : value).trim().replace(/\\/g,'/');
  v = v.replace(/^(?:\.\/|\/)+|\/+$/g,'');
  const parts = v.split('/').map(x => safeName(x.trim())).filter(x => x && x !== '.' && x !== '..');
  return parts.join('/') || 'image';
}
export function cleanImageLinkPrefix(value){
  let v = String(value == null ? '' : value).trim();
  if (!v) return '';
  v = v.replace(/\\/g,'/');
  return v.replace(/\/+$/,'');
}

/* ----- 資料夾連結(File System Access API) ----- */
export const safeName = n => n.replace(/[\\/:*?"<>|]/g, '_');
export function hasCustomTwThesisLogo(){ return !!(settings.twthesisLogo && String(settings.twthesisLogo).indexOf('data:') === 0); }
export function normalizeTwThesisLogoChoice(){
  const before = settings.twthesisLogoChoice;
  const allowed = ['seal','brand','custom'];
  if (allowed.indexOf(settings.twthesisLogoChoice) < 0)
    settings.twthesisLogoChoice = hasCustomTwThesisLogo() ? 'custom' : 'seal';
  if (settings.twthesisLogoChoice === 'custom' && !hasCustomTwThesisLogo()) settings.twthesisLogoChoice = 'seal';
  return before !== settings.twthesisLogoChoice;
}
export function normalizeTwThesisLogoScale(){
  const before = settings.twthesisLogoScale;
  let n = Number(before);
  if (!Number.isFinite(n)) n = 100;
  n = Math.max(60, Math.min(140, Math.round(n / 5) * 5));
  settings.twthesisLogoScale = n;
  return before !== n;
}
export let TB_DEFAULT_ITEMS;
export let TB_TOOL_IDS;
export function normalizeToolbarItems(){
  const before = JSON.stringify(settings.toolbarItems);
  const raw = Array.isArray(settings.toolbarItems) ? settings.toolbarItems : [];
  const seen = new Set(), next = [];
  raw.forEach(id => { if (TB_TOOL_IDS.has(id) && !seen.has(id)){ seen.add(id); next.push(id); } });
  settings.toolbarItems = next.length ? next : [...TB_DEFAULT_ITEMS];
  return before !== JSON.stringify(settings.toolbarItems);
}
export const USER_FONT_SLOTS = [
  { key:'bodyLatin', target:'body',  script:'latin', alias:'Ekdeta Body Latin' },
  { key:'bodyCjk',   target:'body',  script:'cjk',   alias:'Ekdeta Body CJK' },
  { key:'paperLatin',target:'paper', script:'latin', alias:'Ekdeta Paper Latin' },
  { key:'paperCjk',  target:'paper', script:'cjk',   alias:'Ekdeta Paper CJK' },
  { key:'twthesisZhLatin',target:'twthesisZh', script:'latin', alias:'Ekdeta TW_THESIS ZH Latin' },
  { key:'twthesisZhCjk',  target:'twthesisZh', script:'cjk',   alias:'Ekdeta TW_THESIS ZH CJK' },
  { key:'twthesisEnLatin',target:'twthesisEn', script:'latin', alias:'Ekdeta TW_THESIS EN Latin' },
  { key:'twthesisEnCjk',  target:'twthesisEn', script:'cjk',   alias:'Ekdeta TW_THESIS EN CJK' },
  { key:'mono',      target:'mono',  script:'mono',  alias:'Ekdeta User Mono' },
];
export const USER_FONT_KEYS = USER_FONT_SLOTS.map(s => s.key);
export function emptyUserFonts(){
  const out = {};
  USER_FONT_KEYS.forEach(k => { out[k] = ''; });
  return out;
}
export function cleanFontSetting(v){ return typeof v === 'string' ? v.trim() : ''; }
export function normalizeUserFonts(){
  const raw = settings.userFonts && typeof settings.userFonts === 'object' ? settings.userFonts : {};
  const next: any = emptyUserFonts();
  next.bodyLatin = cleanFontSetting(raw.bodyLatin != null ? raw.bodyLatin : raw.body);
  next.bodyCjk = cleanFontSetting(raw.bodyCjk);
  next.paperLatin = cleanFontSetting(raw.paperLatin != null ? raw.paperLatin : raw.paper);
  next.paperCjk = cleanFontSetting(raw.paperCjk);
  /* CP27 的 twthesis 同時控制中／英文；遷移時兩個 Latin 槽都承接，行為不縮水。 */
  next.twthesisZhLatin = cleanFontSetting(raw.twthesisZhLatin != null ? raw.twthesisZhLatin : raw.twthesis);
  next.twthesisZhCjk = cleanFontSetting(raw.twthesisZhCjk);
  next.twthesisEnLatin = cleanFontSetting(raw.twthesisEnLatin != null ? raw.twthesisEnLatin : raw.twthesis);
  next.twthesisEnCjk = cleanFontSetting(raw.twthesisEnCjk);
  next.mono = cleanFontSetting(raw.mono);
  const before = JSON.stringify(raw), after = JSON.stringify(next);
  settings.userFonts = next;
  const toolbarChanged = typeof normalizeToolbarItems === 'function' ? normalizeToolbarItems() : false;
  const logoChanged = typeof normalizeTwThesisLogoChoice === 'function' ? normalizeTwThesisLogoChoice() : false;
  const logoScaleChanged = typeof normalizeTwThesisLogoScale === 'function' ? normalizeTwThesisLogoScale() : false;
  const oldLink = settings.imgPickedLink, oldSub = settings.imgSub;
  settings.imgPickedLink = cleanImageLinkPrefix(settings.imgPickedLink);
  settings.imgSub = cleanImageSubfolder(settings.imgSub);
  return before !== after || toolbarChanged || logoChanged || logoScaleChanged || oldLink !== settings.imgPickedLink || oldSub !== settings.imgSub;
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setTB_DEFAULT_ITEMS(value) { TB_DEFAULT_ITEMS = value; return value; }
export function setTB_TOOL_IDS(value) { TB_TOOL_IDS = value; return value; }
