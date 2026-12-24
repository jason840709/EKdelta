/* 標題內文的起點不能把尾端的 # 算進去，底線式標題也有內文座標。 */
export default async function run() {
  for (const heading of ['## 甲乙 ##', '甲乙\n=====']) {
    for (const md of [heading + '\n\n尾', '## 頭\n\n' + heading]) {
      const id = 'heading' + files.length;
      files.push({ id, name: 'h.md', content: md }); switchFile(id); editor.focus();
      const first = editor.children[0].firstElementChild.firstChild, last = editor.children[2].firstElementChild.firstChild;
      getSelection().setBaseAndExtent(first, 0, last, last.length);
      const data = new DataTransfer();
      editor.dispatchEvent(new ClipboardEvent('cut', { clipboardData: data, bubbles: true, cancelable: true }));
      if (data.getData('text/plain') !== md || serialize() !== '') throw Error(JSON.stringify({ md, rest: serialize(), cut: data.getData('text/plain') }));
      cmdUndo();
      if (serialize() !== md) throw Error('未還原標題 ' + md);
    }
    const id = 'word' + files.length;
    files.push({ id, name: 'word.md', content: heading }); switchFile(id); editor.focus();
    const n = editor.querySelector('.md-h').firstChild;
    getSelection().setBaseAndExtent(n, 0, n, 1);
    const data = new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    if (data.getData('text/plain') !== '甲') throw Error('只複製第一個字時位置不對 ' + heading);
  }
}
