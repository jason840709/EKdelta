// 對外（測試、嵌入的網頁）沿用 1.3.2 的全域名稱。程式內部直接匯入 scanner.ts。
// Capture CommonJS if present; the renderer needs neither Node nor a preload.
import { inlineSyntax } from './scanner.ts';

declare const module: { exports: unknown };
const commonJS = typeof module === 'object' ? module : undefined;
if (commonJS?.exports) commonJS.exports = inlineSyntax;
else Object.defineProperty(globalThis, 'EKInlineSyntax', { value: inlineSyntax, configurable: true });
