/* protocol.js — ekdeta:// 自訂協定，供應 App 內附的畫面程式與 LaTeX 引擎。

   不用 file:// 有兩個原因：file:// 不能 fetch，引擎載不起來；而且來源固定是 ekdeta://app，
   使用者的文件與設定（存在瀏覽器資料庫）不會因為 App 換位置或更新就讀不到。

   路由：
     ekdeta://app/            → 內附的 index.html
     ekdeta://app/<檔名>      → 內附的程式檔
     ekdeta://app/engine/<檔> → <使用者資料夾>/engine/<檔>（串流，不會整個讀進記憶體） */
'use strict';

const fs = require('fs');
const path = require('path');
const { Readable } = require('node:stream');
const { app, protocol } = require('electron');
const store = require('./store');

/* 1.2.7：協定由 profile.js 依使用者資料夾決定（新安裝 ekdeta，舊 Typora HTML 資料夾沿用 typora），
   main.js 在 ready 之前呼叫 setScheme。 */
let SCHEME = 'ekdeta';
function setScheme(s) { if (/^[a-z][a-z0-9+.-]*$/.test(String(s || ''))) SCHEME = String(s); }
const HOST = 'app';
/* 打包後在 App 的 resources/app/；開發時直接用根目錄建置好的 dist/desktop/ */
const PAGE = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname, '..', '..', 'dist', 'desktop');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  /* ★ .wasm 必須是 application/wasm，否則 WebAssembly.instantiateStreaming 會拒收，
     BusyTeX 的 32MB wasm 就載不起來。這是最容易踩到的一個雷。 */
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function mimeOf(p) {
  return MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
}

function textResponse(status, msg) {
  return new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

/* 路徑穿越防護：解析後必須仍在允許的根目錄底下 */
function safeJoin(root, rel) {
  const target = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  const rootResolved = path.resolve(root);
  if (target !== rootResolved && !target.startsWith(rootResolved + path.sep)) return null;
  return target;
}

function fileResponse(filePath, method) {
  let st;
  try { st = fs.statSync(filePath); } catch (e) {
    return textResponse(404, '找不到檔案：' + path.basename(filePath));
  }
  if (!st.isFile()) return textResponse(404, '不是檔案');

  const headers = {
    'content-type': mimeOf(filePath),
    'content-length': String(st.size),
    'cache-control': 'no-store'
  };
  if (method === 'HEAD') return new Response(null, { status: 200, headers });

  /* 用 Node 串流轉 Web 串流：199MB 的 texlive-recommended.data 全程串流，
     不會一次讀進記憶體。 */
  const body = Readable.toWeb(fs.createReadStream(filePath));
  return new Response(body, { status: 200, headers });
}

/* 必須在 app ready **之前**呼叫 */
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: {
      standard: true,        // 有正常的 origin（localStorage / IndexedDB 才穩定）
      secure: true,          // 視為安全來源（Worker、WASM、crypto.subtle 需要）
      supportFetchAPI: true, // ★ autoLoad 的 fetch 靠這個
      stream: true,          // 大檔串流
      corsEnabled: true,
      codeCache: true,       // 記住編譯過的程式，第二次起開得更快
      bypassCSP: false
    }
  }]);
}

/* 必須在 app ready **之後**呼叫 */
function install() {
  protocol.handle(SCHEME, (request) => {
    let url;
    try { url = new URL(request.url); } catch (e) { return textResponse(400, '網址格式錯誤'); }

    if (url.hostname !== HOST) return textResponse(404, '未知的 host：' + url.hostname);

    let rel = decodeURIComponent(url.pathname || '/');
    if (rel === '/' || rel === '/app.html') rel = '/index.html';

    const engine = rel.startsWith('/engine/');
    const target = engine ? safeJoin(store.engineDir(), rel.slice('/engine/'.length)) : safeJoin(PAGE, rel);
    if (!target) return textResponse(403, '路徑不合法');
    if (engine || fs.existsSync(target)) return fileResponse(target, request.method);

    return textResponse(404, '找不到：' + rel);
  });
}

module.exports = { get SCHEME() { return SCHEME; }, setScheme, HOST, registerScheme, install, indexUrl: () => `${SCHEME}://${HOST}/app.html` };
