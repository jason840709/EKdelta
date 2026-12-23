/* 不是由我們的模組提供、但執行時存在的全域名稱 */
declare const katex: any;
declare const MathLive: any;
declare const MathfieldElement: any;
/* Chromium 的檔案系統介面，標準型別檔尚未收錄 */
declare const showDirectoryPicker: any;
declare module '*.md' { const text: string; export default text; }
declare module 'virtual:legacy-globals' {}
declare module '*.json' { const data: any; export default data; }
/* 對外介面、嵌入環境與診斷資料會掛在 window 上；程式內部不從這裡讀別的模組（layers.mjs 會擋） */
interface Window { [name: string]: any }
