import { TT, toast } from '../core/i18n.ts';
import { Workbench } from '../core/services/workbench.ts';
import { $, editor, inPaperMode, scroller, settings } from '../core/state.ts';
import { persist } from '../storage/workspace.ts';
import { paperZoom } from './pixel-ratio.ts';

/* ============================================================
   CP125 — 頁面顯示縮放（Command/Ctrl + 滾輪）
   與 CP21「字體縮放」刻意分離：本功能只 transform 整個渲染畫面，不改字級、
   editor 排版寬度、A4 mm 幾何、分頁推移或 blocks。故 130 頁縮放後仍是 130 頁。
   #view-stage 只補捲動範圍；PDF/page geometry 與 paginatePaper 的同步量測會暫時
   suspend transform，避免 getBoundingClientRect 讀到視覺倍率。PDF clone 不包含外層
   #view-scale，因此 viewZoom 永不進入輸出成品。
   ============================================================ */
export const VZ = Object.freeze({ min:50, max:200, step:10 });
export const vzNorm = v => Math.max(VZ.min, Math.min(VZ.max,
  Math.round((Number(v) || 100) / VZ.step) * VZ.step));
export let viewZoomSuspendDepth = 0;
export function viewZoomFactor(){
  return viewZoomSuspendDepth > 0 ? 1 : vzNorm(settings.viewZoom) / 100;
}
/* CP161.1：顯示縮放的水平中心必須屬於 viewport，而不是 transform 後擴大的
   stage。CP126-DIAG5 原先只替 A4／TW_THESIS 紙張鎖中心；普通 Markdown 主題在 >100%
   時若 scrollLeft 被 Source Mode、selection reveal 或重新 mount 拉回 0，整份文件
   就會偏到右側。現在 GitHub／Night／Sepia／Blackout／Blackout Game 與 Paper／TW_THESIS
   共用同一個中心目標；只修顯示層，不動 editor 排版、A4 幾何、blocks 或 PDF。 */
export function renderedViewCenterTargetX(baseW?, stageW?){
  const cw = Math.max(1, Number(baseW) || (scroller && scroller.clientWidth) || 1);
  const stage = $('#view-stage');
  const sw = Math.max(cw, Number(stageW) || (stage && (parseFloat(stage.style.width) || stage.scrollWidth)) || cw);
  return Math.max(0, (sw - cw) / 2);
}
export function renderedViewCenterContent(){
  if (!scroller || settings.srcmode || viewZoomSuspendDepth > 0) return null;
  return inPaperMode() ? $('#paper-bg .sheet') : editor;
}
export function renderedViewCenterLockEligible(){
  if (!scroller || settings.srcmode || viewZoomSuspendDepth > 0) return false;
  if (Math.abs(viewZoomFactor() - 1) < .001) return false;
  const content = renderedViewCenterContent();
  if (!content) return false;
  /* 內容完整放得進 viewport 時，水平捲動沒有合理用途；任何偏移都視為瀏覽器
     selection/focus 的副作用。內容比 viewport 寬時仍可手動平移，但縮放、主題／
     原始碼切換與版面重建的起始位置一律先回到正中央。 */
  return content.getBoundingClientRect().width <= (scroller.clientWidth || 0) + 1.5;
}
export function centerRenderedViewX(force = false, knownTarget = null){
  if (!scroller || settings.srcmode || viewZoomSuspendDepth > 0) return false;
  const z = viewZoomFactor();
  if (Math.abs(z - 1) < .001){
    if (force && Math.abs(scroller.scrollLeft) > .5) scroller.scrollLeft = 0;
    return false;
  }
  if (!force && !renderedViewCenterLockEligible()) return false;
  const target = knownTarget == null ? renderedViewCenterTargetX() : Math.max(0, Number(knownTarget) || 0);
  if (Math.abs(scroller.scrollLeft - target) <= .5) return false;
  scroller.scrollLeft = target;
  return true;
}
export let viewZoomCenterRAF = 0, viewZoomCenterForce = false;
export function scheduleRenderedViewCenterX(force = false){
  viewZoomCenterForce = viewZoomCenterForce || !!force;
  if (viewZoomCenterRAF) return;
  viewZoomCenterRAF = requestAnimationFrame(() => {
    const must = viewZoomCenterForce;
    viewZoomCenterRAF = 0; viewZoomCenterForce = false;
    centerRenderedViewX(must);
    /* Chromium/Safari 的 selection reveal 可能排在同一幀稍後；再守一幀。 */
    requestAnimationFrame(() => centerRenderedViewX(must));
  });
}
/* 保留 CP126-DIAG5 舊測試／外部探針名稱；語意已擴充為全部渲染主題。 */
export function paperViewCenterTargetX(baseW, stageW){ return renderedViewCenterTargetX(baseW, stageW); }
export function paperViewCenterLockEligible(){ return renderedViewCenterLockEligible(); }
export function centerPaperViewX(force = false, knownTarget = null){ return centerRenderedViewX(force, knownTarget); }
export function schedulePaperViewCenterX(force = false){ return scheduleRenderedViewCenterX(force); }
/* 接下來要整份重新掛載時用：work 期間要求的計算都等到最後做一次。
   先算的話，瀏覽器得替馬上要丟掉的舊畫面，用新的版面完整排版一次。 */
let syncHeld = 0, syncWanted = false;
export function deferViewZoomSync<T>(work: () => T): T {
  syncHeld++;
  try { return work(); }
  finally { if (--syncHeld === 0 && syncWanted){ syncWanted = false; syncViewZoomGeometry(); } }
}
export function syncViewZoomGeometry(){
  if (syncHeld){ syncWanted = true; return; }
  const stage = $('#view-stage'), surface = $('#view-scale');
  if (!stage || !surface || !scroller) return;
  /* Source Mode 會 display:none #scroller；此時 clientWidth=0。舊版 ResizeObserver
     仍把 stage 寫成 1px，返回渲染模式後才重建，正是普通主題偏移的其中一個來源。 */
  if (settings.srcmode || (scroller.clientWidth || 0) <= 0) return;
  settings.viewZoom = vzNorm(settings.viewZoom);
  const z = viewZoomFactor();
  const baseW = Math.max(1, scroller.clientWidth || scroller.getBoundingClientRect().width || 1);
  surface.style.width = baseW + 'px';
  const stageW = Math.max(baseW, baseW * z);
  /* 論文先用 fill 補到固定的精細度，再縮回來（pixel-ratio.ts）。left 也會被 zoom 放大，所以要先除掉。 */
  const fill = paperZoom();
  surface.style.zoom = fill === 1 ? '' : String(fill);
  surface.style.left = ((stageW / fill - baseW) / 2) + 'px';
  surface.style.transform = z === fill ? 'none' : `scale(${z / fill})`;
  /* transform 不參與 layout，故以未縮放內容高 × z 建立真實捲動範圍。 */
  const pb = $('#paper-bg'), pg = $('#pgth-bg');
  const naturalH = Math.max(
    surface.scrollHeight || 0,
    editor ? editor.offsetTop + editor.offsetHeight : 0,
    pb && pb.style.display !== 'none' ? pb.offsetTop + pb.offsetHeight : 0,
    pg && pg.style.display !== 'none' ? pg.offsetTop + pg.offsetHeight : 0,
    1
  );
  stage.style.width = stageW + 'px';
  stage.style.height = Math.max(scroller.clientHeight || 0, naturalH * z) + 'px';
  scroller.classList.toggle('view-zoomed', z !== 1);
  /* 主題切換、Source Mode 返回、ResizeObserver 或瀏覽器 focus 導致 geometry
     重算時，所有渲染主題都先回到 viewport 正中央。內容過寬時之後仍可手動平移。 */
  if (viewZoomSuspendDepth === 0){
    centerRenderedViewX(true, z === 1 ? 0 : renderedViewCenterTargetX(baseW, stageW));
  }
  const badge = $('#view-zoom');
  if (badge){
    badge.textContent = settings.viewZoom + '%';
    badge.classList.toggle('on', settings.viewZoom !== 100);
  }
}
export function suspendViewZoomForLayout(){
  viewZoomSuspendDepth++;
  if (viewZoomSuspendDepth === 1) syncViewZoomGeometry();
  return true;
}
export function restoreViewZoomAfterLayout(token){
  if (!token || viewZoomSuspendDepth <= 0) return;
  viewZoomSuspendDepth--;
  if (viewZoomSuspendDepth === 0) syncViewZoomGeometry();
}
export function viewZoomLabel(){ return TT('頁面縮放 ','Page zoom ') + vzNorm(settings.viewZoom) + '%'; }
export function setViewZoom(next, anchor){
  const surface = $('#view-scale');
  const old = vzNorm(settings.viewZoom), val = vzNorm(next);
  if (old === val) return false;
  const renderedCenter = !settings.srcmode;
  let ux = null, uy = null;
  if (anchor && surface && scroller){
    const r = surface.getBoundingClientRect(), oz = old / 100;
    ux = (anchor.x - r.left) / oz;
    uy = (anchor.y - r.top) / oz;
  }
  settings.viewZoom = val;
  syncViewZoomGeometry();
  if (uy != null && surface && scroller){
    const r = surface.getBoundingClientRect(), nz = val / 100;
    /* 垂直仍以滑鼠位置為錨；水平遵守「文件永遠置中」，不再跟著指標漂移。 */
    if (!renderedCenter) scroller.scrollLeft += r.left + ux * nz - anchor.x;
    scroller.scrollTop  += r.top  + uy * nz - anchor.y;
  }
  if (renderedCenter) centerRenderedViewX(true);
  persist();
  Workbench.buildMenubar();
  return true;
}
export function viewZoom(dir, anchor?){
  const cur = vzNorm(settings.viewZoom);
  const next = dir === 0 ? 100 : cur + (dir > 0 ? VZ.step : -VZ.step);
  const clamped = vzNorm(next);
  if (!setViewZoom(clamped, anchor)){
    toast(dir === 0 ? TT('頁面已是 100%','Page zoom is already 100%') :
      (dir > 0 ? TT('已達最大頁面倍率','Maximum page zoom reached') :
                 TT('已達最小頁面倍率','Minimum page zoom reached')));
    return false;
  }
  toast(viewZoomLabel());
  return true;
}
export let vzWheelAccum = 0, vzWheelSign = 0, vzWheelAt = 0;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
scroller.addEventListener('wheel', e => {
  if (!(e.metaKey || e.ctrlKey) || settings.srcmode || !e.deltaY) return;
  e.preventDefault();                         // 阻止瀏覽器原生整個 UI zoom
  const sign = e.deltaY < 0 ? 1 : -1;
  const now = performance.now();
  if (sign !== vzWheelSign || now - vzWheelAt > 260){ vzWheelAccum = 0; vzWheelSign = sign; }
  vzWheelAt = now;
  const amount = Math.abs(e.deltaY) * (e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? 16 : 120);
  vzWheelAccum += amount;
  /* 離散滑鼠滾輪一格只走一級；觸控板的小 delta 累積到門檻才走一級。 */
  if (amount >= 24 || vzWheelAccum >= 24){
    vzWheelAccum = 0;
    viewZoom(sign, { x:e.clientX, y:e.clientY });
  }
}, { passive:false });
/* 當目前文件完整放得進 viewport，攔回瀏覽器 selection/focus 私自造成的水平捲動。 */
scroller.addEventListener('scroll', () => {
  if (!renderedViewCenterLockEligible()) return;
  const target = renderedViewCenterTargetX();
  if (Math.abs(scroller.scrollLeft - target) > 1) scheduleRenderedViewCenterX(false);
}, { passive:true });
editor.addEventListener('mousedown', () => scheduleRenderedViewCenterX(false), true);
editor.addEventListener('click', () => scheduleRenderedViewCenterX(false), true);
document.addEventListener('selectionchange', () => {
  const sel = getSelection();
  if (sel && sel.rangeCount && sel.anchorNode && editor.contains(sel.anchorNode)) scheduleRenderedViewCenterX(false);
});
$('#pe-text').addEventListener('focus', () => scheduleRenderedViewCenterX(false), true);
$('#view-zoom').addEventListener('click', () => viewZoom(0));
window.addEventListener('resize', () => requestAnimationFrame(syncViewZoomGeometry));
if (typeof ResizeObserver !== 'undefined'){
  const vzObserver = new ResizeObserver(() => syncViewZoomGeometry());
  vzObserver.observe(editor);
  const pb = $('#paper-bg'); if (pb) vzObserver.observe(pb);
}
window.__CP161_1_VIEW_CENTER__=Object.freeze({
  checkpoint:'CP161.1',version:'1.0.2.1',policy:'all-rendered-themes-horizontal-center',
  target:renderedViewCenterTargetX,eligible:renderedViewCenterLockEligible,
  center:centerRenderedViewX,schedule:scheduleRenderedViewCenterX,sync:syncViewZoomGeometry
});
}
