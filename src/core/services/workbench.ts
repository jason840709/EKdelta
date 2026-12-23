/* 下層要請主視窗做的事。介面在最底層，實作在 ui/，由 app/wiring.js 接上。
   這樣編輯器、存檔都不必知道選單和側邊欄長什麼樣子。
   新增項目前先想：能不能把要用的東西移到較低的層？只有「真的是上層的事」才放進來。 */
export interface WorkbenchParts {
  /** 狀態列 */
  markDirty(): void;
  markSaved(): void;
  updateBlockInfo(): void;
  updateCounts(): void;
  scheduleUI(): void;
  updateTitle(): void;
  /** 內容改過之後的例行更新：字數、大綱、排程存檔 */
  onEditedBase(skipDirty?: boolean): void;
  /** 選單、工具列、側邊欄 */
  buildMenubar(): void;
  renderSidebar(): void;
  tbUpdateHistory(): void;
  updateTplCopyBar(): void;
  createFromTemplate(): void;
  handleShortcut(event: KeyboardEvent): unknown;
  qoClose(): void;
  /** 尋找 */
  findOpen(): boolean;
  doSearch(): void;
  fbOptsApply(): void;
  /** 主題、語言、偏好設定 */
  setTheme(name: string): unknown;
  applyTheme(): unknown;
  applyThemeFromSettings(): unknown;
  /** 臺灣論文：畫面換成這份文件自己的版型、字級與字型 */
  syncThesisLayout(): void;
  setLang(lang: string): void;
  showPrefs(): void;
  /** 啟動後才有值 */
  readonly themeMode: { setMode(mode: string): string; commitEditing(): boolean } | undefined;
  readonly glide: { attach(): void } | undefined;
}
export const Workbench = {} as WorkbenchParts;
export function provideWorkbench(parts: WorkbenchParts): void { Object.defineProperties(Workbench, Object.getOwnPropertyDescriptors(parts)); }
