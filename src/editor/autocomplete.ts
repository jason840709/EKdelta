import { caretOffsetIn, setCaret } from '../core/caret.ts';
import { mathEditEl, mathEditInfo } from '../core/edit-state.ts';
import { Workbench } from '../core/services/workbench.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, activeIndex, blocks, editor, setSuppressSel, settings, suppressSel } from '../core/state.ts';
import { serialize, structuredLocalText } from '../document/current-text.ts';
import { pushUndo } from './history.ts';
import { Editing } from '../core/services/editing.ts';
import { structuredLocalCaret } from './local-text.ts';
import { refreshBlockMathPreview, showMathPreview } from './math-preview.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { acDetectAnchor, anchorSlugs, olScanHeads } from '../markdown/headings.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { persist } from '../storage/workspace.ts';

/* ============================================================
   CP53(T14)— AutoComplete v1:數學指令/圍欄語言/emoji 補全
   潔淨室使用既有 AutoComplete 模組的行為決策:
   ・狀態機 {type, token, all, match, index} + 前綴過濾(大小寫不敏感、排序、
     唯一命中且=token 時視為無建議 — 防止面板黏著已完成的字)
   ・鍵盤導航:↓ 自 -1 起步、↑ 於 -1 不接手、PageUp/Down ±5、Home/End、
     Enter 僅在有高亮時套用(index<0 → 收面板並放行原生 Enter)、Esc 收面板
   ・顯隱時機:mousedown 面板外即收、捲動即收、每次輸入重評估
   實作為我們自己的三態(mathEdit 行內編輯/active 原始碼塊/plain 段落)。
   ============================================================ */
export const MATH_COMMANDS = ['\\alpha','\\beta','\\gamma','\\delta','\\epsilon','\\varepsilon','\\zeta','\\eta','\\theta','\\vartheta','\\iota','\\kappa','\\lambda','\\mu','\\nu','\\xi','\\pi','\\varpi','\\rho','\\varrho','\\sigma','\\varsigma','\\tau','\\upsilon','\\phi','\\varphi','\\chi','\\psi','\\omega','\\Gamma','\\Delta','\\Theta','\\Lambda','\\Xi','\\Pi','\\Sigma','\\Upsilon','\\Phi','\\Psi','\\Omega','\\frac','\\dfrac','\\tfrac','\\cfrac','\\binom','\\dbinom','\\tbinom','\\sqrt','\\sum','\\prod','\\coprod','\\int','\\iint','\\iiint','\\oint','\\lim','\\limsup','\\liminf','\\max','\\min','\\sup','\\inf','\\log','\\ln','\\lg','\\exp','\\sin','\\cos','\\tan','\\cot','\\sec','\\csc','\\arcsin','\\arccos','\\arctan','\\sinh','\\cosh','\\tanh','\\coth','\\det','\\dim','\\ker','\\deg','\\gcd','\\Pr','\\arg','\\hom','\\mathbb','\\mathbf','\\mathcal','\\mathfrak','\\mathit','\\mathrm','\\mathsf','\\mathtt','\\mathscr','\\boldsymbol','\\bm','\\text','\\textbf','\\textit','\\operatorname','\\hat','\\widehat','\\bar','\\overline','\\underline','\\vec','\\dot','\\ddot','\\tilde','\\widetilde','\\breve','\\check','\\acute','\\grave','\\mathring','\\overbrace','\\underbrace','\\overrightarrow','\\overleftarrow','\\overset','\\underset','\\stackrel','\\substack','\\to','\\gets','\\rightarrow','\\leftarrow','\\Rightarrow','\\Leftarrow','\\leftrightarrow','\\Leftrightarrow','\\longrightarrow','\\longleftarrow','\\Longrightarrow','\\Longleftarrow','\\mapsto','\\longmapsto','\\implies','\\impliedby','\\iff','\\uparrow','\\downarrow','\\Uparrow','\\Downarrow','\\updownarrow','\\nearrow','\\searrow','\\swarrow','\\nwarrow','\\hookrightarrow','\\hookleftarrow','\\rightharpoonup','\\rightleftharpoons','\\xrightarrow','\\xleftarrow','\\le','\\leq','\\leqslant','\\ge','\\geq','\\geqslant','\\ne','\\neq','\\approx','\\equiv','\\sim','\\simeq','\\cong','\\propto','\\prec','\\succ','\\preceq','\\succeq','\\ll','\\gg','\\subset','\\supset','\\subseteq','\\supseteq','\\subsetneq','\\supsetneq','\\in','\\ni','\\notin','\\mid','\\nmid','\\parallel','\\perp','\\asymp','\\doteq','\\pm','\\mp','\\times','\\div','\\cdot','\\ast','\\star','\\circ','\\bullet','\\cap','\\cup','\\sqcap','\\sqcup','\\vee','\\wedge','\\land','\\lor','\\lnot','\\neg','\\setminus','\\oplus','\\ominus','\\otimes','\\oslash','\\odot','\\dagger','\\ddagger','\\bigcap','\\bigcup','\\bigoplus','\\bigotimes','\\bigodot','\\biguplus','\\bigsqcup','\\bigvee','\\bigwedge','\\left','\\right','\\middle','\\big','\\Big','\\bigg','\\Bigg','\\langle','\\rangle','\\lceil','\\rceil','\\lfloor','\\rfloor','\\lbrace','\\rbrace','\\lvert','\\rvert','\\lVert','\\rVert','\\vert','\\Vert','\\backslash','\\infty','\\partial','\\nabla','\\forall','\\exists','\\nexists','\\emptyset','\\varnothing','\\aleph','\\hbar','\\imath','\\jmath','\\ell','\\wp','\\Re','\\Im','\\angle','\\triangle','\\square','\\top','\\bot','\\therefore','\\because','\\dots','\\cdots','\\ldots','\\vdots','\\ddots','\\prime','\\degree','\\quad','\\qquad','\\hspace','\\phantom','\\vphantom','\\hphantom','\\pmod','\\bmod','\\mod','\\not','\\cancel','\\bcancel','\\boxed','\\textcolor','\\color','\\tag','\\label','\\displaystyle','\\textstyle','\\scriptstyle','\\scriptscriptstyle','\\limits','\\nolimits','\\mathop','\\atop','\\choose','\\begin','\\end','\\\\'];
export const FENCE_LANGS = ['python','javascript','typescript','java','c','cpp','csharp','go','rust','swift','kotlin','scala','php','sql','mysql','bash','shell','sh','zsh','console','makefile','json','yaml','toml','html','css','scss','xml','latex','tex','markdown','text','r','matlab','julia','ruby','perl','diff','dockerfile'];
export const EMOJI_SET = [['smile','😄'],['smiley','😃'],['grin','😁'],['joy','😂'],['laughing','😆'],['wink','😉'],['blush','😊'],['heart_eyes','😍'],['thinking','🤔'],['neutral_face','😐'],['sweat_smile','😅'],['cry','😢'],['sob','😭'],['angry','😠'],['scream','😱'],['sleeping','😴'],['sunglasses','😎'],['smirk','😏'],['confused','😕'],['grimacing','😬'],['heart','❤️'],['broken_heart','💔'],['star','⭐'],['sparkles','✨'],['fire','🔥'],['zap','⚡'],['boom','💥'],['tada','🎉'],['confetti_ball','🎊'],['rocket','🚀'],['airplane','✈️'],['thumbsup','👍'],['thumbsdown','👎'],['ok_hand','👌'],['clap','👏'],['wave','👋'],['pray','🙏'],['muscle','💪'],['point_right','👉'],['point_left','👈'],['eyes','👀'],['brain','🧠'],['bulb','💡'],['book','📖'],['books','📚'],['memo','📝'],['pencil','✏️'],['clipboard','📋'],['calendar','📅'],['clock','🕐'],['hourglass','⏳'],['chart_with_upwards_trend','📈'],['chart_with_downwards_trend','📉'],['bar_chart','📊'],['bug','🐛'],['wrench','🔧'],['hammer','🔨'],['gear','⚙️'],['lock','🔒'],['unlock','🔓'],['key','🔑'],['mag','🔍'],['link','🔗'],['paperclip','📎'],['pushpin','📌'],['bell','🔔'],['mega','📣'],['envelope','✉️'],['email','📧'],['package','📦'],['file_folder','📁'],['open_file_folder','📂'],['floppy_disk','💾'],['computer','💻'],['keyboard','⌨️'],['printer','🖨️'],['phone','📱'],['camera','📷'],['check','✔️'],['white_check_mark','✅'],['x','❌'],['heavy_exclamation_mark','❗'],['question','❓'],['warning','⚠️'],['no_entry','⛔'],['recycle','♻️'],['arrow_right','➡️'],['arrow_left','⬅️'],['arrow_up','⬆️'],['arrow_down','⬇️'],['arrows_counterclockwise','🔄'],['100','💯'],['coffee','☕'],['pizza','🍕'],['beer','🍺'],['cake','🍰'],['apple','🍎'],['sun','☀️'],['moon','🌙'],['cloud','☁️'],['rain_cloud','🌧️'],['snowflake','❄️'],['rainbow','🌈'],['earth_asia','🌏'],['dog','🐶'],['cat','🐱'],['panda_face','🐼'],['penguin','🐧'],['turtle','🐢'],['flag_tw','🇹🇼'],['crown','👑'],['gift','🎁'],['trophy','🏆'],['medal','🏅'],['dart','🎯'],['game_die','🎲'],['musical_note','🎵'],['art','🎨'],['scissors','✂️'],['bookmark','🔖'],['money_bag','💰'],['dollar','💵'],['gem','💎'],['hourglass_flowing_sand','⏳'],['stopwatch','⏱️'],['alarm_clock','⏰'],['house','🏠'],['school','🏫'],['hospital','🏥'],['car','🚗'],['bike','🚲'],['train','🚆'],['ship','🚢'],['anchor','⚓'],['seedling','🌱'],['herb','🌿'],['four_leaf_clover','🍀'],['rose','🌹'],['sunflower','🌻']];
/* --- 純函式核心(離線可測;行式抽取慣例) --- */
export function acFilter(all, token){
  const t = String(token || '').toLowerCase();
  const out = [];
  all.forEach(function(item){
    const key = (Array.isArray(item) ? item[0] : item).toLowerCase();
    if (key.indexOf(t) === 0) out.push(item);
  });
  out.sort(function(a, b){
    const ka = (Array.isArray(a) ? a[0] : a).toLowerCase();
    const kb = (Array.isArray(b) ? b[0] : b).toLowerCase();
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  if (out.length === 1){
    const only = Array.isArray(out[0]) ? out[0][0] : out[0];
    if (only.toLowerCase() === t) return [];
  }
  return out;
}
/* ===== CP56:AutoComplete v2 —— fuzzy 過濾 + 最近使用排序(T14 增補) =====
   acFilter(前綴制)原樣保留;面板呼叫改走 acRank。
   acFuzzyScore 評分:前綴 0(最佳)→ 內含 100+起始位 → 子序列 200+間隙總和;null=不匹配。
   acRank 排序:最近使用(MRU index 小=更近=更前)→ 分數 → 字典序;
   沿用 acFilter 規則:唯一命中且與 token 全等 → 回空(不彈只剩自己的面板)。
   MRU:settings.acRecent = { math/fence/emoji: [key…] } 各上限 8 筆,
   acApply 成功套用時 acRemember 記錄並 persist(),重開檔案仍記得。
   acFuzzyScore / acRank / acRecall 為純函式(行首宣告、} 獨行收尾,t17 離線抽測)。 */
export function acFuzzyScore(key, token){
  const k = String(key == null ? '' : key).toLowerCase();
  const t = String(token == null ? '' : token).toLowerCase();
  if (!t) return 0;
  if (k.indexOf(t) === 0) return 0;
  const at = k.indexOf(t);
  if (at > 0) return 100 + at;
  let i = 0, gaps = 0, last = -1;
  for (let j = 0; j < k.length && i < t.length; j++){
    if (k[j] !== t[i]) continue;
    gaps += (last < 0 ? j : j - last - 1);
    last = j; i++;
  }
  if (i < t.length) return null;
  return 200 + gaps;
}
export function acRank(all, token, recent){
  const rec = recent || [];
  const scored = [];
  all.forEach(function(item){
    const key = Array.isArray(item) ? item[0] : item;
    const sc = acFuzzyScore(key, token);
    if (sc === null) return;
    const ri = rec.indexOf(key);
    scored.push({ item: item, key: String(key).toLowerCase(), sc: sc, ri: ri < 0 ? 1e9 : ri });
  });
  scored.sort(function(a, b){
    if (a.ri !== b.ri) return a.ri - b.ri;
    if (a.sc !== b.sc) return a.sc - b.sc;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  const out = scored.map(function(x){ return x.item; });
  if (out.length === 1){
    const only = Array.isArray(out[0]) ? out[0][0] : out[0];
    if (only.toLowerCase() === String(token == null ? '' : token).toLowerCase()) return [];
  }
  return out;
}
export function acRecall(list, key, cap){
  const c = cap == null ? 8 : cap;
  const out = [key];
  (list || []).forEach(function(k){ if (k !== key && out.length < c) out.push(k); });
  return out;
}
export function acRecentList(type){
  return (settings.acRecent && settings.acRecent[type]) || [];
}
export function acRemember(type, key){
  if (!settings.acRecent) settings.acRecent = { math: [], fence: [], emoji: [] };
  settings.acRecent[type] = acRecall(settings.acRecent[type] || [], key, 8);
  persist();
}
export function acDetectMathCmd(text){
  const m = /\\([a-zA-Z]*)$/.exec(text || '');
  if (!m) return null;
  if (m.index > 0 && text[m.index - 1] === String.fromCharCode(92) && m[1] === '') return null;
  return { start: m.index, token: String.fromCharCode(92) + m[1] };
}
export function acInlineMathOpen(text){
  let open = false, i = 0;
  const s = String(text || '');
  while (i < s.length){
    const c = s[i];
    if (c === String.fromCharCode(92)){ i += 2; continue; }
    if (c === '$'){
      if (s[i + 1] === '$'){ i += 2; continue; }
      open = !open; i++; continue;
    }
    if (c === String.fromCharCode(10)){ open = false; i++; continue; }
    i++;
  }
  return open;
}
export function acDetectFenceLang(raw, caret){
  const s = String(raw || '');
  const nl = s.indexOf(String.fromCharCode(10));
  const line0end = nl < 0 ? s.length : nl;
  if (caret > line0end) return null;
  const m = /^(\s*)(```+|~~~+)/.exec(s.slice(0, line0end));
  if (!m) return null;
  const start = m[1].length + m[2].length;
  if (caret < start) return null;
  let end = caret;
  while (end < line0end && /[\w#+.-]/.test(s[end])) end++;
  const token = s.slice(start, caret);
  if (/[^\w#+.-]/.test(token)) return null;
  return { start: start, end: end, token: token };
}
export function acDetectEmoji(text){
  const m = /(?:^|[^\w:]):([a-zA-Z0-9_+-]{1,24})$/.exec(text || '');
  if (!m) return null;
  const start = (text || '').length - m[1].length - 1;
  return { start: start, token: m[1] };
}
export function acKeyNav(index, len, key){
  if (!len) return null;
  if (key === 'ArrowDown') return { index: index < 0 ? 0 : Math.min(index + 1, len - 1) };
  if (key === 'ArrowUp'){
    if (index < 0) return null;
    return { index: Math.max(index - 1, 0) };
  }
  if (key === 'PageDown') return { index: index < 0 ? 0 : Math.min(index + 5, len - 1) };
  if (key === 'PageUp'){
    if (index < 0) return null;
    return { index: Math.max(index - 5, 0) };
  }
  if (key === 'End') return { index: len - 1 };
  if (key === 'Home'){
    if (index < 0) return null;
    return { index: 0 };
  }
  if (key === 'Enter') return index >= 0 ? 'apply' : 'hide-pass';
  if (key === 'Escape') return 'hide';
  if (key === 'ArrowLeft' || key === 'ArrowRight') return 'hide-pass';
  return null;
}
/* --- 面板與狀態(DOM 層) --- */
export let tsPanel;
export let acState = null;   // {type, match, index, ctx:{kind, i?, start, end}}
export function acVisible(){ return acState !== null; }
export function acHide(){
  if (!acState) return;
  acState = null;
  tsPanel.classList.add('ts-hidden');
}
export function acItemLabel(item, type){
  if (type === 'anchor' && Array.isArray(item))   /* CP78:標題文 + slug 註記(插入值=item[1] 由 acApply 原路吃) */
    return escapeHtml(item[0]) + '<span class="ts-slug">#' + escapeHtml(item[2]) + '</span>';
  if (!Array.isArray(item)) return escapeHtml(item);
  return '<span class="ts-emo">' + item[1] + '</span>:' + escapeHtml(item[0]) + ':';
}
export function acRender(){
  if (!acState || !acState.match.length){ acHide(); return; }
  const st = acState;
  tsPanel.firstElementChild.innerHTML = st.match.map(function(item, k){
    return '<li class="' + (k === st.index ? 'active' : '') + '" data-k="' + k + '">' + acItemLabel(item, st.type) + '</li>';
  }).join('');
  tsPanel.classList.remove('ts-hidden');
  const li0 = tsPanel.querySelector('li');
  if (li0) tsPanel.style.maxHeight = (li0.offsetHeight * 6 + 10) + 'px';
  const act = tsPanel.querySelector('li.active');
  if (act){
    const top = act.offsetTop, h = act.offsetHeight, view = tsPanel.clientHeight, sc = tsPanel.scrollTop;
    if (top < sc) tsPanel.scrollTop = top;
    else if (top + h > sc + view) tsPanel.scrollTop = top + h - view;
  }
}
export function acPosition(){
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const r = sel.getRangeAt(0).cloneRange();
  let rect = r.getClientRects()[0] || r.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height && !rect.top)){
    const host = mathEditEl || (activeIndex >= 0 ? editor.children[activeIndex] : null);
    if (!host) return;
    rect = host.getBoundingClientRect();
  }
  let left = rect.left - 12;
  if (left + 240 > innerWidth) left = innerWidth - 240;
  tsPanel.style.left = Math.max(6, left) + 'px';
  tsPanel.style.top = Math.min(rect.bottom + 4, innerHeight - 40) + 'px';
}
export function acShow(type, match, ctx){
  const keepIndex = acState && acState.type === type ? Math.min(acState.index, 0) : -1;
  acState = { type: type, match: match, index: Math.min(keepIndex, match.length - 1), ctx: ctx };
  acRender();
  if (acState) acPosition();
}
export function acContextText(){
  /* 回傳 {host, text, caret, kind, i}:host=正在打字的元素;text=其 raw 全文;caret=raw 位移 */
  if (mathEditEl && mathEditInfo)
    return { host: mathEditEl, text: structuredLocalText(mathEditEl, mathEditInfo), caret: structuredLocalCaret(mathEditEl, mathEditInfo),
             kind: mathEditInfo.isMath ? 'mathEl' : 'plainEl', i: mathEditInfo.i };
  if (activeIndex >= 0 && editor.children[activeIndex] && editor.children[activeIndex].classList.contains('active'))
    return { host: editor.children[activeIndex], text: blocks[activeIndex] ?? '',
             caret: caretOffsetIn(editor.children[activeIndex]), kind: 'block', i: activeIndex };
  return null;
}
export function acOnInput(){
  const c = acContextText();
  if (!c){ acHide(); return; }
  const before = c.text.slice(0, c.caret);
  /* a) 數學指令:mathEdit(isMath)、math 區塊、或段落內未閉合 $…$ */
  let inMath = false;
  if (c.kind === 'mathEl') inMath = true;
  else if (c.kind === 'block'){
    const t = blockType(c.text);
    if (t === 'math') inMath = true;
    else if (t !== 'code' && acInlineMathOpen(before)) inMath = true;
  }
  if (inMath){
    const d = acDetectMathCmd(before);
    if (d){
      const match = acRank(MATH_COMMANDS, d.token, acRecentList('math'));
      if (match.length){ acShow('math', match, { kind: c.kind, i: c.i, start: d.start, end: c.caret }); return; }
    }
  }
  /* b) 圍欄語言:code 區塊第一行,或尚未成塊的單行 ```/~~~ 起頭段落 */
  const fenceish = c.kind === 'block' && (blockType(c.text) === 'code' || /^\s*(```|~~~)/.test(c.text));
  if (fenceish){
    const d = acDetectFenceLang(c.text, c.caret);
    if (d){
      const match = acRank(FENCE_LANGS, d.token, acRecentList('fence'));
      if (match.length){ acShow('fence', match, { kind: c.kind, i: c.i, start: d.start, end: d.end }); return; }
    }
  }
  /* c) emoji ::name(數學/程式碼情境不觸發) */
  if (!inMath && !fenceish){
    const d = acDetectEmoji(before);
    if (d){
      const match = acRank(EMOJI_SET, d.token, acRecentList('emoji'));
      if (match.length){ acShow('emoji', match, { kind: c.kind, i: c.i, start: d.start, end: c.caret }); return; }
    }
  }
  /* d) CP78:文件內錨點 ](#…(kind=塊/純文字段;數學、圍欄/程式碼不觸發)。
     候選=[標題純文字, slug+右括號, slug]:acRank 以 [0] 計分(打眼睛看到的字)、
     acApply 插 [1](游標後已有 ) 則不補)、標籤以 [2] 註記;MRU 記 [0](既有路徑零觸碰)。 */
  if (!inMath && !fenceish){
    const d = acDetectAnchor(before);
    if (d){
      const close = c.text.slice(c.caret).charAt(0) === ')' ? '' : ')';
      const cand = anchorSlugs(olScanHeads(serialize())).map(function(a){
        const plain = a.t.replace(/<\/?[a-zA-Z][^<>]*>/g, '').replace(/[*_`~=$]/g, '').trim();
        return [plain || a.slug, a.slug + close, a.slug];
      });
      const match = acRank(cand, d.token, acRecentList('anchor'));
      if (match.length){ acShow('anchor', match, { kind: c.kind, i: c.i, start: d.start, end: c.caret }); return; }
    }
  }
  acHide();
}
export function acApply(k?){
  if (!acState) return;
  const st = acState, item = st.match[k != null ? k : st.index];
  if (item == null){ acHide(); return; }
  const insert = Array.isArray(item) ? item[1] : item;
  const ctx = st.ctx;
  acRemember(st.type, Array.isArray(item) ? item[0] : item);   /* CP56:記錄最近使用 */
  acHide();
  if (ctx.kind === 'mathEl' || ctx.kind === 'plainEl'){
    if (!mathEditEl) return;
    const t = mathEditEl.textContent;
    mathEditEl.textContent = t.slice(0, ctx.start) + insert + t.slice(ctx.end);
    setCaret(mathEditEl, ctx.start + insert.length);
    if (mathEditInfo && mathEditInfo.isMath) showMathPreview(mathEditEl, mathEditEl.textContent);
    return;
  }
  const i = ctx.i, el = editor.children[i];
  if (!el || !el.classList.contains('active')) return;
  pushUndo();
  const raw = blocks[i] ?? '';
  const next = raw.slice(0, ctx.start) + insert + raw.slice(ctx.end);
  blocks[i] = next;
  setSuppressSel(suppressSel + 1);
  el.textContent = next;
  setCaret(el, ctx.start + insert.length);
  requestAnimationFrame(function(){ setSuppressSel(Math.max(0, suppressSel - 1)); });
  Editing.onEdited(); Workbench.updateBlockInfo(); refreshBlockMathPreview(); schedulePaginate();
}
export function acHandleKeydown(e){
  if (!acState) return false;
  const r = acKeyNav(acState.index, acState.match.length, e.key);
  if (r === null) return false;
  if (r === 'hide'){ e.preventDefault(); acHide(); return true; }
  if (r === 'hide-pass'){ acHide(); return false; }
  if (r === 'apply'){ e.preventDefault(); acApply(); return true; }
  acState.index = r.index;
  acRender();
  return (e.preventDefault(), true);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
tsPanel = $('#ty-suggest');
tsPanel.addEventListener('mousedown', function(e){ e.preventDefault(); e.stopPropagation(); });
tsPanel.addEventListener('click', function(e){
  const li = e.target.closest('li[data-k]');
  if (li){ acApply(+li.dataset.k); e.preventDefault(); e.stopPropagation(); }
});
document.addEventListener('mousedown', function(e){
  if (acVisible() && !tsPanel.contains(e.target)) acHide();
});
document.addEventListener('scroll', function(e){
  if (e.target === tsPanel || (tsPanel.contains && tsPanel.contains(e.target))) return;
  acHide();
}, true);
editor.addEventListener('blur', function(){ acHide(); });
}
