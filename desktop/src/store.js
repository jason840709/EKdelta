/* store.js — 使用者資料夾裡的東西：外殼設定、LaTeX 引擎、初次導引狀態。

   畫面程式不放這裡，一律用 App 內附的那一份（見 protocol.js）。1.3.2 以前會把 HTML 複製到
   使用者資料夾，更新 App 後仍可能載入舊畫面。那個 html/ 資料夾保留不動，只是不再讀取。
   引擎約 236 MB，放在使用者資料夾，更新 App 時不用重裝。 */
'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/* 引擎包必備檔案。清單與位元組數抄自產品 HTML 內的 EXPECTED 常數（CP169A-P2）。
   Shell 先做檔名＋大小健檢；產品 HTML 仍會再做逐檔 SHA-256 權威驗證。 */
const ENGINE_FILES = [
  { name: 'busytex.js', bytes: 271047 },
  { name: 'busytex.wasm', bytes: 32501975 },
  { name: 'busytex_pipeline.js', bytes: 33701 },
  { name: 'texlive-recommended.js', bytes: 3885771 },
  { name: 'texlive-recommended.data', bytes: 199273688 }
];

function userDir() { return app.getPath('userData'); }
function engineDir() { return path.join(userDir(), 'engine'); }
function configPath() { return path.join(userDir(), 'shell.config.json'); }
function onboardingPath() { return path.join(userDir(), 'onboarding.json'); }

function ensureDirs() {
  for (const d of [userDir(), engineDir()]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  }
}

/* ---------- 設定檔 ---------- */
function defaultConfigPath() {
  return path.join(__dirname, '..', 'resources', 'shell.config.json');
}

function loadConfig() {
  ensureDirs();
  if (!fs.existsSync(configPath())) {
    try { fs.copyFileSync(defaultConfigPath(), configPath()); } catch (e) {}
  }
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(configPath(), 'utf8')); }
  catch (e) {
    try { cfg = JSON.parse(fs.readFileSync(defaultConfigPath(), 'utf8')); } catch (e2) { cfg = {}; }
  }
  /* 缺欄位一律補預設，使用者手改壞了也不會讓 app 開不起來 */
  cfg.window = Object.assign({ width: 1280, height: 860, minWidth: 940, minHeight: 620, backgroundColor: '#f5f5f7' }, cfg.window);
  cfg.trafficLightPosition = Object.assign({ x: 9, y: 17 }, cfg.trafficLightPosition);
  cfg.chrome = Object.assign({ hideHtmlMenubar: true, hideHtmlTrafficLights: true, dragTitlebar: true }, cfg.chrome);
  cfg.engine = Object.assign({ autoLoad: true, base: './engine/', quiet: true }, cfg.engine);
  if (!Array.isArray(cfg.nativeEditRoles)) cfg.nativeEditRoles = ['cut', 'copy', 'paste'];
  return cfg;
}

/* ---------- 引擎 ---------- */
function engineStatus() {
  ensureDirs();
  const missing = [];
  const differs = [];
  let total = 0;
  for (const f of ENGINE_FILES) {
    const p = path.join(engineDir(), f.name);
    if (!fs.existsSync(p)) { missing.push(f.name); continue; }
    const st = fs.statSync(p);
    total += st.size;
    if (st.size !== f.bytes) differs.push({ name: f.name, actual: st.size, reference: f.bytes });
  }
  return {
    installed: missing.length === 0 && differs.length === 0,
    present: missing.length === 0,
    missing,
    differs,
    wrong: differs.map(d => d.name + '（' + d.actual + ' ≠ ' + d.reference + '）'),
    totalBytes: total,
    dir: engineDir()
  };
}

/* 從使用者指定的資料夾安裝引擎。允許來源是引擎資料夾本身，
   也允許是包著 engine/ 的上層資料夾（交接包常見結構）。 */
function findEngineSource(dir) {
  /* Full-only 正式線：來源資料夾必須五檔齊全且位元組數吻合。
     SHA-256 仍由產品 HTML 在載入時做第二層權威驗證。 */
  const has = d => ENGINE_FILES.every(f => { const p=path.join(d,f.name); try{return fs.existsSync(p)&&fs.statSync(p).size===f.bytes;}catch(_){return false;} });
  if (has(dir)) return dir;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const sub = path.join(dir, e.name);
    if (has(sub)) return sub;
    /* 再往下一層找（.../03_Engine_Pack/engine/） */
    let subs = [];
    try { subs = fs.readdirSync(sub, { withFileTypes: true }); } catch (e2) { continue; }
    for (const s of subs) {
      if (s.isDirectory() && has(path.join(sub, s.name))) return path.join(sub, s.name);
    }
  }
  return null;
}

/**
 * 安裝引擎。
 * @param {string}  fromDir  來源資料夾（可以是 engine/ 本身或其上兩層）
 * @param {object}  opt      { move: boolean }  move=true 時用移動，避免同一台機器留兩份 232MB
 */
function installEngine(fromDir, opt, onProgress) {
  opt = opt || {};
  const src = findEngineSource(fromDir);
  if (!src) throw new Error('這個資料夾裡找不到完整且大小正確的 Full Engine Pack（需要 5 個檔：' +
    ENGINE_FILES.map(f => f.name).join('、') + '）');
  if (path.resolve(src) === path.resolve(engineDir())) return engineStatus();
  ensureDirs();
  let done = 0;
  for (const f of ENGINE_FILES) {
    const from = path.join(src, f.name);
    const to = path.join(engineDir(), f.name);
    if (opt.move) {
      /* 跨磁碟時 rename 會失敗（EXDEV），退回「複製後刪除來源」。
         ★ 刪除只針對「我們剛剛成功複製過去的那一個檔」，
           不會去動來源資料夾裡的其他任何東西。 */
      try { fs.renameSync(from, to); }
      catch (e) { fs.copyFileSync(from, to); fs.unlinkSync(from); }
    } else {
      fs.copyFileSync(from, to);
    }
    done++;
    if (onProgress) onProgress(done, ENGINE_FILES.length, f.name);
  }
  return engineStatus();
}

function removeEngine() {
  for (const f of ENGINE_FILES) {
    const p = path.join(engineDir(), f.name);
    try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) {}
  }
  return engineStatus();
}

/* ---------- 初次使用導引 ----------
 * 導引狀態放在 userData，更新 App 不會重新跳。
 * 使用者仍可從「桌面殼 → 初始設定…」手動重新開啟。 */
function onboardingState() {
  ensureDirs();
  try {
    const x = JSON.parse(fs.readFileSync(onboardingPath(), 'utf8'));
    return Object.assign({ completed: false, completedAt: null }, x || {});
  } catch (e) {
    return { completed: false, completedAt: null };
  }
}

function markOnboardingDone(extra) {
  ensureDirs();
  const state = Object.assign({
    completed: true,
    completedAt: new Date().toISOString()
  }, extra || {});
  fs.writeFileSync(onboardingPath(), JSON.stringify(state, null, 2), 'utf8');
  return state;
}

function resetOnboarding() {
  try { if (fs.existsSync(onboardingPath())) fs.unlinkSync(onboardingPath()); } catch (e) {}
  return onboardingState();
}

module.exports = {
  ENGINE_FILES,
  userDir, engineDir, configPath, onboardingPath, ensureDirs,
  loadConfig, defaultConfigPath,
  engineStatus, installEngine, removeEngine, findEngineSource,
  onboardingState, markOnboardingDone, resetOnboarding
};
