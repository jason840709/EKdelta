import { editor, isTwThesis2Theme, isTwThesisEnglishTheme, settings } from '../core/state.ts';
import { twthesisActualPageOf } from '../layout/geometry.ts';
import { hidden, outline } from '../layout/outline.ts';
import { toAlpha } from './contents.ts';

/* CP16:阿拉伯 → 小寫羅馬 */
export function toRoman(n){
  const map = [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],
    [50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']];
  let s = ''; for (const [v, sy] of map){ while (n >= v){ s += sy; n -= (v as any); } } return s || 'i';
}
export function twthesisCoverLastPage(STRIDE, edTop, padTop){
  let last = -1;
  editor.querySelectorAll('.twthesis-titlepage, .twthesis-titlebackpage').forEach(el => {
    const r = el.getBoundingClientRect();
    last = Math.max(last, Math.floor((r.bottom - edTop - padTop - 1) / STRIDE));
  });
  return last;
}
/* CP132:中文版前置頁碼由封面後第一張前置頁開始 i；封面／書名背頁不計入。
   有審定書時它自然成為 i；未放審定書的舊文件則由第一個前置章起算 i。 */
export function twthesisPageLabels(pages, STRIDE, edTop, padTop){
  const labels = new Array(pages).fill('');
  const pageOf = el => twthesisActualPageOf(el, STRIDE, edTop, padTop);
  const coverLast = twthesisCoverLastPage(STRIDE, edTop, padTop);
  let bodyStart = pages;
  const opening = outline().find(e => e.chapter);
  if (opening) bodyStart = pageOf(opening.el);
  for (let p = 0; p < pages; p++){
    if (p <= coverLast) labels[p] = '';
    else if (p < bodyStart) labels[p] = toRoman(p - coverLast);
    else labels[p] = String(p - bodyStart + 1);
  }
  return labels;
}
/* CP83:TW_THESIS2 前置頁碼。封面不編號；審定書是 i 但刻意隱藏；下一頁接 ii。 */
export function twthesis2PageLabels(pages, STRIDE, edTop, padTop){
  const labels = new Array(pages).fill('');
  const pageOf = el => twthesisActualPageOf(el, STRIDE, edTop, padTop);
  let coverLast = twthesisCoverLastPage(STRIDE, edTop, padTop);
  let bodyStart = pages;
  const opening = outline().find(e => e.chapter);
  if (opening) bodyStart = pageOf(opening.el);
  for (let pg = 0; pg < pages; pg++){
    if (pg <= coverLast) labels[pg] = '';
    else if (pg < bodyStart) labels[pg] = toRoman(pg - coverLast);
    else labels[pg] = String(pg - bodyStart + 1);
  }
  return labels;
}

/* CP25:紙本版需「奇數頁起」(openright)的區塊 — 正文/附錄各章(直屬 h1 非前置)、
   主目錄(排除圖/表目錄)、參考文獻。摘要/誌謝等前置章僅換新頁、不強制奇偶。 */
export const TW_THESIS_REF_RE = /參考文獻|參考書目|References?|Bibliography/i;
export function twthesisOpenright(el){
  if (el.querySelector(':scope > h1:not(.twthesis-fm)')) return true;
  /* CP132:校方要求避免非必要空白頁；主目錄只換新頁，不強制 openright。 */
  const fm = el.querySelector(':scope > h1.twthesis-fm');
  return !!(fm && TW_THESIS_REF_RE.test(fm.textContent));
}
/* ============================================================
   CP25 — 紙本版(雙面書冊)每頁樣式中繼資料
   復刻學位論文 LaTeX 版型(scrreprt twoside openright + scrlayer-scrpage):
   · 頁索引偶數 = 實體奇數頁 = 右頁(recto);索引奇數 = 左頁(verso)。
   · style 五態:none(封面/書名背頁,無任何標記)| plain(章首頁與整個
     前置區:僅角落頁碼 — CP25f 起前置章內頁不再用 \pagestyle{empty},
     目錄跨頁時每頁都有羅馬頁碼)| headings(義大利體 running head +
     headsepline 細線 + 角落頁碼)| blank(openright 全空白插頁)|
     empty(保留態:CSS 與 PDF 端仍支援,目前不指派)。
   · running mark(\automark[section]{chapter}):左(偶)頁 = 章「N 章名」;
     右(奇)頁 = 現行節「N.M 節名」,章首之後尚無節的右頁標記留空、細線仍畫;
     參考文獻章左右頁皆用章名。附錄章號為字母(A、B…)。
   ============================================================ */
export function twthesisSheetMeta(pages, STRIDE, edTop, padTop, labels, blankSet){
  const pageOf = el => twthesisActualPageOf(el, STRIDE, edTop, padTop);
  let coverLast = twthesisCoverLastPage(STRIDE, edTop, padTop);
  const approvalPages = new Set();
  editor.querySelectorAll('.twthesis2-approvalpage').forEach(ap => {
    const bl = ap.closest('.block') || ap;
    const r = bl.getBoundingClientRect();
    const st = pageOf(bl);
    const en = Math.floor((r.bottom - edTop - padTop - 1) / STRIDE);
    for (let q = st; q <= en; q++) approvalPages.add(q);
  });
  const numbered = settings.paperNum !== false;
  const chapters = [];              // 依文序:{pg, num, mark, secs:[{pg,mark}], fmTail}
  const frontStarts = new Set();    // 前置章 / 目錄起始頁(CP25f 後前置區一律 plain,此集合保留備用)
  let bodyStart = pages, ch = 0, app = 0, inBody = false, cur = null;
  for (const entry of outline()){
    const { el, chapter: h1b, front: fmH, contents: tocN, section: h2 } = entry;
    if (!(h1b || fmH || tocN || h2) || hidden(entry)) continue;               // 隱藏的空圖/表目錄
    if (h1b){
      inBody = true;
      const pg = pageOf(el);
      if (pg < bodyStart) bodyStart = pg;
      const num = el.classList.contains('twthesis-app') ? toAlpha(++app) : String(++ch);
      const chSep = (isTwThesis2Theme() || isTwThesisEnglishTheme()) ? '. ' : ' ';
      cur = { pg, num, mark: (numbered ? num + chSep : '') + h1b.textContent.trim(),
              secs: [], fmTail: false };
      chapters.push(cur);
      continue;
    }
    if (fmH || tocN){
      const pg = pageOf(el);
      if (!inBody) frontStarts.add(pg);
      else if (fmH){          // 正文後的前置樣式章(參考文獻):左右頁首皆用章名
        cur = { pg, num:'', mark: fmH.textContent.trim(), secs: [], fmTail: true };
        chapters.push(cur);
      }
      continue;
    }
    if (h2 && cur && inBody && !cur.fmTail){
      const secTail = (isTwThesis2Theme() || isTwThesisEnglishTheme()) ? '. ' : ' ';
      cur.secs.push({ pg: pageOf(el),
        mark: (numbered ? cur.num + '.' + (cur.secs.length + 1) + secTail : '') + h2.textContent.trim() });
    }
  }
  const romanValue = str => {
    const map = {I:1,V:5,X:10,L:50,C:100,D:500,M:1000};
    const a = String(str || '').trim().toUpperCase();
    if (!/^[IVXLCDM]+$/.test(a)) return 0;
    let n = 0;
    for (let i = 0; i < a.length; i++) n += map[a[i]] < (map[a[i + 1]] || 0) ? -map[a[i]] : map[a[i]];
    return n;
  };
  const metas = [];
  for (let p = 0; p < pages; p++){
    let side = (p % 2 === 0) ? 'odd' : 'even';    // TW_THESIS classic:實體紙張奇偶
    if (isTwThesis2Theme()){
      const lab = String(labels[p] || '').trim();
      const logical = /^\d+$/.test(lab) ? parseInt(lab, 10) : romanValue(lab);
      if (logical > 0) side = (logical % 2) ? 'odd' : 'even'; // 範例論文 2:羅馬/阿拉伯邏輯頁碼奇偶
    }
    let style, mark = '';
    if (blankSet.has(p)) style = 'blank';
    else if (p <= coverLast) style = 'none';
    else if (approvalPages.has(p)) style = 'approval';
    /* CP25f(0.9.14 修正):前置章「內頁」原本忠實復刻 LaTeX 的 \pagestyle{empty}
       → 目錄/摘要跨頁時第 2 頁起羅馬頁碼消失。實際需求是每個前置頁都要有
       角落頁碼,故整個前置區(封面之後、正文之前)一律 plain。empty 保留為
       CSS 與 PDF 端的合法態但不再指派;frontStarts 仍蒐集備用。 */
    else if (p < bodyStart) style = 'plain';
    else {
      let c = null;
      for (const k of chapters){ if (k.pg <= p) c = k; else break; }
      if (!c || c.pg === p) style = 'plain';       // 章首頁:無頁首、頁碼仍在角落
      else {
        style = 'headings';
        if (c.fmTail) mark = c.mark;
        else if (side === 'even') mark = c.mark;
        else {
          let s = null;
          for (const sc of c.secs){ if (sc.pg <= p) s = sc; else break; }
          mark = s ? s.mark : '';                  // 章首後首節前:右頁標記空、線仍畫
        }
      }
    }
    const front = p > coverLast && p < bodyStart;
    const folio = (style === 'plain' || style === 'headings' || style === 'approval') ? (labels[p] || '') : '';
    metas.push({ side, style, mark, folio, front });
  }
  return metas;
}
