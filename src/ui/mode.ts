import { TT, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { Workbench } from '../core/services/workbench.ts';
import { settings } from '../core/state.ts';
import { thesisVariant } from '../core/thesis-settings.ts';
import { commitMathEdit, deactivate } from '../editor/block-lifecycle.ts';
import { reflow } from '../editor/offscreen.ts';
import { commitCurrent, persist, saveComposing } from '../storage/workspace.ts';
import { exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit } from '../thesis/page-edit.ts';
import { menuDefsBase } from './menus.ts';
import {
  applyThemeFromSettingsLayer1,
  applyThemeLayer1,
  setThemeLayer1,
  setTwThesisChineseVariant,
  setTwThesisEnglishVariant,
} from './theme.ts';

const VISUALS = Object.freeze(['github','night','moss','blackout','blackoutgame']);
const MODES = Object.freeze(['markdown','paper','twthesis','twthesis-en','revtex']);

const DARK_VISUALS = new Set(['night','blackout','blackoutgame']);
const appliedPaletteProps = new Set();
let paletteCache = null;
function legacyVisual(){
  if (settings.theme==='sepia') return 'moss';   // 1.2.7：苔灰取代羊皮紙
  if (settings.theme==='blackout'||settings.theme==='blackoutgame'||settings.theme==='moss') return settings.theme;
  if (settings.theme==='github') return settings.dark ? 'night' : 'github';
  return settings.dark ? 'night' : 'github';
}
function legacyMode(){
  if (settings.theme==='paper') return 'paper';
  if (settings.theme==='twthesis') return 'twthesis';
  if (settings.theme==='twthesis-en') return 'twthesis-en';
  if (settings.theme==='revtex') return 'revtex';
  return 'markdown';
}
function ensureState(){
  if (settings.cp170VisualTheme === 'sepia') settings.cp170VisualTheme = 'moss';   // 1.2.7：苔灰取代羊皮紙
  if (!VISUALS.includes(settings.cp170VisualTheme)) settings.cp170VisualTheme = legacyVisual();
  if (!MODES.includes(settings.cp170Mode)) settings.cp170Mode = legacyMode();
  return {visual:settings.cp170VisualTheme,mode:settings.cp170Mode};
}
function scanRules(rules, out){
  for (const rule of rules || []){
    if (rule.selectorText){
      const m = rule.selectorText.trim().match(/^html\[data-theme=["']([^"']+)["']\]$/);
      if (m && VISUALS.includes(m[1])){
        const props={};
        for (let i=0;i<rule.style.length;i++){ const n=rule.style[i]; if(n.startsWith('--')) props[n]=rule.style.getPropertyValue(n).trim(); }
        out[m[1]] = Object.assign(out[m[1]]||{},props);
      }
    }
    if (rule.cssRules) scanRules(rule.cssRules,out);
  }
}
function palettes(){
  if (paletteCache) return paletteCache;
  const out={};
  for (const sheet of [...document.styleSheets]){ try{ scanRules(sheet.cssRules,out); }catch(_){} }
  paletteCache=out; return out;
}
function clearPaletteOverlay(){
  for(const p of appliedPaletteProps) document.documentElement.style.removeProperty((p as any));
  appliedPaletteProps.clear();
  document.documentElement.style.removeProperty('color-scheme');
}
function applyPaletteOverlay(){
  const {visual,mode}=ensureState();
  clearPaletteOverlay();
  document.documentElement.dataset.cp170VisualTheme=visual;
  document.body.dataset.cp170Mode=mode;
  document.body.classList.toggle('cp170-thesis-mode',mode!=='markdown');
  if (mode==='markdown') return;
  const props=palettes()[visual]||palettes().github||{};
  for(const [p,v] of Object.entries(props)){ document.documentElement.style.setProperty(p,(v as any)); appliedPaletteProps.add(p); }
  document.documentElement.style.setProperty('color-scheme',DARK_VISUALS.has(visual)?'dark':'light');
}
function effectiveMarkdownTheme(v){ return v==='night'?'night':v; }
function setVisualTheme(v){
  if(!VISUALS.includes(v))v='github';
  ensureState();
  settings.cp170VisualTheme=v;
  settings.dark=DARK_VISUALS.has(v);
  if(settings.cp170Mode==='markdown') setThemeLayer1(effectiveMarkdownTheme(v));
  else applyTheme();
  applyPaletteOverlay();
  try{persist();Workbench.buildMenubar();}catch(_){}
  return v;
}
function commitModeEdits(){
  if(saveComposing()){
    if(typeof toast==='function')toast(TT('請先完成目前的文字輸入，再切換模式。','Finish the current text input before switching modes.'));
    return false;
  }
  /* Flush the current editing host before a panel closes, a document
     settings block is inserted, or a new layout invalidates its indices. */
  if(typeof commitPaperEdit==='function')commitPaperEdit();
  if(typeof commitMathEdit==='function'&&commitMathEdit()===false)return false;
  if(typeof exitTableEdit==='function')exitTableEdit();
  if(typeof deactivate==='function')deactivate(true);
  if(typeof commitCurrent==='function')commitCurrent();
  return true;
}
function setMode(mode){
  if(!MODES.includes(mode))mode='markdown';
  if(!commitModeEdits())return ensureState().mode;
  if(mode!=='revtex'&&Journal&&Journal.flags().splitOpen)Journal.setFlag('splitOpen',false);
  ensureState();
  settings.cp170Mode=mode;
  settings.dark=DARK_VISUALS.has(settings.cp170VisualTheme);
  if(mode==='markdown') setThemeLayer1(effectiveMarkdownTheme(settings.cp170VisualTheme));
  else setThemeLayer1(mode);
  applyPaletteOverlay();
  try{persist();Workbench.buildMenubar();}catch(_){}
  return mode;
}
function modeChineseVariant(v){ if(settings.cp170Mode!=='twthesis'&&setMode('twthesis')!=='twthesis')return false; return setTwThesisChineseVariant(v); }
function modeEnglishVariant(v){ if(settings.cp170Mode!=='twthesis-en'&&setMode('twthesis-en')!=='twthesis-en')return false; return setTwThesisEnglishVariant(v); }
export function applyTheme(){ return reflow(()=>{ const r=applyThemeLayer1(); applyPaletteOverlay(); return r; }); }
export function applyThemeFromSettings(){
  ensureState();
  settings.dark=DARK_VISUALS.has(settings.cp170VisualTheme);
  if(settings.cp170Mode==='markdown'){
    const v=settings.cp170VisualTheme; settings.theme=(v==='night'?'github':v);
  }else settings.theme=settings.cp170Mode;
  const r=applyThemeFromSettingsLayer1(); applyPaletteOverlay(); return r;
}
export function setTheme(name){
  if(VISUALS.includes(name)) return setVisualTheme(name);
  if(name==='twthesis2') return setMode('twthesis');
  if(['paper','twthesis','twthesis-en','revtex'].includes(name)) return setMode(name);
  return setThemeLayer1(name);
}
export function toggleDark(){ ensureState(); return setVisualTheme(DARK_VISUALS.has(settings.cp170VisualTheme)?'github':'night'); }
function rebindSunMoon(){
  const old=document.getElementById('btn-theme');
  if(!old || old.dataset.cp170ThemeMode==='1') return old;
  const fresh=old.cloneNode(true);
  (fresh as HTMLElement).dataset.cp170ThemeMode='1';
  old.replaceWith(fresh);
  fresh.addEventListener('click',()=>toggleDark());
  return fresh;
}
function themeItems(){ const v=ensureState().visual; return [
  {t:'GitHub',cmd:()=>setVisualTheme('github'),check:v==='github'},
  {t:'Night',cmd:()=>setVisualTheme('night'),check:v==='night'},
  {t:TT('苔灰','Moss'),cmd:()=>setVisualTheme('moss'),check:v==='moss'},
  {t:'Blackout',cmd:()=>setVisualTheme('blackout'),check:v==='blackout'},
  {t:'Blackout Game',cmd:()=>setVisualTheme('blackoutgame'),check:v==='blackoutgame'},
];}
function modeItems(){ const m=ensureState().mode,variant=thesisVariant(); return [
  /* 國際論文模式時 mode 仍是 markdown（左半邊照常打 Markdown），但選單只勾目前真正的模式（1.2.7 審查 S11） */
  {t:TT('Markdown 模式','Markdown Mode'),cmd:()=>setMode('markdown'),check:m==='markdown'&&!(Journal&&Journal.isIntlMode())},
  {sep:true},
  {t:TT('臺灣論文（中文）','Taiwan Thesis (Chinese)'),cmd:()=>setMode('twthesis'),check:m==='twthesis'},
  {t:TT('　├ 電子版 1（精簡版面）','　├ Digital 1 (compact)'),cmd:()=>modeChineseVariant('compact'),check:m==='twthesis'&&variant==='compact'},
  {t:TT('　├ 電子版 2（書冊版面）','　├ Digital 2 (book)'),cmd:()=>modeChineseVariant('book'),check:m==='twthesis'&&variant==='book'},
  {t:TT('　└ 紙本版（雙面裝訂）','　└ Print (two-sided)'),cmd:()=>modeChineseVariant('print'),check:m==='twthesis'&&variant==='print'},
  {t:TT('臺灣論文（英文）','Taiwan Thesis (English)'),cmd:()=>setMode('twthesis-en'),check:m==='twthesis-en'},
  {t:TT('　├ 電子版（對稱版面）','　├ Digital (symmetric)'),cmd:()=>modeEnglishVariant(false),check:m==='twthesis-en'&&variant==='book'},
  {t:TT('　└ 紙本版（雙面書冊）','　└ Print (two-sided book)'),cmd:()=>modeEnglishVariant(true),check:m==='twthesis-en'&&variant==='print'},
  {sep:true},
  {t:TT('國際期刊 REVTeX 4.2','International Journal REVTeX 4.2'),cmd:()=>{if(Journal)Journal.enterIntlMode();else setMode('revtex');},check:!!(Journal&&Journal.isIntlMode())},
];}
export function menuDefs(){
  const defs=menuDefsBase();
  const idx=defs.findIndex(d=>d&&(d.label===TT('主題','Theme')||d.label==='主題'||d.label==='Theme'));
  if(idx<0)return defs;
  defs.splice(idx,1,{label:TT('主題','Theme'),items:themeItems()},{label:TT('模式','Mode'),items:modeItems()});
  return defs;
}

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let themeMode;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
ensureState();
settings.dark=DARK_VISUALS.has(settings.cp170VisualTheme);
window.__CP170B_THEME_MODE__=themeMode=Object.freeze({variant:'B',policy:'decoupled-theme-and-document-mode',setVisualTheme,setMode,commitEditing:commitModeEdits,state:()=>({visual:settings.cp170VisualTheme,mode:settings.cp170Mode,legacyTheme:settings.theme,dark:settings.dark,dataset:document.documentElement.dataset.theme,accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()})});
setTimeout(()=>{ try{rebindSunMoon();applyThemeFromSettings();Workbench.buildMenubar();}catch(_){} },0);
}
