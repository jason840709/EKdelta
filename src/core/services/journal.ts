/* 國際論文模式的核心（journal/kernel.js）。
   存檔、切換檔案、主題等較低或平行的模組只需要知道「現在是不是國際論文模式」
   以及「這份文件的期刊設定」，所以介面放在這裡，由 journal/kernel.js 啟動時登記。
   登記之前是 null。 */
export interface JournalDocumentSettings {
  isApplying?(): boolean;
  normalizeRuntime?(target: unknown, options: { replace: boolean; reason: string }): { changed: boolean };
  persistentGlobalValues?(): Record<string, unknown>;
  acceptPersistentGlobalValues?(raw: object): void;
  flushRuntime?(reason: string): unknown;
  activateActive?(options: { reason: string }): unknown;
  runtimeChanged?(...args: unknown[]): unknown;
}
export interface JournalKernel {
  isIntlMode(): boolean;
  enterIntlMode(): unknown;
  currentMode(): string;
  flags(): Record<string, any>;
  setFlag(name: string, value: unknown): unknown;
  /** 依名稱取得期刊模組：parser、emit、engine、orch… */
  need(id: string): any;
  callHook(name: string, ...args: unknown[]): { handled: boolean; value?: unknown };
  registry: { revtexDocumentSettings?: JournalDocumentSettings; [id: string]: any };
  [member: string]: any;
}
export let Journal: JournalKernel | null = null;
export function provideJournal(kernel: JournalKernel): void { Journal = kernel; }
