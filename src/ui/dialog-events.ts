/* 對話視窗的鍵盤與按鈕。 */
import DOC_VERSION_HISTORY_JSON from '../../docs/version-history.json';
import { hideGridPicker } from '../commands/paragraph-commands.ts';
import { APP_VERSION } from '../core/app-info.ts';
import { $, imeKey } from '../core/state.ts';
import { hideImgBar } from '../editor/image-toolbar.ts';
import { COMMANDS } from './command-registry.ts';
import {
  CP139_UI_SYSTEM,
  CP141_DOCUMENTATION_SYSTEM,
  CP142_RAW_INTEGRITY_SCOPE,
  setVERSION_HISTORY,
  showVersionInfo,
} from './dialogs.ts';
import { closeFind } from './find.ts';
import { closeMenus } from './menubar.ts';
import { revtexPreferencesClosing } from './revtex-preferences.ts';
import {
  SHORTCUT_PLATFORM_LABELS,
  setShortcutPlatform,
  shortcutContextRows,
  shortcutKeysForCommand,
  shortcutSigLabel,
} from './shortcut-reference.ts';
import { hideModal, onModalClosing } from '../widgets/modal.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
onModalClosing(revtexPreferencesClosing);
$('#modal-overlay').addEventListener('click', e => { if (e.target.id === 'modal-overlay') hideModal(); });
document.addEventListener('keydown', e => {
  if (imeKey(e)) return;   // CP42:組字中的 Esc 屬於輸入法,不關 modal/選單
  if (e.key === 'Escape'){
    hideModal(); closeMenus(); hideGridPicker(); hideImgBar();
    if (document.body.classList.contains('findopen') &&
        !((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('#findbar'))) closeFind();
  }
});
window.__CP139_MODERN_MAC_UI__ = CP139_UI_SYSTEM;
window.__CP141_DOCUMENTATION_SYSTEM__ = CP141_DOCUMENTATION_SYSTEM;
window.__CP142_RAW_INTEGRITY_SCOPE__=CP142_RAW_INTEGRITY_SCOPE;
window.__CP152_STRUCTURED_BLOCK_EDIT__ = Object.freeze({
  checkpoint:'CP152', version:'0.9.124', model:'markdown-first',
  types:['quote','ul','ol','task'], enter:'continue-until-empty'
});
window.__CP153_STRUCTURED_DELETE_INDENT__ = Object.freeze({
  checkpoint:'CP153', version:'0.9.125', deletion:'grapheme-safe-local-host',
  indentation:['Tab','Shift+Tab','CommandOrCtrl+[','CommandOrCtrl+]'], model:'markdown-first'
});
window.__CP154_STRUCTURED_CONTAINER_TRANSACTIONS__ = Object.freeze({
  checkpoint:'CP154',version:'0.9.126',model:'canonical-block-tree-projection',
  invariants:['no-raw-fallback-on-structured-boundary','ordered-sibling-renumber','subtree-indent','empty-item-merge']
});
window.__CP155_BLACKOUT_THEME_SCOPE__ = Object.freeze({
  checkpoint:'CP155',version:'0.9.127',
  blackoutQuote:'adjacent-line-frame-stitching',
  blackoutGameBold:'editor-explicit-bold-only',
  canonicalModelChanged:false
});
window.__CP156_TW_THESIS_ENGLISH_PRINT_RUNNING_HEADS__ = Object.freeze({
  checkpoint:'CP156',version:'0.9.128',scope:'twthesis-en-print-inner-pages',
  screen:'shared-print-sheet-before',vector:'vectorPdfPageLayout',raster:'renderPageJpeg',
  coverChanged:false,englishContentChanged:false,englishTypographyChanged:false
});
window.__CP157_PAPER_WRAPPED_BLOCK_GAP_CLIPPING__ = Object.freeze({
  checkpoint:'CP157',version:'0.9.129',scope:'paper-twthesis-wrapped-block-pagination',
  screen:true,vector:true,raster:true,formats:['quote','code','details','generic'],
  canonicalModelChanged:false,tablePaginationChanged:false
});
window.__CP158_TW_THESIS_CHINESE_PAGE_START_INDENT__ = Object.freeze({
  checkpoint:'CP158',version:'0.9.130',scope:'twthesis-chinese-page-start-paragraphs',
  expectedIndent:'2em',leadingSplit:'outer-block-padding',continuationSplit:'data-pstrut',
  canonicalModelChanged:false,tablePaginationChanged:false
});
window.__CP159_DOCUMENTATION_RELEASE__ = Object.freeze({
  checkpoint:'CP159',version:'1.0.0',scope:'builtin-documentation-and-release-identity',
  audited:['welcome','manual','notes','version-history','shortcut-reference','about'],
  lastFullDocumentationBaseline:'CP141',functionalBaseline:'CP158',
  publicationConfirmed:true,coreBehaviorChanged:false
});
window.__CP160_THESIS_INDENT_PREFERENCES__ = Object.freeze({
  checkpoint:'CP160',version:'1.0.1',scope:'twthesis-chinese-english-paragraph-indentation',
  chinese:['two-em','none'],english:['none','standard','section-first-flush'],
  defaultChinese:'two-em',defaultEnglish:'none',markdownChanged:false,
  screen:true,vector:true,raster:true
});
window.__CP171_MATH_SOURCE_AUTHORITY_RELEASE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.9', origin:'Checkpoint-5-floating-preview',
  authority:'mathSourceParts',
  consumers:['inline-renderer','display-block-renderer','inline-floating-preview','active-block-floating-preview'],
  removedPipeline:'strip-rewrap-strip',
  regression:['leading-markdown-whitespace','multiline-display-delimiters','inline-subscripts','ordinary-intraword-underscores'],
  canonicalMarkdownChanged:false
});
window.__CP171_REVTEX_MODE_TYPE_SIZE_RELEASE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.8', officialRevtex:'4.2f',
  fontSizeAuthority:'mode-aware-auto',
  auto:Object.freeze({preprint:'12pt',manuscript:'12pt',checkin:'12pt',reprint:'10pt'}),
  compatibilityGuard:'aip-reprint-letter-two-column-large-type-grid',
  visualOracle:'official-control-plus-pdf-raster-bottom-margin',
  canonicalMarkdownMigration:'unsafe-explicit-11pt-12pt-to-auto'
});
window.__CP171_REVTEX_FRONTMATTER_PAGINATION_RELEASE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.7', officialRevtex:'4.2f',
  triState:Object.freeze({auto:'official-soft-break',on:'official-titlepage',off:'continuous-frontmatter'}),
  implementation:'local-frontmatter-abstract-wrapper',
  visualOracle:'pdf-raster-page-geometry', canonicalMarkdownChanged:false
});
window.__CP171_REVTEX_DOCUMENT_SETTINGS_RELEASE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.6', schema:'ekdeta-html-revtex-settings/1',
  language:'revtex-settings', authority:'canonical-markdown-per-document',
  lifecycle:['load-existing','insert-default-for-nonempty','defer-blank-until-setting-change','panel-write-through','manual-edit-readback'],
  globalPersistence:'revtex-document-keys-excluded', otherModesUntouched:true
});
window.__CP171_SOURCE_MODE_HISTORY_GEOMETRY_RELEASE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.5', scope:'all-source-modes',
  fixes:['history-owner-mode-routing','menu-toolbar-electron-undo','source-sidebar-atomic-layout','revtex-split-drag-mirror-sync','source-shared-font-metrics','source-fractional-layout-width','source-plain-text-highlight-geometry'],
  fontOwner:'src-shell-shared-font-metrics',
  mirror:'fractional-padding-box-each-layout-frame',
  syntaxPaint:'plain-text-css-custom-highlight',
  canonicalMarkdownChanged:false, revtexEmitterChanged:false
});
window.__CP171_REVTEX_PARITY_AUDIT__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.3',
  audited:['toolbar-inline','images','links','hard-breaks','comments','table-metadata','ordered-list-starts'],
  fixed:['underline','highlight','html-inline','entities','hard-break','paths-with-spaces','noindent','metadata-leak','ordered-list-start'],
  intentionalScreenOnly:['document-view-zoom','A4-table-layout-metadata'],
  canonicalMarkdownChanged:false
});
window.__CP171_REVTEX_IMAGE_SCALE_BRIDGE__ = Object.freeze({
  checkpoint:'CP171', version:'1.1.7.2', scope:'markdown-html-image-to-revtex',
  accepted:['style:zoom-percent','style:width-percent','width-percent'],
  output:'scaled \\includegraphics width relative to columnwidth/textwidth',
  centered:true, inlineAssets:true, canonicalMarkdownChanged:false
});
setVERSION_HISTORY(DOC_VERSION_HISTORY_JSON);
$('#app-ver').textContent = 'v' + APP_VERSION;
$('#app-ver').addEventListener('click', showVersionInfo);
setShortcutPlatform((()=>{
  const p=String(((navigator as any).userAgentData&&(navigator as any).userAgentData.platform)||navigator.platform||'').toLowerCase();
  if (p.includes('mac') || p.includes('iphone') || p.includes('ipad')) return 'mac';
  if (p.includes('linux')) return 'linux';
  return 'windows';
})());

window.__CP141_SHORTCUT_REFERENCE__ = Object.freeze({
  platforms:Object.keys(SHORTCUT_PLATFORM_LABELS), commandCount:COMMANDS.filter(c=>!c.hide&&c.group).length,
  contextCount:shortcutContextRows('mac').length, sigLabel:shortcutSigLabel, commandKeys:shortcutKeysForCommand
});
}
