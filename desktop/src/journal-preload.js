'use strict';
// Sandboxed preload: expose exactly two operations to the original document.
const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame && /^(?:ekdeta|typora):\/\/app\/app\.html$/.test(location.href)) {
  contextBridge.exposeInMainWorld('ekdeltaJournal', {
    compile(mainTex, files) {
      if (typeof mainTex !== 'string' || mainTex.length > 8 * 1024 * 1024 ||
          !Array.isArray(files) || files.length > 128) throw Error('稿件太大或附件過多。');
      let total = 0;
      const payload = files.map(({ path, bytes }) => {
        if (typeof path !== 'string' || path.length > 240 || !(bytes instanceof Uint8Array) ||
            (total += bytes.byteLength) > 32 * 1024 * 1024) throw Error('附件格式錯誤或過大。');
        return { path, bytes: bytes.slice() };
      });
      return ipcRenderer.invoke('journal:compile', { mainTex, files: payload });
    },
    cancel: () => ipcRenderer.send('journal:cancel')
  });
}
