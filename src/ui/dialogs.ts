import { APP_VERSION } from '../core/app-info.ts';
import { TT, isEN } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { showModal } from '../widgets/modal.ts';

export const CP139_UI_SYSTEM = Object.freeze({
  generation:'macOS 27', material:'tinted-liquid-glass', scope:'interactive-surfaces',
  model:'navigation-glass-content-solid', reducedMotion:true, increasedContrast:true
});
export const CP141_DOCUMENTATION_SYSTEM = Object.freeze({
  checkpoint:'CP141', version:'0.9.121', builtins:['welcome','manual','notes'],
  shortcutPlatforms:['mac','windows','linux'], contextLayout:'description-left-keys-right', coreBehaviorChanged:false
});
export const CP142_RAW_INTEGRITY_SCOPE = Object.freeze({
  checkpoint:'CP142',version:'0.9.122',policy:'user-persisted-documents-only',
  builtinsBypass:true,legacyUserRepair:true,
});
export let VERSION_HISTORY;
export function showVersionInfo(){
  /* 1.2.8：每一版可以另帶 v_en／items_en，英文介面優先顯示英文；沒有英文的舊版本照原文。 */
  const en = isEN();
  const rows = VERSION_HISTORY.map(h =>
    `<div style="margin-bottom:14px"><b>v${en && h.v_en ? h.v_en : h.v}</b> <span class="m-note">${h.d}</span>
     <ul style="margin:6px 0 0 18px;font-size:13px;line-height:1.75">
     ${(en && Array.isArray(h.items_en) ? h.items_en : h.items).map(i=>`<li>${escapeHtml(i)}</li>`).join('')}</ul></div>`).join('');
  showModal(`<h2>${TT('版本資訊','Version Info')}</h2>
  <p class="m-note" style="margin-bottom:14px">${TT('EKdelta — 目前版本 v'+APP_VERSION+'。歷次更新內容：','EKdelta — current version v'+APP_VERSION+'. Changelog:')}</p>
  <div style="max-height:52vh;overflow-y:auto;padding-right:6px">${rows}</div>`);
}
export function showAbout(){
  /* 1.2.4：產品名稱改為 EKdelta（EK 大寫、delta 小寫）。資料鍵、檔名與語法前綴仍是 ekdeta-*，
     那些是既有文件與設定的機器名稱，見開發筆記「命名」。 */
  const body = isEN()
  ? `<h2>EKdelta</h2>
  <p style="font-size:13.5px;line-height:1.8">Write in Markdown and shape your research into a thesis or journal paper. EKdelta is a local editor for everyday notes, Chinese and English graduate theses in Taiwan, and REVTeX international journal manuscripts, with tools for equations, figures, tables and document export.</p>
  <p style="font-size:13.5px;line-height:1.8"><b>EKdelta</b> combines <b>ekd-</b>, a Greek root associated with publishing, with <b>delta (δ)</b>, the Greek letter science uses for change. Together, they express its purpose: carrying research from writing to publication.</p>
  <p class="m-note">Version ${APP_VERSION} · See Version Info for release notes. Earlier versions were named Typora HTML and Ekdeta.</p>
  <p class="m-note">Created and maintained by <b>Jason Chen</b>.</p>`
  : `\x3ch2>EKdelta\x3c/h2>
  \x3cp style="font-size:13.5px;line-height:1.8">本機優先的論文與筆記編輯器，支援一般 Markdown、臺灣中英文碩博士論文與 REVTeX 4.2 國際期刊排版，附公式、圖表與匯出工具。\x3c/p>
  \x3cp style="font-size:13.5px;line-height:1.8">\x3cb>EKdelta\x3c/b> 結合與「出版、發行」相關的希臘語根 \x3cb>ekd-\x3c/b>，以及科學上代表「變化」的希臘字母 \x3cb>delta（δ）\x3c/b>，象徵讓研究從書寫走向發表。\x3c/p>
  \x3cp class="m-note">版本 ${APP_VERSION} · 更新紀錄請見「版本資訊」。早期版本名為 Typora HTML、Ekdeta。\x3c/p>
  \x3cp class="m-note">由 \x3cb>Jason Chen\x3c/b> 開發與維護。\x3c/p>`;
  showModal(body);
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setVERSION_HISTORY(value) { VERSION_HISTORY = value; return value; }
