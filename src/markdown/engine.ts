/* Markdown 的解析與渲染會互相遞迴：段落裡有行內文字，清單裡又有段落。
   這個資料夾裡的檔案遇到遞迴時只呼叫這個介面，實作由 app/wiring.js 接上。
   資料夾外面的程式不要用它，直接匯入 render.js 等檔案。 */
type Line = any;
type Node = any;
export interface MarkdownParts {
  /** 行內文字 → HTML */
  inlineMD(src: string): string;
  /** 一個區塊是標題、清單、表格還是一般段落 */
  blockType(src: string): string;
  cp162IsAtomic(line: Line): boolean;
  cp162ParseAtomic(line: Line, ctx?: unknown): Node | null;
  cp162ParseParagraph(lines: Line[], i: number, ctx: unknown): Node;
  cp162ParseSequence(lines: Line[], ctx: unknown): Node[];
  /** 目前文件的無損模型，用來換算原文位置 */
  cp162Doc(): any;
}
export const Markdown = {} as MarkdownParts;
export function provideMarkdown(parts: MarkdownParts): void { Object.assign(Markdown, parts); }
