/* 全部測試。任何一項失敗，結束碼就不是 0。
   同一組裡的項目同時跑，組與組之間依序；太多瀏覽器同時開會讓電腦過載，結果就不可信，所以不要合併成一組。 */
import { spawn } from 'node:child_process';
const browser = (name) => ['node', '--test', '--test-timeout=120000', '--test-force-exit', `tests/browser/${name}.test.mjs`];
const run = (script) => ['npm', 'run', '--silent', script];
const groups = [
  [['建置', run('build')]],
  [['型別與分層', run('check')], ['引擎單獨執行', run('test:unit')], ['1.3.2 的測試', run('test:legacy')], ['桌面版', run('test:desktop')], ['論文版面', browser('thesis-layout')]],
  [['存檔', browser('storage')], ['長文件', browser('long-document')], ['點完馬上按鍵', browser('quick-keys')], ['中文行的鬆緊', browser('even-lines')]],
  [['遠處段落的位置', browser('offscreen-exact')], ['開大檔案的記憶體', run('test:memory')]],
  [['長文件畫面對照', run('test:view')]],
  [['新舊對照', run('test:parity')]],
  [['隨機操作對照', run('test:operations')], ['原始碼模式對照', run('test:source')]],
  [['論文版面對照', run('test:thesis')]],
  [['各種螢幕倍率', run('test:ratio')], ['Safari 核心', run('test:safari')]],
  [['交出去的論文', run('test:golden')]],
  [['列印與匯出對照', run('test:print')]],
];
const failed = [], began = Date.now(), seconds = (from) => ((Date.now() - from) / 1000).toFixed(0);
for (const group of groups) {
  await Promise.all(group.map(([name, [command, ...args]]) => new Promise((done) => {
    const start = Date.now(), child = spawn(command, args);
    let out = '';
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      console.log(`${code === 0 ? '通過' : '失敗'}  ${name}（${seconds(start)} 秒）`);
      if (code !== 0) { failed.push(name); console.log(out.trim().split('\n').slice(-25).join('\n')); }
      done();
    });
  })));
}
console.log(`${failed.length ? '有失敗：' + failed.join('、') : '全部通過'}（共 ${seconds(began)} 秒）`);
process.exitCode = failed.length ? 1 : 0;
