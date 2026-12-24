/* 編輯區同時只有一個東西在輸入：段落、行內公式、表格，或論文頁面的編輯框。
   開始其中一種之前要先收掉其他幾種，所以它們彼此呼叫。
   大家都只認得這個介面，不直接互相匯入；實作由 app/wiring.js 接上。
   上層（指令、選單等）不要用它，直接匯入各個模組。 */
export interface EditingParts {
  /** 段落 */
  activate(i: number, off?: number | null): unknown;
  deactivate(commit?: boolean): unknown;
  rerender(i: number): unknown;
  insertBlockAfter(i: number, src: string): unknown;
  removeBlockAt(i: number): unknown;
  removeBlocks(i: number, count: number): void;
  mountDoc(md: string): unknown;
  onEdited(skipDirty?: boolean): unknown;
  onSelectionChange(): unknown;
  /** 行內公式與局部文字 */
  startMathEdit(span: Element, innerOff?: number | null, point?: unknown, rawCaretOverride?: unknown): unknown;
  commitMathEdit(...args: unknown[]): unknown;
  openStructuredEdit(i: number, rawOff: number | null, skipUndo?: boolean): unknown;
  startPlainEdit(el: Element, i: number, node: Node, offset: number, rawOff: number, skipUndo?: boolean, rawCaretAuthoritative?: boolean): boolean;
  applyBoundImageEdit(img: Element, transform: (raw: string) => string): unknown;
  /** 表格 */
  enterTableEdit(i: number, focusCell?: { r: number; c: number } | null, skipUndo?: boolean): unknown;
  exitTableEdit(): unknown;
  syncTableFromDOM(): unknown;
  /** 論文頁面 */
  openPaperEdit(i: number, off?: number | null): unknown;
  commitPaperEdit(): unknown;
  paginatePaper(): unknown;
  /** 其他 */
  applyListIndent(shift: boolean): boolean;
  resetEditModes(): void;
  srcRunNativeHistory(kind: string): unknown;
  /** 清單與引言的投影，啟動後才有值 */
  readonly containerAst: { apply(): unknown; pointToRaw(node: Node, off: number): any } | undefined;
  readonly containerEdit: { begin(i: number, off: number): unknown; contextFor(i: number, off: number): any; readonly context: any } | undefined;
  readonly paragraphView: Record<string, any> | undefined;
}
export const Editing = {} as EditingParts;
export function provideEditing(parts: EditingParts): void { Object.defineProperties(Editing, Object.getOwnPropertyDescriptors(parts)); }
