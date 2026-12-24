import { escapeHtml, twthesisDocumentEnglish } from '../core/settings-rules.ts';
import { blocks, isTwThesis2Theme, isTwThesisEnglishTheme, isTwThesisTheme } from '../core/state.ts';
import { isThesisSettingsBlock } from '../core/thesis-settings.ts';
import {
  DEF_LINK_RE,
  RE,
  highlight,
  markdownFenceClose,
  markdownFenceOpen,
  markdownSetextLevel,
} from './code-highlight.ts';
import { Markdown } from './engine.ts';
import { normalizeImgPath, sanitizeURL } from './html-sanitize.ts';
import { noIndentParts } from './indent.ts';
import { markdownSoloImage } from './inline-render.ts';
import { structuredListInlineHTML } from './list-structure.ts';
import { mathHTML, mathSourceParts, setMathSeq, setStyleSeq, styleSeq } from './math-render.ts';
import { structuredInlineHTML } from './structured-lines.ts';
import { parseTableModel, tableLayoutAttrs, tableLayoutColgroup } from './table-syntax.ts';
import {
  renderTwThesisEnglishTitleBack,
  renderTwThesisFormalTitlePage,
  renderTwThesisTitlePage,
  twthesis2Fields,
} from './thesis-title-page.ts';

/* 舊 API 名稱保留，輸出與 canonical TW_THESIS 封面完全相同。 */
export function renderTwThesis2TitlePage(body){ return renderTwThesisFormalTitlePage(body); }
export function renderTwThesisApprovalPage(body){
  const get = twthesis2Fields(body), e = escapeHtml;
  let src = get('圖片','影像','圖檔','image','src','path');
  if (!src){
    const raw = String(body || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (raw.length === 1 && !/[:：]/.test(raw[0])) src = raw[0];
  }
  const title = get('目錄名稱','標題','toc title','title') || (twthesisDocumentEnglish() ? 'Thesis Approval Form' : '論文審定書');
  const defenseDate = get('口試日期','學位考試日期','oral defense date','defense date','date');
  const knockWhite = /^(?:1|true|yes|是|移除|透明)$/i.test(get('移除白底','白底移除','remove white background','knockout white'));
  const page = src
    ? '<img class="twthesis2-approval-img" data-knockout-white="' + (knockWhite ? '1' : '0') + '" src="' + sanitizeURL(normalizeImgPath(src), true) + '" alt="' + e(title) + '" draggable="false">'
    : '<div class="twthesis2-approval-placeholder"><strong>' + e(title) + '</strong><span>' +
      (twthesisDocumentEnglish() ? 'Place the signed approval scan here: Image: image/approval.png' : '請放入已填妥口試日期的審定書圖片：圖片: image/論文審定書.png') +
      '</span></div>';
  const dateLine = defenseDate ? '<div class="twthesis2-approval-date">' +
    e(twthesisDocumentEnglish() ? 'Oral defense date: ' + defenseDate : '口試日期：' + defenseDate) + '</div>' : '';
  /* 審定書是正文前頁碼的起點：本頁顯示 i，後續前置頁連續 ii、iii…。 */
  return '<h1 class="md-h twthesis-fm twthesis2-toc-only">' + e(title) + '</h1>' +
         '<div class="twthesis2-approvalpage" contenteditable="false">' + page + dateLine + '</div>';
}

export function renderMarkdownToc(){
  const entries=[];
  (blocks||[]).forEach((raw,i)=>{
    const t=Markdown.blockType(raw);if(t!=='h')return;
    let level=0,text='';const m=String(raw).match(RE.h);
    if(m){level=m[1].length;text=m[2];}
    else{level=markdownSetextLevel(raw);text=String(raw).split('\n')[0];}
    text=String(text).replace(/\s+#+\s*$/,'').trim();if(text)entries.push({level,text,i});
  });
  const body=entries.length?entries.map(x=>`<li class="md-toc-lv${x.level}" data-toc-block="${x.i}"><span>${Markdown.inlineMD(x.text)}</span></li>`).join(''):'<li class="md-toc-empty">（尚無標題）</li>';
  return `<nav class="md-toc cp162b-toc" contenteditable="false"><div class="md-toc-title">Table of Contents</div><ol>${body}</ol></nav>`;
}
export function renderSafeHtmlBlock(raw){
  const tpl=document.createElement('template');tpl.innerHTML=String(raw);
  tpl.content.querySelectorAll('script,iframe,object,embed,base,meta,link').forEach(x=>x.remove());
  tpl.content.querySelectorAll('*').forEach(el=>{
    [...el.attributes].forEach(a=>{
      const n=a.name.toLowerCase(),v=a.value.trim();
      if(n.startsWith('on')||((n==='href'||n==='src'||n==='xlink:href')&&/^javascript:/i.test(v)))el.removeAttribute(a.name);
    });
  });
  return `<div class="cp162b-html-block">${tpl.innerHTML}</div>`;
}
export function renderDefinitionBlock(raw){
  const m=String(raw).match(DEF_LINK_RE);if(!m)return `<div class="md-def-link">${escapeHtml(raw)}</div>`;
  const title=m[8]?` <span class="md-def-title">${escapeHtml(m[8])}</span>`:'';
  return `<div class="md-def-link" data-def-ref="${escapeHtml(m[1].toLowerCase())}"><span class="md-def-label">[${escapeHtml(m[1])}]:</span> <span class="md-def-url">${escapeHtml(m[3])}</span>${title}</div>`;
}
export function renderBlockHTMLBase(src){
  setMathSeq(0); setStyleSeq(0);                 // 每個區塊獨立的行內公式/樣式序號
  const ni = noIndentParts(src);
  src = ni.body;
  const niClass = ni.on ? ' no-indent' : '';
  const t = Markdown.blockType(src);
  if (t === 'empty') return '<p class="md-p md-empty"><br></p>';
  if (t === 'toc') return renderMarkdownToc();
  if (t === 'meta'){
    const ls=String(src).split('\n');
    return `<pre class="md-meta-block"><code>${escapeHtml(ls.slice(1,-1).join('\n'))}</code></pre>`;
  }
  if (t === 'html') return renderSafeHtmlBlock(src);
  if (t === 'def_link') return renderDefinitionBlock(src);
  if (t === 'h'){
    const m = String(src).match(RE.h);
    const lvl = m ? m[1].length : markdownSetextLevel(src);
    let txt = m ? m[2] : String(src).split('\n')[0];
    /* CP15:一級標題若為前置章節關鍵字(摘要/誌謝/目錄…)→ 標記 twthesis-fm(TW_THESIS 模式不編號、自成一頁) */
    let cls = 'md-h';
    /* CP17/18:前置/後置無號章(摘要/誌謝/目錄/參考文獻…)→ twthesis-fm(不編號、左對齊、自成一頁)。
       僅 TW_THESIS 模式標記,避免洩漏到純 Markdown 模式。 */
    const isFM = isTwThesisTheme() && lvl === 1 && /^\s*(中文摘要|英文摘要|Chinese Abstract(?:\s*\(Optional\))?|摘要|Abstract|誌\s*謝|致\s*謝|Acknowledge?ments?|目錄|Contents|Table of Contents|參考文獻|參考書目|References?|Bibliography)\s*$/i.test(txt.trim());
    if (isFM) cls += ' twthesis-fm';
    /* CP15/17:TW_THESIS 模式改由主題自動編號 → 去掉標題內既有的章/節/附錄編號
       (相容「# 第一章 X」「## 1.1 X」「# 附錄 A：X」「## A.1 X」與純標題) */
    if (isTwThesisTheme() && !isFM){
      if (lvl === 1){
        txt = txt.replace(/^\s*(第\s*[〇零一二三四五六七八九十百千\d]+\s*章|Chapter\s+[\dIVXLC]+)\s*[：:：.．、,，\s　]*/i, '');
        const loneAppendix = isTwThesis2Theme() && /^\s*(附錄|Appendix)\s*$/i.test(txt);
        if (!loneAppendix) txt = txt.replace(/^\s*(附錄|Appendix)\s*[A-Za-z]?\s*[：:：.．、,，\s　]*/i, '');   // 「附錄 A：」→ 字母交給計數；TW_THESIS2 的單獨「附錄」保留
      }
      txt = txt.replace(/^\s*(\d+(\.\d+)*|[A-Za-z]\.\d+(\.\d+)*)\s*[：:.．、\s　]*/, '');   // 節號 2.1 / 3.1.1 / 附錄 A.1
    }
    if (isTwThesis2Theme() && isFM && /^\s*參考文獻\s*$/.test(txt)) cls += ' twthesis2-ref-title';
    return `<h${lvl} class="${cls}">${Markdown.inlineMD(txt)}</h${lvl}>`;
  }
  if (t === 'hr') return '<hr class="md-hr">';
  /* CP48(T11):註腳 v1 — 依 id 顯示、不重編號(重編號需全文掃描,列 v2)。
     定義行「[^id]: 內容」→ 註腳列(id 錨點+回跳);行內 [^id] 見 inlineMD。
     id 允許英數._-與中日韓;僅整行行首才算定義,句中出現維持行內引用+字面冒號。 */
  {
    const fm = src.match(/^\[\^([A-Za-z0-9_.\-\u4e00-\u9fff]+)\]:\s?([\s\S]*)$/);
    if (fm){
      const id = escapeHtml(fm[1]);
      return `<div class="md-p fn-line"><a class="fn-tag" id="fn-def-${id}" href="#fn-ref-${id}">[${id}]</a>: ${Markdown.inlineMD(fm[2]) || ''}</div>`;
    }
  }
  if (t === 'quote'){
    const m = src.match(RE.quote);
    return `<blockquote class="md-quote"><p class="md-p${niClass}">${structuredInlineHTML(m[1])}</p></blockquote>`;
  }
  if (t === 'task'){
    const m = src.match(RE.task);
    const done = m[2].toLowerCase() === 'x';
    const ind = Math.floor(m[1].replace(/\t/g, "  ").length / 2);
    return `<ul class="md-list" style="margin-left:${ind*1.5}em">` +
           `<li class="task${done?' done':''}"><input type="checkbox" class="task-check"${done?' checked':''}>` +
           `<span class="task-text">${structuredInlineHTML(m[3])}</span></li></ul>`;
  }
  if (t === 'ul'){
    const m = src.match(RE.ul);
    const ind = Math.floor(m[1].replace(/\t/g, "  ").length / 2);
    /* CP109:md-lv{0,1,2} 深度 class(僅 Blackout/Blackout Game 主題的 CSS 選用,
       其餘主題無對應規則、零影響)供清單符號依層級輪替(見主題覆寫區塊)。 */
    return `<ul class="md-list md-lv${ind % 3}" style="margin-left:${ind*1.5}em"><li>${structuredListInlineHTML(m[2])}</li></ul>`;
  }
  if (t === 'ol'){
    const m = src.match(RE.ol);
    const ind = Math.floor(m[1].replace(/\t/g, "  ").length / 2);
    return `<ol class="md-list md-lv${ind % 3}" start="${m[2]}" data-ol-marker="${m[3]}" style="margin-left:${ind*1.5}em"><li>${structuredListInlineHTML(m[4])}</li></ol>`;
  }
  if (t === 'math'){
    const math = mathSourceParts(src, 'block');
    return `<div class="md-math-block">${mathHTML(math.tex, true)}</div>`;
  }
  if (t === 'code'){
    const lines = src.split('\n'),fo=markdownFenceOpen(lines[0]);
    const lang = fo ? fo.lang : '';
    const body = fo
      ? lines.slice(1, markdownFenceClose(lines[lines.length-1],fo) ? -1 : undefined).join('\n')
      : lines.map(x=>x.replace(/^(?: {4}| {0,3}\t)/,'')).join('\n');
    /* CP18:TW_THESIS 專用圍欄(書名頁 / 目錄 / 圖表目錄 / 附錄分界)只在 臺灣論文模式
       生效;其餘主題一律當「純 Markdown 程式碼區塊」呈現(落到下方 <pre>),
       避免論文渲染洩漏到 GitHub / Night / Sepia / 論文輸出模式。 */
    if (isTwThesisTheme()){
      if (isThesisSettingsBlock(src)) return '<div class="twthesis-settings-marker" aria-hidden="true"></div>';   // 版面設定，不印出來
      if (/^(twthesis|twthesis2|npl|npl2)-(titlepage|cover|meta)$/i.test(lang))   // canonical twthesis；其餘是舊稿的寫法（0.9.x 叫 npl-），一樣要認得
        return renderTwThesisTitlePage(body);
      if (/^(twthesis|twthesis2|npl|npl2)-(approval|approvalpage|approval-form)$/i.test(lang))
        return renderTwThesisApprovalPage(body);
      if (/^(twthesis|twthesis-en|npl|npl-en)-(titleback|title-back)$/i.test(lang))
        return renderTwThesisEnglishTitleBack(body);
      if (/^(twthesis|npl)-toc$/i.test(lang)){                     // CP133:目錄本身也列入正文前目錄
        const title = twthesisDocumentEnglish() ? 'Contents' : '目錄';
        return '<h1 class="md-h twthesis-fm twthesis2-toc-only" data-twthesis-toc-title="' + escapeHtml(title) + '"></h1>' +
               '<nav class="twthesis-toc"><div class="twthesis-toc-title">' + title +
               '</div><div class="twthesis-toc-body"></div></nav>';
      }
      if (/^(twthesis|npl)-lof$/i.test(lang)){                     // CP133.1:中文正式名稱維持「圖目錄」
        const title = twthesisDocumentEnglish() ? 'List of Figures' : '圖目錄';
        return '<h1 class="md-h twthesis-fm twthesis2-toc-only" data-twthesis-toc-title="' + escapeHtml(title) + '"></h1>' +
               '<nav class="twthesis-toc twthesis-lof"><div class="twthesis-toc-title">' + title +
               '</div><div class="twthesis-toc-body"></div></nav>';
      }
      if (/^(twthesis|npl)-lot$/i.test(lang)){                     // CP133.1:中文正式名稱維持「表目錄」
        const title = twthesisDocumentEnglish() ? 'List of Tables' : '表目錄';
        return '<h1 class="md-h twthesis-fm twthesis2-toc-only" data-twthesis-toc-title="' + escapeHtml(title) + '"></h1>' +
               '<nav class="twthesis-toc twthesis-lot"><div class="twthesis-toc-title">' + title +
               '</div><div class="twthesis-toc-body"></div></nav>';
      }
      if (/^(twthesis|npl)-appendix$/i.test(lang))                 // CP17:附錄分界標記 → 之後各章改用字母編號(A、B、C)
        return '<div class="twthesis-appendix-marker" aria-hidden="true"></div>';
    }
    if (/^(math|katex)$/i.test(lang))         // fenced math block(規格 §9.1)
      return `<div class="md-math-block">${mathHTML(body.trim(), true)}</div>`;
    // 1.2.6：revtex-／twthesis- 論文資料區塊是文字不是程式碼，加 ekd-wrap-fence 讓它自動換行
    return `<pre class="md-pre${/^(revtex|twthesis|npl)-/i.test(lang) ? ' ekd-wrap-fence' : ''}">${lang ? `<span class="lang-tag">${escapeHtml(lang)}</span>` : ''}` +
           `<code>${highlight(body, lang) || '<br>'}</code></pre>`;
  }
  if (t === 'table'){
    const model = parseTableModel(src), rows = model.rows, nc = rows[0].length;
    const alignOf = ci => {
      const v = model.align[ci] || '';
      return v ? ` style="text-align:${v}"` : '';
    };
    let html = '<table class="md-table"' + tableLayoutAttrs(model.layout, nc) + '>' +
               tableLayoutColgroup(model.layout, nc) + '<thead><tr>';
    rows[0].forEach((c, ci) => html += `<th${alignOf(ci)}>${Markdown.inlineMD(c)}</th>`);
    html += '</tr></thead><tbody>';
    for (let r = 1; r < rows.length; r++){
      html += '<tr>';
      rows[r].forEach((c, ci) => html += `<td${alignOf(ci)}>${Markdown.inlineMD(c) || '&nbsp;'}</td>`);
      html += '</tr>';
    }
    return html + '</tbody></table>';
  }
  /* 獨立成行的圖片 → <figure>(論文模式顯示「圖 N.: 說明」,一般主題僅置中) */
  const directSolo=markdownSoloImage(src);
  const solo = (directSolo?[src,directSolo.label.value]:null) ||
               src.match(/^\s*<img\s[^>]*?alt\s*=\s*"([^"]*)"[^>]*>\s*$/i) ||
               (/^\s*<img\s[^>]*>\s*$/i.test(src) ? [src, ''] : null);
  if (solo){
    /* CP17:TW_THESIS 由使用者手寫「**圖 X.Y：**…」圖說(alt 多為檔名),故不自動用 alt 生成 figcaption */
    const twthesisMode = isTwThesisTheme();
    return `<figure class="md-fig">${Markdown.inlineMD(src.trim())}` +
           (!twthesisMode && solo[1] ? `<figcaption>${escapeHtml(solo[1])}</figcaption>` : '') +
           `</figure>`;
  }
  if (isTwThesisTheme()){
    /* CP17:參考文獻條目「[N] 作者…」→ 掛錨點 id=twthesis-ref-N + 懸掛縮排,供 [[N]] 引用跳轉 */
    const rm = src.match(/^\s*\[(\d{1,3})\]\s+([\s\S]+)$/);
    if (rm)
      return `<p class="md-p twthesis-ref" id="twthesis-ref-${rm[1]}"><span class="twthesis-refnum">[${rm[1]}]</span> ${Markdown.inlineMD(rm[2])}</p>`;
    /* CP17:圖/表圖說「**圖 X.Y：**…」/「**表 X.Y：**…」→ 置中圖說 + 收錄進圖目錄/表目錄 */
    const cm = src.match(/^\s*\*\*\s*(圖|表|Figure|Table)\s*([0-9A-Za-z]+(?:[.\-][0-9A-Za-z]+)*)\s*[：:]\s*\*\*\s*([\s\S]*)$/);
    if (cm){
      const kind = /圖|Figure/i.test(cm[1]) ? 'fig' : 'tab';
      const capSep = (isTwThesis2Theme() || isTwThesisEnglishTheme()) ? ': ' : '：';
      /* CP126:特殊圖／表說原本手工畫出粗體前綴，卻沒有消耗 inlineMD 的第一個
         data-si。styleRangesOf(raw) 仍把 **圖 X.X：** 視為第 0 個樣式 token，
         renderedPointToRaw 因找不到 [data-si=0] 而放棄自訂 cut；瀏覽器只暫時刪 DOM，
         下一次重繪又由未變的 blocks 還原，形成「剪下後自己跳回來」。現在前綴
         明確掛回第 0 個 data-si，並先遞增 styleSeq，後方說明內的樣式索引也同步對齊。 */
      const capSi = (setStyleSeq(styleSeq + 1) - 1);
      return `<p class="md-p twthesis-cap twthesis-cap-${kind}" data-capkind="${kind}" data-capnum="${escapeHtml(cm[2])}">` +
             `<span class="twthesis-capnum" data-si="${capSi}">${escapeHtml(cm[1])} ${escapeHtml(cm[2])}${capSep}</span>` +
             `<span class="twthesis-captext">${Markdown.inlineMD(cm[3])}</span></p>`;
    }
    /* CP95:摘要頁關鍵字「**關鍵字：**…」/「**Keywords:**…」→ 標 .twthesis-keywords；
       CSS 依範例論文分成左齊兩行，分頁器再把整塊置於版心底部。 */
    if (/^\s*\*\*\s*(關\s*鍵\s*字|關鍵詞|Key\s*words?)\s*[：:]/i.test(src)){
      const rest = src.replace(/^\s*\*\*\s*(?:關\s*鍵\s*字|關鍵詞|Key\s*words?)\s*[：:]\s*\*\*\s*/i, '');
      const count = rest.split(/[、,，;；]/).map(x => x.trim()).filter(Boolean).length;
      const invalid = count < 5 || count > 7;
      return `<p class="md-p twthesis-keywords${invalid ? ' twthesis-keywords-invalid' : ''}" data-keyword-count="${count}">${Markdown.inlineMD(src)}</p>`;
    }
  }
  return `<p class="md-p${niClass}">${Markdown.inlineMD(src)}</p>`;
}
