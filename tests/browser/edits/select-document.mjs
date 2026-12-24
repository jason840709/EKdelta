/* 全選對應整份文件，包含畫面沒有文字節點的標記、圍欄和結尾換行。 */
export default async function run() {
  for (const md of ['## 標題', '- [ ] 待辦', '> 引言', '```js\nx\n```', '$$\nx\n$$', '標題\n=====\n\n尾', '---\ntitle: A\n---\n\n尾', '    甲\n\n尾', '甲\n']) {
    const id = 'whole' + files.length;
    files.push({ id, name: 'whole.md', content: md }); switchFile(id); editor.focus();
    if (editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, cancelable: true, bubbles: true }))) document.execCommand('selectAll');
    const data = new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('cut', { clipboardData: data, bubbles: true, cancelable: true }));
    if (data.getData('text/plain') !== md || serialize() !== '') throw Error(JSON.stringify({ md, cut: data.getData('text/plain'), rest: serialize() }));
    cmdUndo();
    if (serialize() !== md) throw Error('全選剪下無法復原 ' + md);
  }
}
