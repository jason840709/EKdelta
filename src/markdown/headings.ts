/* 從 Markdown 找出標題、錨點與論文章節編號。 */
/* ---------- CP75:文件內錨點連結 ----------
   [參見](#研究方法) 點擊跳到對應標題。GitHub slug 近似規則:小寫、標點剝除
   (保留字母/數字/底線/連字號/CJK 等擴展字元)、空白→連字號;重複標題第二個起加 -1、-2…。
   解析走 CP66 大綱機制(olScanHeads 圍欄感知掃描 + olFindHead ord 對位)— 零渲染改動、
   零 DOM id 注入(不汙染 getRawText/複製語意)。純函式供 t36 離線抽測;
   行內 HTML/markdown 符號剝除 regex 字面複製自 olRenderList plain 規則(抽取自足)。 */
export function gfmSlug(text){
  return String(text || '')
    .replace(/<\/?[a-zA-Z][^<>]*>/g, '')
    .replace(/[*_`~=$]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\u00c0-\uffff\- ]+/g, '')
    .replace(/ +/g, '-');
}

/* ---------- CP78:錨點補全 — 純函式(t39 抽取) ----------
   acDetectAnchor(text):游標前綴匹配 ](#token$(token 不含括號/空白,允許空=列全部);
   anchorSlugs(heads):標題 → 去重 slug 正向表,計數規則逐字鏡 anchorFind
   (空 base 同樣累計計數、僅不入候選)→ 往返保證:補全產生的 slug,
   anchorFind 必解回同一標題(CP75 成對)。 */
export function acDetectAnchor(text){
  const m = /\]\(#([^()\s]{0,64})$/.exec(text || '');
  if (!m) return null;
  return { start: (text || '').length - m[1].length, token: m[1] };
}
export function anchorSlugs(heads){
  const arr = Array.isArray(heads) ? heads : [];
  const seen = {};
  const out = [];
  for (let i = 0; i < arr.length; i++){
    const base = gfmSlug(arr[i].t);
    const n = seen[base] || 0;
    seen[base] = n + 1;
    if (!base) continue;                       /* 純符號標題 slug 為空:不可達,不入候選 */
    out.push({ t: String(arr[i].t || ''), slug: n ? base + '-' + n : base });
  }
  return out;
}
/* CP66:大綱精準化 — 兩個正確性缺陷的修復:
   (a) 舊掃描 serialize().split 逐行套 RE.h,不懂圍欄 → 碼塊內「# 註解」誤入大綱(點擊死連結);
   (b) 舊跳轉 blocks.findIndex 首中即停 → 各章同名小節(如「實驗設置」)永遠跳第一個。
   olScanHeads:行掃描 + 圍欄狀態機。圍欄開/關判準與 splitToBlocks 逐字同式
   (RE.fence 同款 regex;任何 fence 樣式行都切換狀態,``` 開 ~~~ 也關 — 刻意鏡射,
   確保大綱視角與 blocks 分割視角永遠一致)。同名標題記 ord(第幾次出現)。
   olFindHead:blocks 內找「第 ord 個」內文等於 title 的標題塊(標題塊必為單行,
   RE.h 同式無 /s 對多行塊天然不中)。regex 字面複製自 RE 表 — 抽取自足,方言凍結無漂移面。 */
export function olScanHeads(md){
  const lines = String(md == null ? '' : md).replace(/\r\n?/g,'\n').split('\n');
  const FEN = /^(```|~~~)\s*([\w-]*)\s*$/;
  const out = [];
  const seen = {};
  let fence = false;
  for (let i = 0; i < lines.length; i++){
    if (FEN.test(lines[i])){ fence = !fence; continue; }
    if (fence) continue;
    const m = lines[i].match(/^(#{1,6})\s+(.*)$/);
    if (!m) continue;
    const ord = seen[m[2]] = (seen[m[2]] || 0) + 1;
    out.push({ n: m[1].length, t: m[2], ord: ord });
  }
  return out;
}
export function olFindHead(blockArr, title, ord){
  const arr = blockArr || [];
  const want = ord || 1;
  let seen = 0;
  for (let i = 0; i < arr.length; i++){
    const m = String(arr[i]).match(/^(#{1,6})\s+(.*)$/);
    if (m && m[2] === title){
      seen++;
      if (seen === want) return i;
    }
  }
  return -1;
}
/* CP117:TW_THESIS／TW_THESIS2 大綱章節編號同步。
   olTwThesisNumbers 是純函式：只依渲染後標題的層級／前置章／附錄旗標，重播正文 CSS counter
   的 1、1.1、1.1.1 與 A、A.1、A.1.1；H4–H6 與 twthesis-fm 維持無號。
   olOutlineLabels 是 DOM 膠合層：一般 Markdown 完整沿用原始標題；只有 twthesis-thesis 讀取
   已被 renderBlockHTML 清掉手寫章號的 heading.textContent，避免「1.1 1.1 標題」重複。
   摺疊鍵與點擊定位仍使用 raw title+ord，不把顯示字串混入文件定位契約。 */
export function olTwThesisNumbers(meta, enabled){
  const arr = meta || [], out = [];
  let ch = 0, app = 0, sec = 0, sub = 0, base = '';
  const alpha = n => { let x = n, r = ''; while (x > 0){ x--; r = String.fromCharCode(65 + (x % 26)) + r; x = Math.floor(x / 26); } return r || 'A'; };
  for (const h of arr){
    const n = Number(h && h.n) || 0;
    let num = '';
    if (n === 1){
      sec = 0; sub = 0;
      if (h && h.fm){ num = ''; }
      else if (h && h.app){ base = alpha(++app); num = base; }
      else { base = String(++ch); num = base; }
    } else if (n === 2){
      sec++; sub = 0;
      num = (base || String(ch)) + '.' + sec;
    } else if (n === 3){
      sub++;
      num = (base || String(ch)) + '.' + sec + '.' + sub;
    }
    out.push(enabled ? num : '');
  }
  return out;
}
