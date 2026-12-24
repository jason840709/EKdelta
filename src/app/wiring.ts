/* 把上層的實作接到下層的介面。整個程式只有這裡同時認得兩邊，也只在啟動時執行一次。 */
import { containerEdit } from '../editor/containers/editing.ts';
import { containerAst, paragraphView } from '../editor/containers/setup.ts';
import { glide } from '../ui/glide.ts';
import { applyListIndent } from '../commands/list-indent.ts';
import { provideWorkbench } from '../core/services/workbench.ts';
import { cp162Doc } from '../document/active-containers.ts';
import {
  activate,
  commitMathEdit,
  deactivate,
  insertBlockAfter,
  onEdited,
  onSelectionChange,
  removeBlockAt,
  removeBlocks,
  rerender,
} from '../editor/block-lifecycle.ts';
import { provideEditing } from '../core/services/editing.ts';
import { applyBoundImageEdit, startMathEdit } from '../editor/inline-math-edit.ts';
import { mountDoc } from '../editor/mount.ts';
import { startPlainEdit } from '../editor/inline-text-edit.ts';
import { openStructuredEdit } from '../editor/structured-edit.ts';
import {
  cp162ParseAtomic,
  cp162ParseParagraph,
  cp162ParseSequence,
  inlineMD,
} from '../markdown/composite-containers.ts';
import { cp162IsAtomic } from '../markdown/definitions.ts';
import { provideMarkdown } from '../markdown/engine.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { srcRunNativeHistory } from '../source/source-view.ts';
import { enterTableEdit, exitTableEdit, syncTableFromDOM } from '../tables/exact-table.ts';
import { resetEditModes } from '../tables/table-menu.ts';
import { commitPaperEdit, openPaperEdit } from '../thesis/page-edit.ts';
import { paginatePaper } from '../thesis/revtex/pages.ts';
import { handleShortcut } from '../ui/command-registry.ts';
import { doSearch, fbOptsApply, findOpen } from '../ui/find.ts';
import { tbUpdateHistory } from '../ui/format-toolbar.ts';
import { setLang } from '../ui/language.ts';
import { showPrefs } from '../ui/markdown-profile.ts';
import { buildMenubar } from '../ui/menubar.ts';
import { createFromTemplate, updateTplCopyBar } from '../ui/menus.ts';
import { applyTheme, applyThemeFromSettings, setTheme, themeMode } from '../ui/mode.ts';
import { qoClose } from '../ui/quick-open.ts';
import { renderSidebar } from '../ui/sidebar.ts';
import {
  markDirty,
  markSaved,
  onEditedBase,
  scheduleUI,
  updateBlockInfo,
  updateCounts,
  updateTitle,
} from '../ui/statusbar.ts';
import { syncThesisLayout } from '../ui/theme.ts';

export function wire() {
  provideWorkbench({
    get themeMode() { return themeMode; },
    get glide() { return glide; },
    updateBlockInfo,
    updateCounts,
    updateTitle,
    scheduleUI,
    renderSidebar,
    markDirty,
    markSaved,
    buildMenubar,
    tbUpdateHistory,
    updateTplCopyBar,
    doSearch,
    findOpen,
    fbOptsApply,
    setTheme,
    applyTheme,
    applyThemeFromSettings,
    syncThesisLayout,
    qoClose,
    handleShortcut,
    createFromTemplate,
    showPrefs,
    setLang,
    onEditedBase,
  });
  provideMarkdown({
    cp162Doc,
    inlineMD,
    blockType,
    cp162IsAtomic,
    cp162ParseSequence,
    cp162ParseAtomic,
    cp162ParseParagraph,
  });
  provideEditing({
    get containerAst() { return containerAst; },
    get containerEdit() { return containerEdit; },
    get paragraphView() { return paragraphView; },
    enterTableEdit,
    exitTableEdit,
    syncTableFromDOM,
    openPaperEdit,
    commitPaperEdit,
    srcRunNativeHistory,
    resetEditModes,
    applyListIndent,
    paginatePaper,
    activate,
    deactivate,
    rerender,
    insertBlockAfter,
    removeBlockAt,
    removeBlocks,
    mountDoc,
    onEdited,
    onSelectionChange,
    commitMathEdit,
    openStructuredEdit,
    startPlainEdit,
    startMathEdit,
    applyBoundImageEdit,
  });
}
