import { activeFile, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { losslessActiveNormalized } from '../document/lossless-bridge.ts';
import { texProof } from './proof-state.ts';
import { scheduleRenderedViewCenterX, syncViewZoomGeometry } from '../layout/zoom.ts';
import { srcSyncMirrorGeometry, srcTrackLayout } from '../source/mirror.ts';
import { commitCurrent } from '../storage/workspace.ts';

/* ============================================================================
 * cp171-56-split — 國際論文管線 · 左 Markdown ／ 右真實 PDF 分割版面
 *
 * v5.0 重寫（見 DECISION-v5.0.md）。v4.x 的錯誤：只改 #editor 的 CSS 讓它
 * 「看起來」不那麼像論文，但底層 document mode 仍是 revtex，而 revtex 屬於
 * 這個 app 原生的「論文模式」家族——只要還在那個家族，body.papermode 就會
 * 加上去，每一個區塊的點擊都會被 activate() 導去浮動的「編輯段落」彈窗
 * （原始碼第 6353 行），不是一般 Markdown 的 inline 編輯。這是使用者截圖
 * 抓到的東西：CSS 改了，但互動行為沒變，因為根本沒進到底層的模式判斷。
 *
 * v5.0 的做法：**完全不碰 settings.theme／settings.cp170Mode。**
 * 左半永遠是使用者當下所在的原生模式（正常情況下就是 markdown），CP171
 * 不做任何 CSS 覆蓋、不做任何模式切換。四組實測（見 DECISION-v5.0.md 第 2
 * 節）證明：純 markdown 模式下，用 CP171 自己的 fenced-yaml 慣例（不是原生
 * revtex-* fence 語法）寫 frontmatter，失焦後有語法高亮、標題與段落完全正常，
 * 而且點擊不會跳彈窗——因為 papermode 從頭到尾就是 false。
 *
 * 觸發方式也因此改變：不再靠切換 Theme／Mode 進入 CP171，而是一個獨立於
 * 主題選單的按鈕（K.toggleSplit()，只寫 settings.cp171.splitOpen，規約 R1）。
 * 按下去只做兩件事：開／關右側 PDF 面板、讀取當前文件的 canonical Markdown
 * 文字——跟原生 theme/mode 完全無關。
 *
 * 三條紅線（DECISION-v3.0.md）在 v5.0 下的滿足方式：
 *   A  能打字 → 左半是未經修改的原生 markdown 編輯器，本來就能打字
 *   B  所見即所得 → 右半是 pdfLaTeX 真編譯出的 PDF
 *   C  左側必須是 Markdown → 現在是真的「是」，不是 CSS 化妝成的「像」
 *
 * 對宿主的影響（可逆，關閉即完全回原狀）：
 *   1. body 加 class `cp171-split`（只用來控制右側面板的版面配置）
 *   2. 在 #main（flex 容器）加一個 flex 子節點當右半
 *   3. 一個獨立的浮動觸發按鈕（不放在任何選單裡，永遠可見）
 * 不修改 #editor／#scroller 的任何樣式、不隱藏 #revtex-wysiwyg（因為根本
 * 不會進入 revtex 主題，那個節點维持原生的預設隱藏狀態，CP171 不用管它）。
 *
 * 單一排程者原則不變（v4.0 修正過的競態問題）：orch 是唯一發編譯請求的
 * 地方，本模組只訂閱 orch:state／orch:result 事件來畫面。
 * ========================================================================== */

let K;

const PANE_ID = 'cp171-right-pane';
const BTN_ID  = 'cp171-left-toggle';

const CSS = `
/* 分割模式下左半只需要讓出空間給右半，不動 #editor 本身任何樣式——
   它現在就是普通的原生編輯器，不需要化妝也不需要拉回畫面。 */
body.cp171-split #scroller{flex:1 1 auto;min-width:320px}

#${PANE_ID}{display:flex;flex-direction:column;flex:0 0 var(--cp171-split,48%);
  min-width:300px;max-width:75%;border-left:1px solid var(--border,rgba(128,128,128,.34));
  background:var(--bg-panel,#f4f5f7);min-height:0}
#${PANE_ID} .cp171-rp-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;
  padding:7px 9px;border-bottom:1px solid var(--border,rgba(128,128,128,.28));
  font:11px/1.3 var(--font-ui,ui-sans-serif,system-ui,sans-serif);color:var(--text-strong,inherit)}
#${PANE_ID} button{height:26px;padding:0 9px;border:1px solid var(--border,rgba(128,128,128,.4));
  border-radius:var(--mac-radius-control,8px);background:var(--bg,transparent);color:inherit;
  font:650 11px/1 var(--font-ui,inherit);cursor:pointer;white-space:nowrap}
/* ---------- 按鈕互動回饋（Apple Design 標準 1 / Emil 標準 8）----------
 * ★ hover 必須用 @media (hover: hover) and (pointer: fine) 閘門：
 *   觸控裝置沒有真正的 hover，未閘門的 :hover 在點過之後會「黏住」，
 *   看起來像那顆按鈕還被選著。
 * ★ 按壓回饋要在 pointer-down 當下就出現（:active），不能等 click。
 *   先前只有 :hover 沒有 :active——滑鼠按下去到放開之間完全沒有反應，
 *   在「這顆按鈕會觸發數秒編譯」的情境下，使用者會不確定到底按到沒有。
 * 100ms + ease-out：夠快到感覺是「即時」而非「播了一段動畫」。 */
@media (hover: hover) and (pointer: fine){
  #${PANE_ID} button:hover:not(:disabled){border-color:var(--accent,var(--ui-accent));background:var(--accent-soft,color-mix(in srgb,var(--ui-accent) 12%,transparent))}
}
@media (prefers-reduced-motion: no-preference){
  #${PANE_ID} button:not(:disabled){transition:transform var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out)),
    background-color var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out)),border-color var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out))}
}
#${PANE_ID} button:active:not(:disabled){transform:scale(0.97)}
#${PANE_ID} button:disabled{opacity:.45;cursor:default}
#${PANE_ID} button[data-primary]{border-color:var(--accent,var(--ui-accent));background:var(--accent,var(--ui-accent));color:#fff}
#${PANE_ID} .sp{flex:1}
#${PANE_ID} .cp171-rp-st{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;
  border-radius:999px;font-size:var(--fs-11);font-weight:600;white-space:nowrap}
#${PANE_ID} .cp171-rp-st::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
#${PANE_ID} .cp171-rp-st[data-s="ok"]{background:rgba(47,163,96,.15);color:#2fa360}
#${PANE_ID} .cp171-rp-st[data-s="busy"]{background:color-mix(in srgb,var(--ui-accent) 15%,transparent);color:var(--ui-accent)}
/* 編譯中的脈動：目的是 state indication（正在跑 pdfLaTeX，可能要數秒），
   屬 occasional 頻率，適用 standard animation。
   ★ 必須提供 prefers-reduced-motion 版本——持續閃爍的元素對前庭系統
   敏感的使用者是實際的不適來源，這是硬性標準而非加分項。
   減量版保留一個穩定的半透明狀態：仍能看出「這個徽章跟其他狀態不同」，
   但不再有持續動作。 */
@media (prefers-reduced-motion: no-preference){
  #${PANE_ID} .cp171-rp-st[data-s="busy"]::before{animation:cp171sp 1s ease-in-out infinite}
}
@media (prefers-reduced-motion: reduce){
  #${PANE_ID} .cp171-rp-st[data-s="busy"]::before{opacity:.55}
}
#${PANE_ID} .cp171-rp-st[data-s="warn"]{background:rgba(212,150,45,.16);color:#c9862a}
#${PANE_ID} .cp171-rp-st[data-s="err"]{background:rgba(214,80,80,.16);color:#d05050}
#${PANE_ID} .cp171-rp-st[data-s="idle"]{background:rgba(128,128,128,.15);opacity:.8}
@keyframes cp171sp{0%,100%{opacity:1}50%{opacity:.2}}
#${PANE_ID} .cp171-rp-note{font:var(--fs-11)/1.4 var(--font-mono,ui-monospace,monospace);
  color:var(--text-muted,#888);flex:1 0 100%;word-break:break-word}
#${PANE_ID} .cp171-rp-stage{flex:1;min-height:0;background:#525659;position:relative}
#${PANE_ID} iframe{width:100%;height:100%;border:0;display:block}
#${PANE_ID} .cp171-rp-empty{position:absolute;inset:0;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:12px;padding:30px;text-align:center;
  color:#c9ced6;font:12px/1.75 var(--font-ui,ui-sans-serif,system-ui,sans-serif)}
#${PANE_ID} .cp171-rp-empty strong{font-size:var(--fs-14);color:#eef1f5}
#${PANE_ID} .cp171-rp-empty p{margin:0;max-width:34em}
#${PANE_ID} .cp171-rp-empty code{background:rgba(255,255,255,.13);padding:1px 5px;border-radius:4px;font-size:11px}
#${PANE_ID} .cp171-rp-log{flex:0 0 auto;max-height:26%;overflow:auto;margin:0;padding:8px 10px;
  background:#15171c;color:#e6a5a5;font:var(--fs-11)/1.5 var(--font-mono,ui-monospace,monospace);
  white-space:pre-wrap;border-top:1px solid rgba(255,255,255,.08)}
#${PANE_ID} .cp171-rp-log[hidden]{display:none}
#${PANE_ID} .cp171-rp-logwrap{position:relative;flex:0 0 auto;display:flex;min-height:0}
#${PANE_ID} .cp171-rp-logwrap[hidden]{display:none}
#${PANE_ID} .cp171-rp-logwrap>pre{flex:1;min-width:0}
#${PANE_ID} #cp171-rp-logclose{position:absolute;top:5px;right:7px;z-index:2;
  width:20px;height:20px;line-height:1;padding:0;display:flex;align-items:center;justify-content:center;
  border:1px solid var(--border,rgba(128,128,128,.4));border-radius:var(--mac-radius-small,6px);
  background:var(--bg-panel,var(--bg-editor,transparent));color:var(--text-muted,#888);
  font-size:var(--fs-14);cursor:pointer;opacity:.75}
#${PANE_ID} #cp171-rp-logclose:hover{opacity:1;color:var(--text-strong,inherit)}

/* 拖曳分隔：1.2.7 起不佔寬度。以前是 5px 透明條，透出底下的白色紙面，夾在灰色工具列與
   右半邊之間像一條白線（Jason 11-08 以為是捲軸）。現在只在右半邊的分界線上疊一條 6px 的
   感應區（不蓋到左半邊的捲軸），滑鼠移上去才浮出一條 2px 的提示線。 */
#cp171-split-grip{flex:0 0 0;width:0;position:relative;z-index:6;cursor:col-resize;background:transparent}
#cp171-split-grip::before{content:"";position:absolute;top:0;bottom:0;left:0;width:6px;cursor:col-resize}
#cp171-split-grip::after{content:"";position:absolute;top:0;bottom:0;left:0;width:2px;background:color-mix(in srgb,var(--ui-accent) 45%,transparent);opacity:0;pointer-events:none}
/* 提示線的 hover 要閘門（觸控裝置上沒有 hover 概念），並加短過渡讓它浮現而不是硬跳。 */
@media (hover: hover) and (pointer: fine){
  #cp171-split-grip::after{transition:opacity var(--dur-instant) var(--ease-out)}
  #cp171-split-grip:hover::after{opacity:1}
}
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: reduce){
  #cp171-split-grip::after{transition:none}
}

/* 左半右上角的切換鈕 */
#${BTN_ID}{position:absolute;top:10px;right:14px;z-index:40;
  height:28px;padding:0 11px;border:1px solid var(--border,rgba(128,128,128,.4));
  border-radius:var(--mac-radius-control,8px);background:var(--bg-panel,rgba(255,255,255,.94));color:var(--text,inherit);
  font:650 11px/1 var(--font-ui,ui-sans-serif,system-ui,sans-serif);cursor:pointer;
  box-shadow:0 2px 10px rgba(0,0,0,.1)}
@media (hover: hover) and (pointer: fine){
  #${BTN_ID}:hover{border-color:var(--accent,var(--ui-accent));background:var(--accent-soft,color-mix(in srgb,var(--ui-accent) 14%,transparent))}
}
@media (prefers-reduced-motion: no-preference){
  #${BTN_ID}{transition:transform var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out)),
    background-color var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out)),border-color var(--mac-dur-instant,var(--dur-instant)) var(--mac-ease-out,var(--ease-out))}
}
#${BTN_ID}:active{transform:scale(0.97)}

/* 1.2.5：寬度不夠左右並排時改成上下排列（使用者在平板寬度看到編輯區被擠到 PDF
   底下、「版面設定」蓋住縮放按鈕）。左右並排至少要 320 + 5 + 300 px；不夠時檔案
   欄留在左邊，右側上半是編輯區、下半是 PDF；手機寬度再收起檔案欄。只改排列，
   不動 DOM；由 mount() 裡的 ResizeObserver 依實際可用寬度切換 class。 */
body.cp171-split.ekd-split-stack #main{display:grid!important;grid-template-columns:auto minmax(0,1fr);
  grid-template-rows:minmax(0,1fr) minmax(0,1fr)}
body.cp171-split.ekd-split-stack #sidebar{grid-row:1 / span 2;grid-column:1}
body.cp171-split.ekd-split-stack #editor-wrap{grid-row:1;grid-column:2;min-width:0!important;min-height:0}
body.cp171-split.ekd-split-stack #scroller{min-width:0!important}
body.cp171-split.ekd-split-stack #cp171-split-grip{display:none}
body.cp171-split.ekd-split-stack #${PANE_ID}{grid-row:2;grid-column:2;min-width:0!important;max-width:none!important;
  width:auto!important;border-left:0;border-top:1px solid var(--border,rgba(128,128,128,.34));min-height:0}
body.cp171-split.ekd-split-stack.ekd-split-narrow #sidebar{display:none!important}
body.cp171-split.ekd-split-stack.ekd-split-narrow #main{grid-template-columns:minmax(0,1fr)}
body.cp171-split.ekd-split-stack.ekd-split-narrow #editor-wrap,
body.cp171-split.ekd-split-stack.ekd-split-narrow #${PANE_ID}{grid-column:1}
#${BTN_ID}[data-on="1"]{border-color:var(--accent,var(--ui-accent));background:var(--accent,var(--ui-accent));color:#fff}
body.cp171-split #scroller{position:relative}
`;

let pane = null, els = null, pdfUrl = '';
let disposeSplitDrag = null;

/* ---------- 建立 ---------- */
function style(){
  if (document.getElementById('cp171-split-style')) return;
  const st = document.createElement('style');
  st.id = 'cp171-split-style';
  st.textContent = CSS;
  document.head.appendChild(st);
}

function ensure(){
  if (pane && document.getElementById(PANE_ID)) return els;
  if (disposeSplitDrag) { disposeSplitDrag(); disposeSplitDrag = null; }
  try { const i18n = K.need('i18n'); if (i18n && i18n.unwatch) i18n.unwatch(pane); } catch (_) {}
  const main = document.getElementById('main');
  const scroller = document.getElementById('scroller');
  if (!main || !scroller) return null;
  style();

  const grip = document.createElement('div');
  grip.id = 'cp171-split-grip';
  grip.setAttribute('data-cp171', '');

  pane = document.createElement('aside');
  pane.id = PANE_ID;
  pane.setAttribute('data-cp171', '');
  pane.innerHTML = [
    '<div class="cp171-rp-bar">',
    '  <span class="cp171-rp-st" id="cp171-rp-state" data-s="idle">尚未編譯</span>',
    '  <button id="cp171-rp-compile" data-primary>編譯</button>',
    '  <label style="display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-12);cursor:pointer">',
    '    <input type="checkbox" id="cp171-rp-auto" checked> 停筆自動編譯</label>',
    '  <span class="sp"></span>',
    '  <button id="cp171-rp-engine" data-primary hidden title="選取 Engine Pack 資料夾（含 busytex.wasm 等五個檔案），載入後自動編譯">載入 LaTeX 引擎</button>',
    '  <button id="cp171-rp-pdf">下載 PDF</button>',
    '  <button id="cp171-rp-tex">下載 .tex</button>',
    '  <span class="cp171-rp-note" id="cp171-rp-note"></span>',
    '</div>',
    '<div class="cp171-rp-stage" id="cp171-rp-stage">',
    /* 1.2.7（審查 F2）：同一件事以前講三次（右上角按鈕、按鈕下一行提示、這裡的大標＋兩段說明＋第二顆按鈕）。
       現在只留一句話；第二顆按鈕留著但隱藏（網站導覽 v18 還會找 #cp171-rp-init）。引擎載入後，後半句自動隱藏。 */
    '  <div class="cp171-rp-empty" id="cp171-rp-empty">',
    '    <p>停筆後，這裡會顯示編譯好的 PDF。<span class="cp171-rp-first">第一次使用先按右上角「載入 LaTeX 引擎」，選取 Engine Pack 資料夾。</span></p>',
    '    <button id="cp171-rp-init" hidden>載入 LaTeX 引擎</button>',
    '  </div>',
    '</div>',
    '<div class="cp171-rp-logwrap" id="cp171-rp-logwrap" hidden>',
    '  <button id="cp171-rp-logclose" title="關閉這則編譯訊息" aria-label="關閉這則編譯訊息">×</button>',
    '  <pre class="cp171-rp-log" id="cp171-rp-log"></pre>',
    '</div>'
  ].join('\n');

  main.appendChild(grip);
  main.appendChild(pane);

  /* 交給 i18n 層：面板文案以中文為來源，宿主切到 English 時由它依字典翻譯
     這棵子樹（狀態列會被 JS 反覆改寫，所以是持續觀察而非一次性）。 */
  try { const i18n = K.need('i18n'); if (i18n) i18n.watch(pane); } catch (_) {}

  // 左半右上角的切換鈕
  let btn = document.getElementById(BTN_ID);
  if (!btn) {
    btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.setAttribute('data-cp171', '');
    (btn as HTMLInputElement).type = 'button';
    btn.title = '在 Markdown 編輯與 REVTeX 版面設定之間切換（右半的 PDF 保持顯示）';
    btn.textContent = '版面設定';
    scroller.appendChild(btn);
    /* 按鈕放在編輯區（不在右半邊面板內），另外交給翻譯機制，英文介面才會顯示英文。 */
    try { const i18n = K.need('i18n'); if (i18n) i18n.watch(btn); } catch (_) {}
    btn.onclick = () => {
      const S = K.need('revtexSettings');
      if (!S) return;
      const on = S.toggle();
      btn.setAttribute('data-on', on ? '1' : '0');
      btn.textContent = on ? '回到編輯' : '版面設定';
    };
  }

  const $ = id => pane.querySelector('#' + id);
  els = {
    pane, grip, btn,
    state: $('cp171-rp-state'), btnCompile: $('cp171-rp-compile'),
    swAuto: $('cp171-rp-auto'), note: $('cp171-rp-note'),
    stage: $('cp171-rp-stage'), empty: $('cp171-rp-empty'),
    btnPdf: $('cp171-rp-pdf'), btnTex: $('cp171-rp-tex'), btnInit: $('cp171-rp-init'), btnEngine: $('cp171-rp-engine'),
    log: $('cp171-rp-logwrap'),
    logText: $('cp171-rp-log'),
    logClose: $('cp171-rp-logclose')
  };

  els.btnCompile.onclick = () => {
    const O = K.need('orch');
    if (window.ekdeltaJournal && O && O.state() === 'COMPILING') K.need('engine').cancel();
    else if (O) O.compile();
  };
  els.swAuto.checked = K.flags().autoCompile !== false;
  els.swAuto.onchange = () => K.setFlag('autoCompile', els.swAuto.checked);
  /* 1.2.6：載入引擎不再開大面板——按鈕直接開選資料夾視窗（要在點擊當下呼叫），
     選好就自動驗證、初始化並編譯；進度與錯誤顯示在本列的狀態與註記。 */
  const pickEngine = () => {
    const P = texProof;
    if (P && P.pickFolder) { P.pickFolder(); return; }
    const E = K.need('engine'); if (E && E.requestInit) E.requestInit();
  };
  els.btnInit.onclick = pickEngine;
  if (els.btnEngine) {
    els.btnEngine.onclick = pickEngine;
    try { const P = texProof, s0 = P && P.status ? P.status() : null; els.btnEngine.hidden = !!(s0 && s0.initialized); } catch (_) {}
  }
  if (window.ekdeltaJournal) {
    els.btnEngine.hidden = true;
    els.btnPdf.disabled = true;
    els.empty.querySelector('.cp171-rp-first').hidden = true;
  }
  els.btnPdf.onclick = () => dl('pdf');
  els.btnTex.onclick = () => dl('tex');

  // 拖曳：每個 pane 擁有自己的處理器，移除或重建時一起釋放。
  let drag = false;
  function onGripMouseDown(e) {
    drag = true; e.preventDefault(); document.body.style.userSelect = 'none';
    /* 1.1.7.4：source textarea 與著色鏡像必須從拖曳第一幀起進入同一
       geometry transaction；一般 Markdown 的昂貴置中仍保留到 mouseup。 */
    try { if (typeof srcTrackLayout === 'function') srcTrackLayout(120); } catch (_) {}
  }
  function onWindowMouseMove(e) {
    if (!drag) return;
    const rect = main.getBoundingClientRect();
    userSplit = true;   // 1.2.6：使用者自己拖過，之後不再自動調整寬度
    const w = Math.min(Math.max(rect.right - e.clientX, 300), rect.width * 0.75);
    document.documentElement.style.setProperty('--cp171-split', w + 'px');
    /* 讀取 clientWidth 會在 CSS 變數更新後強制取得當前 layout；只同步
       mirror width／scroll，不在高頻拖曳中重跑 tokenization 或 gutter。 */
    try { if (typeof srcSyncMirrorGeometry === 'function') srcSyncMirrorGeometry(false); } catch (_) {}
  }
  function onWindowMouseUp() {
    if (drag) {
      drag = false;
      document.body.style.userSelect = '';
      // mouseup 後補一般視圖置中，並由 resyncViewport() 收尾 source gutter。
      resyncViewport();
    }
  }
  grip.addEventListener('mousedown', onGripMouseDown);
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  disposeSplitDrag = () => {
    grip.removeEventListener('mousedown', onGripMouseDown);
    window.removeEventListener('mousemove', onWindowMouseMove);
    window.removeEventListener('mouseup', onWindowMouseUp);
    if (drag) { drag = false; document.body.style.userSelect = ''; }
  };

  /* ★ 這個函式裡的元素表叫 els。1.1.5.1 在這裡誤寫成 e.logClose（e 只是
     其他函式的區域變數名），每次 mount() 都拋 ReferenceError，buildPane
     在 return 之前中斷 → 編譯按鈕沒作用、左側 Markdown 不重新置中。
     現在由 realtest/ui_smoke.js 實際執行這條路徑把關。 */
  if (els.logClose) els.logClose.onclick = () => {
    if (els.log) els.log.hidden = true;
    if (els.logText) els.logText.textContent = '';
  };
  K.log.info('split', '左 Markdown ／ 右 PDF 分割版面已建立');
  return els;
}

function st(s, text){ if (els) { els.state.setAttribute('data-s', s); els.state.textContent = text; } }

/* ---------- 取得目前 Markdown（唯讀，僅供下載/顯示 map 用途，不參與排程） ---------- */
function currentMarkdown(){
  try {
    if (typeof commitCurrent === 'function') commitCurrent();
    if (typeof losslessActiveNormalized === 'function') {
      const v = losslessActiveNormalized(); if (typeof v === 'string' && v) return v;
    }
    if (typeof serialize === 'function') return serialize();
  } catch (_) {}
  return '';
}

/* ---------- 渲染 orch 送來的結果（本模組不再自己編譯，只負責畫）--------------
   單一事實來源：cp171-40-orch.js 是唯一呼叫 E.compileMarkdown() 的地方。
   v3.x 版本這裡自己維護一份 signature/schedule/watch，同時 orch 也維護一份，
   兩個排程器各自發編譯請求給同一個 busytex Worker，互相踩踏造成
   emscripten 端的 async 競態（使用者實測看到的「編譯失敗」）。
   現在改為訂閱事件；「編譯」按鈕也只是叫 orch 立刻跑一次，不自己發請求。 */
function journalButtons(enabled){
  if (!els || !window.ekdeltaJournal) return;
  els.btnPdf.disabled = !enabled;
  const arrow = els.stage.querySelector('.ekd-pv-dl');
  if (arrow) arrow.disabled = !enabled;
}
let pendingJournal = null;
function clearJournal(){
  pendingJournal = null;
  if (!els || !window.ekdeltaJournal) return;
  const PV = K.need('pdfview');
  if (PV) PV.clear(els.stage);
  els.empty.style.display = '';
  els.note.textContent = '';
  els.log.hidden = true;
  journalButtons(false);
}
async function showJournal(result){
  const e = ensure();
  const PV = K.need('pdfview');
  if (!e || !PV || !K.active()) return false;
  e.empty.style.display = 'none';
  // PDF.js 完成交換且有新畫布之後，才能允許下載這份稿件。
  pendingJournal = result;
  try {
    const shown = await PV.show(e.stage, result.compile.pdf, { onDownload: () => dl('pdf') });
    return !!(shown && pendingJournal === result && e === els && e.stage.querySelector('.ekd-pv-page canvas'));
  } finally {
    if (pendingJournal === result) {
      pendingJournal = null;
      journalButtons(false);
    }
  }
}

function renderResult(r){
  const e = ensure(); if (!e) return;
  const c = r && r.compile;

  if (!window.ekdeltaJournal && c && c.ok && c.pdf) {
    /* 1.2.4：先用內嵌 PDF.js 自己畫（37.js，沒有瀏覽器的黑色工具列，右上角有
       縮放／頁碼／下載）；它載入或繪製失敗時才退回下面原本的 <iframe>。 */
    const PV = K.need('pdfview');
    if (PV && !e.frameOnly) {
      const old = e.stage.querySelector('#cp171-rp-frame');
      if (old) old.remove();
      if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = ''; }
      if (e.empty) e.empty.style.display = 'none';
      Promise.resolve(PV.show(e.stage, c.pdf, { onDownload: () => dl('pdf') })).catch(err => {
        K.log.warn('split', 'PDF.js 無法顯示，改用瀏覽器內建檢視器：' + (err && err.message));
        e.frameOnly = true;
        try { PV.clear(e.stage); } catch (_) {}
        renderResult(r);
      });
    } else frameView();
  }
  function frameView(){
    let keepPage = 1;
    try {
      const f = e.stage.querySelector('iframe');
      if (f && f.src) { const m = f.src.match(/#.*page=(\d+)/); if (m) keepPage = Number(m[1]); }
    } catch (_) {}

    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = URL.createObjectURL(new Blob([c.pdf], { type: 'application/pdf' }));
    let frame = e.stage.querySelector('iframe');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = 'cp171-rp-frame';
      frame.setAttribute('data-cp171', '');
      frame.title = 'pdfLaTeX 編譯輸出';
      e.stage.appendChild(frame);
    }
    frame.src = pdfUrl + '#page=' + keepPage + '&view=FitH';
    if (e.empty) e.empty.style.display = 'none';

    /* 瀏覽器沒有內建 PDF 檢視器時（navigator.pdfViewerEnabled === false，
       例如某些精簡版瀏覽器、企業政策關閉、或 headless 環境），iframe 會
       完全空白而且不報任何錯——使用者只會看到「編譯成功」卻什麼都沒有。
       明確偵測並給出可執行的替代方案（下載 PDF 自行開啟）。 */
    try {
      if (navigator.pdfViewerEnabled === false) {
        let warn = e.stage.querySelector('#cp171-rp-nopdf');
        if (!warn) {
          warn = document.createElement('div');
          warn.id = 'cp171-rp-nopdf';
          warn.setAttribute('data-cp171', '');
          warn.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;'
            + 'align-items:center;justify-content:center;gap:12px;padding:30px;text-align:center;'
            + 'color:#c9ced6;font:var(--fs-13)/1.75 var(--font-ui,ui-sans-serif,system-ui,sans-serif);'
            + 'background:#525659';
          warn.innerHTML = '<strong style="font-size:var(--fs-14);color:#eef1f5">'
            + '編譯成功，但這個瀏覽器沒有內建 PDF 檢視器</strong>'
            + '<p style="margin:0;max-width:34em">PDF 已經產生（右上角「下載 PDF」可以拿到檔案），'
            + '只是無法在這裡直接顯示。用 Chrome 或 Edge 開啟這個 HTML 就能看到內嵌預覽。</p>';
          e.stage.appendChild(warn);
        }
        warn.style.display = 'flex';
      } else {
        const w = e.stage.querySelector('#cp171-rp-nopdf');
        if (w) w.style.display = 'none';
      }
    } catch (_) {}
  }

  if (c && c.ok && c.pdf) {
    let pages = '';
    const L = K.need('locate');
    if (L && c.synctex) {
      // load() 是 async（要用 DecompressionStream 解壓）；不 await 的話
      // 呼叫端無法得知是否解析成功，之後 locate.stats() 會拿到 null。
      Promise.resolve(L.load(c.synctex))
        .then(ix => { if (ix && e.note && !failing) { e.note.textContent = ix.pages + ' 頁 · ' + e.note.textContent; goodNote = e.note.textContent; } })
        .catch(() => {});
    }
    e.note.textContent = (window.ekdeltaJournal ? 'Tectonic · ' :
      (r.emit ? r.emit.engine : '') + ' · ' + (r.passes || 1) + ' 輪 · ') +
      (c.ms ? c.ms + ' ms' : '');
    if (window.ekdeltaJournal && r.emit &&
        (r.emit.bibFiles.length || r.emit.assets.some(a => !/^data:/i.test(a.src)))) {
      e.note.textContent += (typeof settings !== 'undefined' && settings.lang === 'en')
        ? ' · Imported files only. Reimport after changes.'
        : ' · 固定匯入版，外部改檔請重新匯入。';
    }
    if (/(?:^|\n)CPTNOHYPERREF(?:\r?\n|$)/.test(c.log || '')) {
      const en = typeof settings !== 'undefined' && settings && settings.lang === 'en';
      e.note.textContent += en ? ' · hyperref unavailable: preview has no live links.'
                               : ' · 缺少 hyperref，試排只顯示文字，不能點連結。';
    }
    if (c.texMatches === false) {
      e.note.textContent += ' · ';
      const link = document.createElement('a');
      link.href = 'javascript:void(0)';
      link.textContent = '⚠ main.tex 來自既有發射器（點此查看／切換）';
      link.style.cssText = 'color:inherit;text-decoration:underline;cursor:pointer';
      link.onclick = () => { const S = K.need('revtexSettings'); if (S) S.show(); };
      e.note.appendChild(link);
    }
    e.btnPdf.disabled = !!window.ekdeltaJournal; e.btnTex.disabled = false;
    goodNote = e.note.textContent; failing = false;
    /* 編譯成功就把上一次的錯誤 log 收掉。先前只在失敗時打開、成功時不處理，
       於是換一份文件編譯成功後，前一份的錯誤訊息還留在畫面上（使用者回報）。 */
    if (e.log) { e.log.hidden = true; if (e.logText) e.logText.textContent = ''; }
  } else if (c) {
    /* 1.2.5：失敗不再蓋掉畫面（使用者回報：打 $$ 還沒寫完，右邊整片變成錯誤紀錄，
       嚇一跳）。保留上一份成功的 PDF，只在狀態列寫一句白話原因；完整紀錄收在
       「看紀錄」後面。還沒有任何 PDF 時才直接打開紀錄（沒有畫面可保留）。 */
    failing = true;
    let hasPdf = false;
    try { const PV = K.need('pdfview'); if (PV && PV.stale) PV.stale(e.stage, true); hasPdf = !!(PV && PV.state && PV.state(e.stage)); } catch (_) {}
    if (!hasPdf) hasPdf = !!e.stage.querySelector('#cp171-rp-frame');
    // 介面語言：這些句子是動態組出來的，i18n 字典翻不到，所以在這裡直接依語言產生
    const en = (typeof settings !== 'undefined' && settings && settings.lang === 'en');
    let why = '';
    try {
      const D = K.need('diag'), a = D && D.analyze(c.log, r.emit && r.emit.map), x = a && a.errors && a.errors[0];
      if (x) why = (x.mdLine ? (en ? 'line ' + x.mdLine + ': ' : '第 ' + x.mdLine + ' 行附近：') : '') +
        String(en ? (x.raw || '') : (x.what || '')).replace(/^!\s*/, '').replace(/[。.]$/, '');
    } catch (_) {}
    if (!why && window.ekdeltaJournal) why = String(c.log || '').split('\n').pop().slice(0, 100);
    if (e.logText) e.logText.textContent = String(c.log || '').slice(-4000);
    e.note.textContent = en ? 'Not compiled' + (why ? ': ' + why : '') : '編譯沒過' + (why ? '（' + why + '）' : '');
    const more = document.createElement('a');
    more.href = 'javascript:void(0)'; more.className = 'cp171-rp-more'; more.textContent = en ? 'Log' : '看紀錄';
    more.onclick = () => {
      if (!e.log) return;
      e.log.hidden = !e.log.hidden;
      // 錯誤在紀錄最後面：打開時直接捲到底
      if (!e.log.hidden && e.logText) e.logText.scrollTop = e.logText.scrollHeight;
    };
    e.note.appendChild(document.createTextNode(' ')); e.note.appendChild(more);
    if (e.log) e.log.hidden = hasPdf;
  }
}

/* 1.2.5：失敗之後內容又回到上次成功的樣子（例如 Ctrl+Z 撤銷），協調器不必重編，
   這裡把錯誤提示收掉、PDF 恢復正常顯示。 */
let goodNote = '', failing = false;
function clearFailure(){
  const e = els; if (!e) return;
  try { const PV = K.need('pdfview'); if (PV && PV.stale) PV.stale(e.stage, false); } catch (_) {}
  if (e.log) e.log.hidden = true;
  if (failing && e.note) e.note.textContent = goodNote;
  failing = false;
}
function onHold(ev){
  const e = els; if (!e || !e.note) return;
  const reason = ev && ev.reason;
  if (!reason) return;
  const en = (typeof settings !== 'undefined' && settings && settings.lang === 'en');
  const EN = { '公式的 $$ 還沒有成對': 'unpaired $$', '公式還是空的': 'empty formula',
               '程式碼區塊還沒有收尾（``` 沒有成對）': 'unclosed ``` code block' };
  e.note.textContent = en ? 'Typing: ' + (EN[reason] || reason) : '輸入中：' + reason;
  failing = true;
}

const OrchState = { IDLE: '尚未編譯', DIRTY: '內容已變更', COMPILING: '編譯中…',
                    FRESH: '所見即所得', STALE: '內容已變更 · PDF 為舊版', ERROR: '編譯失敗' };
function onOrchState(payload){
  const next = payload && payload.next;
  if (els && window.ekdeltaJournal) {
    const en = typeof settings !== 'undefined' && settings.lang === 'en';
    els.btnCompile.textContent = next === 'COMPILING' ? (en ? 'Cancel' : '取消') : (en ? 'Compile' : '編譯');
    journalButtons(next === 'FRESH');
    const PV = K.need('pdfview');
    if (PV) PV.stale(els.stage, next !== 'FRESH');
  }
  /* 開始新的編譯就先清空舊 log：跨檔案切換時尤其重要。 */
  if (next === 'COMPILING') {
    const w = document.getElementById('cp171-rp-logwrap');
    const t = document.getElementById('cp171-rp-log');
    if (w) w.hidden = true;
    if (t) t.textContent = '';
  }
  if (next === 'FRESH' && failing) clearFailure();
  const map = { IDLE: 'idle', DIRTY: 'warn', COMPILING: 'busy', FRESH: 'ok', STALE: 'warn', ERROR: 'err' };
  st(map[next] || 'idle', OrchState[next] || next);
}

/* ---------- 1.2.6：引擎載入狀態（取代原本的大面板） ---------- */
function engineUi(d){
  if (window.ekdeltaJournal) return;
  const e = els; if (!e || !d) return;
  const en = (typeof settings !== 'undefined' && settings && settings.lang === 'en');
  /* 載入中、或 Mac 桌面殼已登記本機引擎（會自動載入）時，不顯示「載入 LaTeX 引擎」按鈕。 */
  const P0 = texProof, g0 = P0 && P0.getState ? P0.getState() : null;
  const registered = !!(g0 && g0.directRoot);
  if (e.btnEngine) e.btnEngine.hidden = !!d.initialized || !!d.busy || registered;
  if (d.initialized) return;                      // 就緒後交給 orch（engine:ready 會自動編譯）
  if (d.busy) {
    st('busy', en ? 'Loading engine…' : '載入引擎中…');
    if (e.note) e.note.textContent = d.progress || d.status || '';
    failing = true;
  } else if (d.kind === 'error') {
    st('err', en ? 'Engine not loaded' : '引擎載入失敗');
    if (e.note) e.note.textContent = (d.status || '') + (d.progress ? (en ? ': ' : '：') + d.progress : '');
    failing = true;
  }
}

/* ---------- 下載（用 orch 最近一次結果） ---------- */
/* 1.2.6：下載的檔名用目前文件的名稱（去掉 .md／.markdown），.tex 與 .pdf 一致，
   也和主選單「匯出 LaTeX」相同。 */
function docStem(){
  try { const f = typeof activeFile === 'function' ? activeFile() : null;
        const n = f && f.name ? String(f.name).replace(/\.(md|markdown|txt)$/i, '') : '';
        if (n) return n; } catch (_) {}
  return 'manuscript';
}
async function dl(kind){
  const O = K.need('orch');
  if (kind === 'pdf' && window.ekdeltaJournal) {
    const good = O && await O.confirmed(result => {
      blobDown(new Blob([result.compile.pdf], { type:'application/pdf' }), docStem() + '.pdf');
    });
    if (!good && typeof toast === 'function')
      toast('內容或附件已變更。請用「選擇 PDF 圖片資料夾…」匯入完整附件，再編譯。');
    return;
  }
  const last = O && ((O.getLastGood && O.getLastGood()) || (O.getLast && O.getLast()));
  if (kind === 'pdf') {
    let bytes = last && last.compile && last.compile.pdf;
    if (!bytes) { try { const p = texProof; bytes = p && p.getPdf && p.getPdf(); } catch (_) {} }
    if (!bytes) return;
    /* 目前內容編譯沒過時，下載的是上一次成功編譯的 PDF，要講清楚。 */
    if (failing && typeof toast === 'function') {
      const en = (typeof settings !== 'undefined' && settings && settings.lang === 'en');
      toast(en ? 'Downloaded the last PDF that compiled; the current text has not compiled yet.'
               : '下載的是上一次編譯成功的 PDF；目前的內容還沒編譯成功。', 3200);
    }
    return blobDown(new Blob([bytes], { type: 'application/pdf' }), docStem() + '.pdf');
  }
  /* 1.2.6：下載的是「目前內容」的 main.tex（投稿版：APS 乾淨寫法，寬公式與表格依最近一次
     編譯量到的結果寫成靜態結構），不是「最近一次成功編譯」的舊內容（C 報告 X-D）。
     與主選單「匯出 LaTeX」、.zip 專案同一個入口（18.js mainTex）。 */
  const E = K.need('emit');
  let md = '';
  try {
    if (typeof commitCurrent === 'function') commitCurrent();
    if (typeof losslessActiveNormalized === 'function') md = losslessActiveNormalized();
    if (!md && typeof serialize === 'function') md = serialize();
  } catch (_) {}
  if (E && E.mainTex && md) {
    const out = E.mainTex(md, { settings: (typeof settings !== 'undefined' ? settings : {}), purpose: 'submission' });
    return blobDown(new Blob([out.tex], { type: 'application/x-tex' }), docStem() + '.tex');
  }
  if (!last) return;
  blobDown(new Blob([last.emit.tex], { type: 'application/x-tex' }), docStem() + '.tex');
}
function blobDown(blob, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- 生命週期 ---------- */
let unsubState = null, unsubResult = null, unsubHold = null, unsubRecover = null, unsubFlag = null;
function mount(){
  if (!K.active()) return;
  if (!ensure()) return;
  document.body.classList.add('cp171-split');
  if (!unsubState) unsubState = K.on('orch:state', onOrchState);
  if (!unsubResult) unsubResult = K.on('orch:result', renderResult);
  if (!unsubHold) unsubHold = K.on('orch:hold', onHold);
  if (!unsubRecover) unsubRecover = K.on('orch:recovered', clearFailure);
  /* 1.2.5：勾選框原本只在建立右半邊時讀一次旗標；旗標被其他程式改變（例如連續
     失敗保護、外部呼叫 setFlag）後畫面不一致。改成跟著每一次旗標變化。 */
  if (!unsubFlag) unsubFlag = K.on('flag', ev => {
    if (ev && ev.key === 'autoCompile' && els && els.swAuto) els.swAuto.checked = ev.value !== false;
  });
  const O = K.need('orch');
  if (O) {
    onOrchState({ next: O.state() });
    const good = O.getLastGood && O.getLastGood(), last = O.getLast();
    if (good) renderResult(good);
    if (last && last !== good) renderResult(last);
  }
  fitLayout();
  if (!layoutObs && typeof ResizeObserver === 'function') {
    const main = document.getElementById('main');
    // 1.2.6：等下一個畫面再判斷；切換排列本身會改變尺寸，同步處理會觸發瀏覽器的
    // 「ResizeObserver loop completed with undelivered notifications」警告
    /* 1.2.6：同時監看 #scroller——它變寬變窄時（拖分隔線、切換排列、開關檔案欄）
       Markdown 頁面要重新置中、重算寬度。原本只在編輯區本身或紙張背景改變尺寸時
       才重算，外層變了編輯區卻不知道（使用者回報：內容偏一邊、被擠窄）。 */
    let lastW = -1;
    const onResize = () => requestAnimationFrame(() => {
      fitLayout();
      const sc = document.getElementById('scroller'), w = sc ? Math.round(sc.clientWidth) : 0;
      if (w !== lastW) { lastW = w; recenter(); }
    });
    if (main) { layoutObs = new ResizeObserver(onResize); layoutObs.observe(main); }
    const sc0 = document.getElementById('scroller');
    if (layoutObs && sc0) layoutObs.observe(sc0);
    /* 1.2.6：拖動視窗時，左右寬度在 resize 事件裡當場重算（resize 事件在這一格的
       版面計算之前），不等上面的監看延到下一格。原本中間那一格分隔線停在舊位置、
       左半邊吃下全部的寬度變化，下一格才平分，格式列跟著多排一次，看起來在閃。 */
    window.addEventListener('resize', fitLayout);
  }
  K.emit('split:mount', {});
  resyncViewport();
}
/* 1.2.5：依實際可用寬度決定左右並排或上下排列（見上方樣式說明）。 */
let layoutObs = null, userSplit = false;
function fitLayout(){
  try {
    const main = document.getElementById('main'), side = document.getElementById('sidebar');
    if (!main) return;
    const sideW = side && getComputedStyle(side).display !== 'none' ? side.getBoundingClientRect().width : 0;
    const full = main.getBoundingClientRect().width;
    const stackNow = document.body.classList.contains('ekd-split-stack');
    const room = full - (stackNow && document.body.classList.contains('ekd-split-narrow') ? 0 : sideW);
    /* 1.2.6：左右並排時，右半邊佔「扣掉檔案欄之後」的一半，並保證編輯區至少 MIN_L、
       PDF 至少 MIN_R；兩者放不下才上下排列。原本右半邊固定佔整個視窗的 48%（連檔案
       欄一起算），中等寬度時編輯區只剩三百多像素，格式列、狀態列與「版面設定」擠成
       一團（使用者回報）。使用者拖過分隔線就照他拖的寬度。 */
    const before = document.body.className + '|' + document.documentElement.style.getPropertyValue('--cp171-split');
    const MIN_L = 480, MIN_R = 360;
    const stack = room < MIN_L + MIN_R + 5, narrow = full < 620;
    document.body.classList.toggle('ekd-split-stack', stack);
    document.body.classList.toggle('ekd-split-narrow', stack && narrow);
    if (!stack && !userSplit) {
      const right = Math.round(Math.max(MIN_R, Math.min(room * 0.5, room - MIN_L - 5)));
      document.documentElement.style.setProperty('--cp171-split', right + 'px');
    }
    if (before !== document.body.className + '|' + document.documentElement.style.getPropertyValue('--cp171-split'))
      requestAnimationFrame(recenter);
  } catch (_) {}
}
function unmount(){
  document.body.classList.remove('cp171-split', 'ekd-split-stack', 'ekd-split-narrow');
  if (layoutObs) { layoutObs.disconnect(); layoutObs = null; window.removeEventListener('resize', fitLayout); }
  if (disposeSplitDrag) { disposeSplitDrag(); disposeSplitDrag = null; }
  try { const i18n = K.need('i18n'); if (i18n && i18n.unwatch) i18n.unwatch(pane); } catch (_) {}
  try { const PV = K.need('pdfview'); if (PV && els && els.stage) PV.clear(els.stage); } catch (_) {}
  for (const id of [PANE_ID, 'cp171-split-grip', BTN_ID]) {
    const n = document.getElementById(id);
    if (n && n.parentNode) n.parentNode.removeChild(n);
  }
  if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = ''; }
  pane = null; els = null;
  if (unsubState) { unsubState(); unsubState = null; }
  if (unsubResult) { unsubResult(); unsubResult = null; }
  for (const u of [unsubHold, unsubRecover, unsubFlag]) if (u) u();
  unsubHold = unsubRecover = unsubFlag = null; failing = false; goodNote = '';
  const S = K.need('revtexSettings'); if (S && S.close) S.close();
  resyncViewport();
}

/* ---------- 開關面板後強制重算視圖幾何 --------------------------------------
 * 使用者回報：切到國際期刊後左半沒有立刻置中，要 Command+滾輪縮放一下才會
 * 真的置中；切回 Markdown 也是同樣偏一邊。
 *
 * 根因：原生的 syncViewZoomGeometry()（19326 行）用 scroller.clientWidth
 * 算 #view-scale 的寬度與置中位移，但只在「縮放、主題切換、Source Mode
 * 退出、字型／視窗 resize、sidebar 動畫結束」這幾個原生認得的時機點被呼叫
 * （見 20575 行的 SEED_NOTES 說明）。開關 CP171 右側面板會壓縮／恢復
 * #scroller 的實際可視寬度，但這件事完全不在原生的觸發清單裡——因為
 * CP171 是後來才加的，原生程式碼寫的時候根本不知道會有這個東西存在。
 * 使用者 Cmd+滾輪縮放時之所以「突然跳回置中」，正是因為那個操作剛好觸發
 * 了 viewZoom()，而 viewZoom() 內部會呼叫 syncViewZoomGeometry()，
 * 用的是「當下」（面板已經開好、scroller 已經變窄）的正確寬度重算。
 *
 * 修法：面板開關造成的佈局變化，跟縮放、主題切換一樣，也需要主動觸發同一
 * 套重算。這兩個函式都是全域函式（實測 typeof 皆為 'function'，不像
 * setMode 那樣被關在 IIFE 裡），可以直接呼叫，不需要透過 window.__XXX__
 * 橋接。DOM 變更後立即呼叫一次，並比照原生 15301-15302 行的雙重
 * requestAnimationFrame 保險（避免瀏覽器 reflow 尚未完成時讀到舊寬度）。 */
/* 1.2.6：只重新置中與重算縮放幾何（不碰原始碼模式的鏡像），版面一改變就呼叫 */
function recenter(){
  try { if (typeof syncViewZoomGeometry === 'function') syncViewZoomGeometry(); } catch (_) {}
  try { if (typeof scheduleRenderedViewCenterX === 'function') scheduleRenderedViewCenterX(true); } catch (_) {}
  try { if (typeof srcTrackLayout === 'function' && typeof settings !== 'undefined' && settings && settings.srcmode) srcTrackLayout(120); } catch (_) {}
}
function resyncViewport(){
  const run = () => {
    try { if (typeof syncViewZoomGeometry === 'function') syncViewZoomGeometry(); } catch (_) {}
    try { if (typeof scheduleRenderedViewCenterX === 'function') scheduleRenderedViewCenterX(true); } catch (_) {}
  };
  run();
  requestAnimationFrame(() => requestAnimationFrame(run));
  /* mount／unmount 與分隔線收尾同樣會改變 source wrapping width。這是共用
     Source Mode hook；不要求 REVTeX 模組知道 mirror 的內部 DOM。 */
  try { if (typeof srcTrackLayout === 'function') srcTrackLayout(280); } catch (_) {}
}

/* v6.0：懸浮的獨立啟動按鈕整個移除（見 DECISION-v6.0.md）。使用者原話：
   「你的軟體底層可能可以做解耦、做分割，但是在這個操作介面上，不能變得
   那麼亂」——入口改回既有的「模式」選單「國際期刊 REVTeX 4.2」項目，
   由 kernel.js 的 K.enterIntlMode() 與 build.py 的補丁 P9／P10 接管那個
   選單項目的行為，不再另外浮一個按鈕。mount/unmount 仍然只看
   K.flags().splitOpen，觸發來源從「懸浮按鈕」換成「選單項目」。 */

let lastOpen = null;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
K = Journal;
K.on('orch:clear', clearJournal);
K.on('engine:cancelled', () => { if (pendingJournal) clearJournal(); });
window.addEventListener('cp169a:status', ev => engineUi(ev && (ev as any).detail));
K.on('engine:needed', () => {
  if (window.ekdeltaJournal) return;
  const e = els; if (!e) return;
  const P = texProof, s0 = P && P.status ? P.status() : null;
  if (s0 && (s0.busy || s0.kind === 'error')) { engineUi(s0); return; }
  const g1 = P && P.getState ? P.getState() : null;
  if (g1 && g1.directRoot) return;   // 桌面殼已登記本機引擎，會自動載入
  const en = (typeof settings !== 'undefined' && settings && settings.lang === 'en');
  if (e.btnEngine) e.btnEngine.hidden = false;
  st('idle', en ? 'Engine not loaded' : '尚未載入引擎');
  /* 1.2.7：不再在按鈕下方重複一行「按右上角…」，空白區已有一句話 */
  if (e.note) e.note.textContent = '';
  failing = true;
});
setInterval(() => {
  const on = !!K.flags().splitOpen;
  if (on !== lastOpen) { lastOpen = on; if (on) mount(); else unmount(); }
  else if (on && !document.getElementById(PANE_ID)) mount();
}, 700);

K.register('split', {
  version: '5.1.0',
  compile: K.gated('split.compile', () => { const O = K.need('orch'); return O ? O.compile() : null; }),
  requestCompile: () => { const O = K.need('orch'); if (O) O.touch(); },
  mount, unmount, showJournal,
  getLast: () => { const O = K.need('orch'); return O ? O.getLast() : null; },
  isFresh: () => { const O = K.need('orch'); return !!(O && O.state() === 'FRESH'); },
  paneId: PANE_ID
});
K.log.info('split', 'CP171 v5.1.0 就緒（1.1.7.4：Source Mode 分隔線幾何同步；左半仍為原生 Markdown 編輯器）');
}
