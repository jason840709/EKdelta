/* 跨段只選甲到乙。未配對的符號是文字，真的連結才連同網址一起複製。 */
export default async function run() {
  for (const [md, copy, rest] of [
    ['## 甲\n\n乙*', '甲\n\n乙', '## *'],
    ['## *甲\n\n乙', '甲\n\n乙', '## *'],
    ['## 甲\n\n乙](/url)', '甲\n\n乙', '## ](/url)'],
    ['## 甲\n\n[乙](a(b))', '## 甲\n\n[乙](a(b))', ''],
  ]) {
    const id = 'literal' + files.length;
    files.push({ id, name: 'literal.md', content: md }); switchFile(id);
    editor.focus();
    const first = editor.children[0].firstElementChild.firstChild;
    const last = (editor.querySelector('a') ?? editor.children[2].firstElementChild).firstChild;
    const start = first.data.indexOf('甲');
    getSelection().setBaseAndExtent(last, 1, first, start);
    for (const type of ['copy', 'cut']) {
      const data = new DataTransfer();
      editor.dispatchEvent(new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }));
      if (data.getData('text/plain') !== copy || serialize() !== (type === 'copy' ? md : rest))
        throw Error(JSON.stringify({ md, type, copy: data.getData('text/plain'), got: serialize() }));
      if (type === 'copy') getSelection().setBaseAndExtent(first, start, last, 1);
    }
    cmdUndo();
    if (serialize() !== md) throw Error('剪下後未還原 ' + md);
  }
}
