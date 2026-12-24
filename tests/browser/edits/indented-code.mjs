/* 縮排程式碼沒有開頭圍欄。每行要各自扣掉四個空白或一個 Tab。 */
export default async function run() {
  for (const code of ['    甲乙', '\t甲乙', '    甲乙\n    丙丁']) {
    const md = code + '\n\n尾', id = 'indent-code' + files.length;
    files.push({ id, name: 'code.md', content: md }); switchFile(id); editor.focus();
    const host = editor.querySelector('pre code'), tail = editor.lastElementChild.querySelector('p').firstChild;
    const copy = () => {
      const data = new DataTransfer();
      editor.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
      return data.getData('text/plain');
    };
    const pos = host.textContent.length;
    setCaretRange(host, pos - 1, pos);
    if (copy() !== code.at(-1)) throw Error('複製程式碼的最後一字失敗 ' + JSON.stringify(copy()));
    getSelection().setBaseAndExtent(host.firstChild, 0, tail, 1);
    if (copy() !== md) throw Error('跨段複製遺漏縮排程式碼 ' + JSON.stringify(copy()));
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true, bubbles: true }));
    if (serialize() !== '') throw Error('刪除後殘留 ' + serialize());
    cmdUndo();
    if (serialize() !== md) throw Error('未還原縮排程式碼');
  }
}
