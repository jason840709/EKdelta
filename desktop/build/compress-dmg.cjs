/* 打包完成後，把 Mac 安裝檔換成壓得比較小的 ULMO 格式（macOS 10.15 起可開；本軟體需要 13 以上）。
   內容不變，只差下載大小。electron-builder 的設定沒有這個格式，所以在這裡轉。 */
const { execFileSync } = require('node:child_process');
const { renameSync, statSync } = require('node:fs');
module.exports = ({ artifactPaths }) => {
  for (const path of artifactPaths.filter((p) => p.endsWith('.dmg'))) {
    const before = statSync(path).size, small = path.replace(/\.dmg$/, '.ulmo.dmg');
    execFileSync('hdiutil', ['convert', path, '-quiet', '-format', 'ULMO', '-o', small]);
    execFileSync('hdiutil', ['verify', '-quiet', small]);
    renameSync(small, path);
    console.log(`安裝檔：${(before / 1e6).toFixed(1)} → ${(statSync(path).size / 1e6).toFixed(1)} MB`);
  }
  return [];
};
