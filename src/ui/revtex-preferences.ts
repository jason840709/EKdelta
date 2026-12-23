/* 偏好設定裡的 REVTeX 版面預覽。 */
import { TT } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { $, settings } from '../core/state.ts';
import { serialize } from '../document/current-text.ts';
import { mountDoc } from '../editor/mount.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import {
  REVTEX_JOURNALS,
  REVTEX_PAPER_MM,
  isRevtexTheme,
  normalizeRevtexSettings,
  revtexClassOptions,
  revtexColumnsLabel,
  revtexEffectiveColumns,
  revtexEffectiveSides,
  revtexModeFontSize,
} from '../markdown/revtex/options.ts';
import { persist } from '../storage/workspace.ts';
import { revtexApplyThemeProfile } from '../thesis/revtex/pages.ts';
import {
  REVTEX_JOURNAL_NOTES,
  revtexJournalLabel,
  revtexOptionHTML,
  revtexPresetKey,
  revtexSidesLabel,
} from '../thesis/revtex/theme.ts';

export function revtexModeLabel(){return ({checkin:'Check-in proof',preprint:'Preprint / review',reprint:'Journal publication',manuscript:'Manuscript with wide spacing',galley:'Galley proof'})[settings.revtexMode]||settings.revtexMode;}
export function revtexPreviewFont(){return settings.revtexFont==='palatino'?'Palatino Linotype,Palatino,serif':settings.revtexFont==='modern'?'Latin Modern Roman,Computer Modern Serif,serif':'Times New Roman,Times,serif';}
export function revtexPreviewRatio(){const p=REVTEX_PAPER_MM[settings.revtexPaper]||REVTEX_PAPER_MM.letterpaper;const w=settings.revtexLandscape?p[1]:p[0],h=settings.revtexLandscape?p[0]:p[1];return (w/h).toFixed(4);}
export function revtexMiniCitation(){return settings.revtexCitation==='author-year'?'(Bardeen, 1961; Ingold and Nazarov, 1992)':'[1,2]';}
export function revtexMiniPage(page){
  const cols=revtexEffectiveColumns(),sides=revtexEffectiveSides(),odd=page%2?'odd':'even';
  const mode=settings.revtexMode,lead=mode==='manuscript'?1.48:mode==='reprint'?1.08:1.25;
  const size=({'10pt':5.35,'11pt':5.7,'12pt':6.0})[revtexModeFontSize()]||5.35;
  const classes=['rvx-mini-page',odd,sides,settings.revtexLineNumbers?'linenumbers':'',settings.revtexDraft?'draft':''].filter(Boolean).join(' ');
  const style='--rvx-cols:'+cols+';--rvx-ratio:'+revtexPreviewRatio()+';--rvx-mini-font:'+revtexPreviewFont()+';--rvx-mini-size:'+size+'px;--rvx-mini-leading:'+lead+';';
  const eq='<div class="rvx-mini-equation '+(settings.revtexFleqn?'fleqn':'')+'">G(V,T)=G<sub>0</sub>+AT<sup>α</sup>Φ(eV/k<sub>B</sub>T)'+(settings.revtexEqSecNum?' &nbsp; ('+(page===2?'2.3':'1.1')+')':' &nbsp; ('+page+')')+'</div>';
  const fig='<div class="rvx-mini-figure">DATA / FIGURE<div class="rvx-mini-caption"><b>FIG. '+page+'.</b> Gate-controlled transport and scaling comparison.</div></div>';
  const body1='<h6>I. Introduction</h6><p>Low-dimensional conductors reveal competing effects of interactions, disorder, confinement, and reservoirs. A controlled analysis separates intrinsic response from contact and calibration artifacts '+revtexMiniCitation()+'.</p>'+eq+"\u003cp>Temperature, field, and bias give independent checks of one crossover scale. Preview text is illustrative only.\u003c/p>";
  const body2="\u003ch6>III. Results\u003c/h6>\u003cp>Traces collapse after series-resistance and heating corrections. Two columns split text into two vertical streams.\u003c/p>"+fig+'<p>The extracted exponent remains stable across fitting windows and nuisance-parameter variations. A wide element spans both columns below.</p><div class="rvx-mini-wide">WIDE EQUATION / TABLE SPANS BOTH COLUMNS</div><p>Magnetic field suppresses the contact gap but preserves the anomaly.</p>';
  const body3="\u003ch6>V. Discussion\u003c/h6>\u003cp>Society profiles switch official class rules while leaving prose untouched. Two-sided mode mirrors margins.\u003c/p>"+(settings.revtexFloats==='endfloats'?fig:'')+'<h6>References</h6><div class="rvx-mini-refs">[1] J. Bardeen, Phys. Rev. Lett. 6, 57 (1961).<br>[2] G.-L. Ingold and Yu. V. Nazarov, Single Charge Tunneling (1992).<br>[3] T. Giamarchi, Quantum Physics in One Dimension (2004).</div>';
  let inner='<span class="rvx-spine"></span><div class="rvx-mini-running"><span>'+escapeHtml(settings.revtexSociety.toUpperCase())+' · '+escapeHtml(settings.revtexJournal.toUpperCase())+'</span><span>'+escapeHtml(revtexModeLabel())+'</span></div>';
  if(page===1){inner+='<div class="rvx-mini-preprint">'+(settings.revtexPreprintNumbers?'APS/EXAMPLE-QED':'')+'</div><div class="rvx-mini-title"><h5>Gate-controlled quantum transport in a hybrid conductor</h5><div class="rvx-mini-authors">A. Example, B. Researcher, and C. Investigator</div><div class="rvx-mini-affil">Example University · International Quantum Devices Collaboration</div></div>'+(settings.revtexTitlePage?'<div class="rvx-mini-abstract"><b>Title page</b>Independent title page enabled. Abstract and main text begin on a following page.</div>':'<div class="rvx-mini-abstract"><b>Abstract</b>Three reproducible regimes and a robust nonequilibrium scaling workflow are demonstrated.</div><div class="rvx-mini-columns">'+body1+'</div>');}
  if(page===2)inner+='<div class="rvx-mini-columns">'+(settings.revtexTitlePage?'<div class="rvx-mini-abstract"><b>Abstract</b>The abstract moves here when titlepage is enabled.</div>'+body1:body2)+'</div>';
  if(page===3)inner+='<div class="rvx-mini-columns">'+(settings.revtexTitlePage?body2:body3)+'</div>';
  inner+='<div class="rvx-mini-footer">'+page+'</div>';
  return '<div class="rvx-mini-page-wrap"><div class="rvx-mini-page-label"><span>'+TT('第 '+page+' 頁','Page '+page)+'</span><span>'+(cols===2?'2 col':'1 col')+'</span></div><div class="'+classes+'" style="'+style+'">'+inner+'</div></div>';
}
export function revtexPreviewPagesHTML(){return [1,2,3].map(revtexMiniPage).join('');}
export function revtexPrefsPage(){
  const sel=(id,label,help,opts,val,wide?)=>'<label class="rvx-field'+(wide?' wide':'')+'"><span class="rvx-field-label">'+label+'</span><select class="pref-select" id="'+id+'">'+revtexOptionHTML(opts,val)+'</select>'+(help?'<span class="rvx-field-help">'+help+'</span>':'')+'</label>';
  const sw=(key,label,desc)=>'<label class="pref-switch-row"><span class="pref-switch-copy"><span class="pref-switch-title">'+label+'</span><span class="pref-switch-desc">'+desc+'</span></span><input type="checkbox" data-revtex-bool="'+key+'" '+(settings['revtex'+key[0].toUpperCase()+key.slice(1)]?'checked':'')+'></label>';
  const journals=REVTEX_JOURNALS[settings.revtexSociety]||REVTEX_JOURNALS.aps;
  return `<section class="prefs-page" id="prefs-page-revtex" role="tabpanel" data-prefs-page="revtex" hidden>
    <div class="rvx-settings-head"><div><h3>${TT('國際論文模板設定','International paper settings')}</h3><p>${TT('先選使用情境；主編輯區與右側三頁預覽都會立即反映單欄、雙欄與頁面設定。匯出的 REVTeX .tex 用於正式投稿編譯。',"Pick a preset first. Both the editor and preview update columns and page sides; export .tex for journal submission.")}</p></div><button class="rvx-help-button" id="pf-rvx-help" type="button" aria-label="${TT('設定說明','Settings help')}" aria-expanded="false">?</button><aside class="rvx-help-popover" id="pf-rvx-help-panel" hidden><h4>${TT('怎麼選？','How do these settings work?')}</h4><p><strong>${TT('長論文雙欄：','Long-paper double column:')}</strong> ${TT('按「期刊正式雙欄」，或把「正文欄數」選成 twocolumn。雙欄就是同一頁左右兩排文字。',"Pick “Journal publication · two columns” or set twocolumn for two text streams per page.")}</p><p><strong>preprint / reprint / manuscript：</strong> ${TT('這是稿件用途與密度；reprint 通常對應期刊正式緊湊版，manuscript 是較寬鬆的審閱稿。',"Sets layout density: reprint matches compact journal pages, while manuscript adds wider spacing for review.")}</p><p><strong>oneside / twoside：</strong> ${TT('控制單面或面對面裝訂頁的鏡像頁邊，不是欄數。看右側第 2、3 頁的內外側留白。','These control identical or mirrored margins for facing pages, not columns. Compare the inner and outer margins on pages 2 and 3.')}</p><p><strong>${TT('學會與期刊：','Society and journal:')}</strong> ${TT("寫入 documentclass 套用官方期刊樣式，不動你的正文。","Written into \\documentclass so official APS/AIP/AAPM/SOR styles handle headers and citations; body text stays untouched.")}</p></aside></div>
    <div class="rvx-pref-workspace"><div class="rvx-settings-pane">
      <section class="rvx-preset-card"><h4 class="rvx-card-title">${TT('1. 先選使用情境','1. Choose a use case')}</h4><p class="rvx-card-note">${TT('這三個按鈕會一次設定稿件模式、正文欄數與單雙面；之後仍可逐項微調。',"Quickly sets manuscript mode, columns, and page sides together; each option stays editable.")}</p><div class="rvx-presets">
        <button class="rvx-preset" data-rvx-preset="review" type="button"><strong>${TT('審稿閱讀 · 單欄','Review copy · one column')}</strong><span>preprint · onecolumn · oneside<br>${TT('寬版、好批註','Wide text, easy to review')}</span></button>
        <button class="rvx-preset" data-rvx-preset="publication" type="button"><strong>${TT('期刊正式雙欄','Journal publication · two columns')}</strong><span>reprint · twocolumn · twoside<br>${TT('長論文雙排推薦','Recommended for long papers')}</span></button>
        <button class="rvx-preset" data-rvx-preset="manuscript" type="button"><strong>${TT('寬鬆稿件 · 行號','Spacious manuscript · line numbers')}</strong><span>manuscript · onecolumn · oneside<br>${TT('逐行審閱與修改','Line-by-line review')}</span></button>
      </div><div class="rvx-impact-strip"><div class="rvx-impact"><b>${TT('目前用途','Current mode')}</b><span id="pf-rvx-impact-mode"></span></div><div class="rvx-impact"><b>${TT('正文排法','Text flow')}</b><span id="pf-rvx-impact-columns"></span></div><div class="rvx-impact"><b>${TT('頁面正反面','Page faces')}</b><span id="pf-rvx-impact-sides"></span></div></div></section>
      <section class="rvx-basic-card"><h4 class="rvx-card-title">${TT('2. 期刊與主要版面','2. Journal and primary layout')}</h4><p class="rvx-card-note">${TT('每次調整都會立即反映在右側三頁示範。','Every change is reflected immediately in the three-page preview.')}</p><div class="rvx-basic-grid">
        ${sel('pf-rvx-society',TT('出版學會','Publishing society'),TT('選擇官方樣式家族：APS、AIP、AAPM 或 SOR。','Select the official style family: APS, AIP, AAPM, or SOR.'),[['aps','APS — American Physical Society'],['aip','AIP — American Institute of Physics'],['aapm','AAPM — Medical Physics'],['sor','SOR — Society of Rheology']],settings.revtexSociety)}
        ${sel('pf-rvx-journal',TT('目標期刊 profile','Target journal profile'),TT('寫入 REVTeX class；正文內容不會被改寫。','Written to the REVTeX class; body content is not rewritten.'),journals,settings.revtexJournal)}
        <div class="rvx-profile-explain" id="pf-rvx-profile-explain"></div>
        ${sel('pf-rvx-mode',TT('稿件用途／密度','Manuscript purpose / density'),TT('reprint 是正式期刊緊湊版；preprint 適合閱讀；manuscript 行距較寬。','reprint is compact publication layout; preprint is easier to read; manuscript is more spacious.'),[['checkin','checkin — production check'],['preprint','preprint — review copy'],['reprint','reprint — journal publication'],['manuscript','manuscript — spacious review'],['galley','galley — proof layout']],settings.revtexMode)}
        ${sel('pf-rvx-columns',TT('正文欄數（最重要）','Body columns (key control)'),TT('onecolumn＝整頁一排；twocolumn＝同頁左右兩排。','onecolumn = one wide stream; twocolumn = two side-by-side streams.'),[['auto',TT('auto — 依稿件用途','auto — follow manuscript mode')],['onecolumn',TT('onecolumn — 單欄','onecolumn — one column')],['twocolumn',TT('twocolumn — 雙欄／雙排','twocolumn — two columns')]],settings.revtexColumns)}
        <div class="rvx-columns-callout"><b>${TT('找雙欄？','Need two columns?')}</b><span>${TT('直接按上方「期刊正式雙欄」，或在此選 twocolumn。右側每一頁會立刻變成左右兩排。',"Pick “Journal publication · two columns” above or twocolumn here to switch the preview to two columns.")}</span></div>
        ${sel('pf-rvx-sides',TT('單面／雙面裝訂','One- or two-sided pages'),TT('twoside 只鏡像奇偶頁內外側留白，不會把文字變成兩欄。','twoside mirrors inner/outer margins on facing pages; it does not create columns.'),[['auto',TT('auto — 依稿件用途','auto — follow manuscript mode')],['oneside',TT('oneside — 每頁同樣頁邊','oneside — same margins')],['twoside',TT('twoside — 奇偶頁鏡像','twoside — mirrored facing pages')]],settings.revtexSides)}
        ${sel('pf-rvx-paper',TT('紙張尺寸','Paper size'),TT('右側紙張比例會同步改變。','The preview page ratio changes immediately.'),[['letterpaper','US Letter'],['a4paper','A4'],['a5paper','A5'],['b5paper','B5'],['legalpaper','Legal'],['executivepaper','Executive']],settings.revtexPaper)}
        ${sel('pf-rvx-fontsize',TT('Class 字級','Class font size'),TT('auto 讓 REVTeX 依模式選擇相容 grid：preprint 12pt、reprint 10pt。','Automatic lets REVTeX select the compatible grid: preprint 12pt, reprint 10pt.'),[['auto',TT('依排版模式自動','Automatic by mode')],['10pt','10 pt'],['11pt','11 pt'],['12pt','12 pt']],settings.revtexFontSize)}
        ${sel('pf-rvx-citation',TT('引用樣式','Citation style'),TT('右側範例會顯示 [1,2] 或 (Author, year)。','The preview shows [1,2] or (Author, year).'),[['numerical',TT('numerical — 數字','numerical — numeric')],['author-year',TT('author-year — 作者年份','author-year — author and year')]],settings.revtexCitation)}
        ${sel('pf-rvx-address',TT('作者與單位排列','Author / affiliation layout'),TT('grouped、上標或行內地址；主要差異在標題區與正式 .tex。','Grouped, superscript, or run-in addresses; differences appear mainly in front matter and final .tex.'),[['groupedaddress','groupedaddress — grouped'],['unsortedaddress','unsortedaddress — entered order'],['runinaddress','runinaddress — run-in'],['superscriptaddress','superscriptaddress — superscript']],settings.revtexAddress)}
        ${sel('pf-rvx-font',TT('HTML 預覽字體','HTML preview font'),TT('只協助螢幕比較；正式期刊字體由 REVTeX 決定。','For screen comparison only; REVTeX controls final journal fonts.'),[['times','Times'],['palatino','Palatino'],['modern','Latin Modern']],settings.revtexFont)}
      </div></section>
      <details class="rvx-advanced-card"><summary><span><b class="rvx-card-title">${TT('3. 進階 REVTeX class options','3. Advanced REVTeX class options')}</b><span class="rvx-card-note">${TT('不常用的選項收在這裡；滑鼠停留或閱讀說明後再調整。','Less common controls are grouped here; adjust them only when needed.')}</span></span></summary><div class="rvx-advanced-body"><div class="rvx-basic-grid">
        ${sel('pf-rvx-bottom',TT('頁底對齊','Page bottom'),TT('raggedbottom 允許頁底不齊；flushbottom 拉伸間距讓頁底對齊。','raggedbottom allows uneven bottoms; flushbottom stretches spacing to align them.'),[['auto',TT('自動','Automatic')],['raggedbottom','raggedbottom'],['flushbottom','flushbottom']],settings.revtexBottom)}
        ${sel('pf-rvx-floats',TT('圖表浮動位置','Figure / table floats'),TT('endfloats 把圖表集中到文末；右側第 3 頁會顯示差異。','endfloats collects figures and tables at the end; page 3 shows the effect.'),[['auto',TT('一般排放','Normal placement')],['floats','floats'],['endfloats','endfloats — move to end']],settings.revtexFloats)}
      </div><div class="rvx-switch-grid">
        ${sw('showPacs','showpacs',TT('在標題資料顯示 PACS。','Show PACS metadata.'))}${sw('showKeys','showkeys',TT('在標題資料顯示 keywords。','Show keywords metadata.'))}
        ${sw('preprintNumbers','preprintnumbers',TT('顯示預印本編號。','Show preprint number.'))}${sw('longBibliography','longbibliography',TT('使用完整 bibliography 資料。','Use expanded bibliography data.'))}
        ${sw('eprint','eprint',TT('啟用 e-print 欄位。','Enable e-print fields.'))}${sw('bibnotes','bibnotes',TT('啟用參考文獻註記。','Enable bibliography notes.'))}
        ${sw('footInBib','footinbib',TT('把註腳放入 bibliography。','Place footnotes in bibliography.'))}${sw('balanceLastPage','balancelastpage',TT('平衡最後一頁雙欄高度。','Balance final-page columns.'))}
        ${sw('tightenLines','tightenlines',TT('縮緊行距。','Tighten line spacing.'))}${sw('lengthCheck','lengthcheck',TT('啟用稿件長度檢查。','Enable manuscript length check.'))}
        ${sw('eqSecNum','eqsecnum',TT('公式依章節編號。','Number equations by section.'))}${sw('secNumArabic','secnumarabic',TT('章節使用阿拉伯數字。','Use Arabic section numbers.'))}
        ${sw('fleqn','fleqn',TT('顯示公式靠左差異。','Left-align display equations.'))}${sw('floatFix','floatfix',TT('啟用 REVTeX 浮動體修正。','Enable REVTeX float fixes.'))}
        ${sw('lineNumbers','linenumbers',TT('加入行號，適合審稿。','Add line numbers for review.'))}${sw('draft','draft',TT('加入草稿狀態。','Enable draft mode.'))}
        ${sw('titlePage','titlepage',TT('標題獨立成頁。','Use a separate title page.'))}${sw('landscape','landscape',TT('切換橫向紙張。','Use landscape orientation.'))}
        ${sw('amsmath','amsmath',TT('啟用 AMS 數學支援。','Enable AMS math support.'))}${sw('amssymb','amssymb',TT('啟用 AMS 符號。','Enable AMS symbols.'))}
        ${sw('hyperref','hyperref',TT('啟用超連結。','Enable hyperlinks.'))}
      </div><label class="rvx-field wide" style="margin-top:10px"><span class="rvx-field-label">${TT('其他 class options（逗號分隔）','Additional class options (comma-separated)')}</span><input id="pf-rvx-extra" class="pref-text" type="text" value="${escapeHtml(settings.revtexExtraOptions||'')}" placeholder="article-title, author-numerical"><span class="rvx-field-help">${TT('只接受小寫英數與連字號；供少見或新加入的 REVTeX 選項使用。','Only lowercase letters, digits, and hyphens are accepted for uncommon or new REVTeX options.')}</span></label><div class="rvx-output-box" id="pf-rvx-summary"></div><div class="rvx-actions"><button id="pf-rvx-reset" class="pref-action" type="button">${TT('重設 REVTeX 選項','Reset REVTeX options')}</button><button id="pf-rvx-apply" class="pref-action primary" type="button">${TT('套用 REVTeX 主題','Apply REVTeX theme')}</button></div></div></details>
    </div><aside class="rvx-preview-pane"><div class="rvx-preview-head"><div><h4>${TT('三頁互動式版面預覽','Interactive three-page layout preview')}</h4><p>${TT('用來理解設定差異；正式投稿請匯出 .tex 編譯。','Use this to understand settings; export and compile .tex for submission.')}</p></div><span class="rvx-preview-live">${TT('即時更新','LIVE')}</span></div><div class="rvx-mini-pages" id="pf-rvx-preview-pages"></div><div class="rvx-preview-legend"><div><b>${TT('欄數','Columns')}</b><span id="pf-rvx-legend-columns"></span></div><div><b>${TT('單雙面','Sides')}</b><span id="pf-rvx-legend-sides"></span></div><div><b>${TT('Profile','Profile')}</b><span id="pf-rvx-legend-profile"></span></div></div></aside></div>
  </section>`;
}
export function revtexSyncPreferenceControls(box){
  const vals={
    'pf-rvx-society':settings.revtexSociety,'pf-rvx-journal':settings.revtexJournal,'pf-rvx-mode':settings.revtexMode,'pf-rvx-address':settings.revtexAddress,
    'pf-rvx-paper':settings.revtexPaper,'pf-rvx-fontsize':settings.revtexFontSize,'pf-rvx-columns':settings.revtexColumns,'pf-rvx-citation':settings.revtexCitation,
    'pf-rvx-sides':settings.revtexSides,'pf-rvx-bottom':settings.revtexBottom,'pf-rvx-floats':settings.revtexFloats,'pf-rvx-font':settings.revtexFont
  };
  Object.entries(vals).forEach(([id,v])=>{const el=box.querySelector('#'+id);if(el)el.value=v;});
  box.querySelectorAll('[data-revtex-bool]').forEach(el=>{const k=el.dataset.revtexBool;el.checked=!!settings['revtex'+k[0].toUpperCase()+k.slice(1)];});
  const extra=box.querySelector('#pf-rvx-extra');if(extra)extra.value=settings.revtexExtraOptions||'';
}
export function revtexUpdatePreferencesUI(box){
  if(!box)return;normalizeRevtexSettings();
  const set=(id,text)=>{const el=box.querySelector('#'+id);if(el)el.textContent=text;};
  set('pf-rvx-impact-mode',revtexModeLabel());set('pf-rvx-impact-columns',revtexColumnsLabel());set('pf-rvx-impact-sides',revtexSidesLabel());
  set('pf-rvx-legend-columns',revtexColumnsLabel());set('pf-rvx-legend-sides',revtexSidesLabel());set('pf-rvx-legend-profile',settings.revtexSociety.toUpperCase()+' · '+revtexJournalLabel());
  const note=box.querySelector('#pf-rvx-profile-explain');if(note)note.innerHTML='<strong>'+escapeHtml(settings.revtexSociety.toUpperCase()+' · '+revtexJournalLabel())+'</strong><br>'+escapeHtml(TT(REVTEX_JOURNAL_NOTES[settings.revtexSociety]||REVTEX_JOURNAL_NOTES.aps,REVTEX_JOURNAL_NOTES[settings.revtexSociety]||REVTEX_JOURNAL_NOTES.aps))+' '+TT('這個選擇主要改變正式 .tex 的期刊慣例，不會改寫 Markdown 正文。','This mainly changes journal conventions in the final .tex and never rewrites the Markdown body.');
  const pages=box.querySelector('#pf-rvx-preview-pages');if(pages)pages.innerHTML=revtexPreviewPagesHTML();
  set('pf-rvx-summary','\\documentclass['+revtexClassOptions().join(',')+']{revtex4-2}');
  const key=revtexPresetKey();box.querySelectorAll('[data-rvx-preset]').forEach(b=>b.classList.toggle('selected',b.dataset.rvxPreset===key));
}
export let revtexPreferencesNeedsRemount=false;
export function revtexRefreshPreferences(box,remount){
  normalizeRevtexSettings();revtexApplyThemeProfile();revtexUpdatePreferencesUI(box);
  if(remount&&isRevtexTheme())revtexPreferencesNeedsRemount=true;
  try{
    const D=Journal&&Journal.registry&&Journal.registry.revtexDocumentSettings;
    if(D&&Journal.isIntlMode&&Journal.isIntlMode()&&typeof D.runtimeChanged==='function')
      D.runtimeChanged('preferences');
  }catch(_){}
  persist();
}

/* 設定視窗關閉後，REVTeX 畫面若有改到版面才重新掛載。 */
export function revtexPreferencesClosing(){
  const remount=revtexPreferencesNeedsRemount&&isRevtexTheme();revtexPreferencesNeedsRemount=false;
  return ()=>{
    const box=$('#modal');if(box)box.classList.remove('revtex-preferences-modal');
    if(remount)setTimeout(()=>{try{mountDoc(serialize());schedulePaginate();}catch(e){console.warn('CP164 REVTeX final refresh',e);}},0);
  };
}
