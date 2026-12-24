/* 尋找列開著，點回同段的局部編輯框輸入，再用 F3 跳到結果。 */
export default async function run() {
  const md = '甲乙 **丙丁**\n\n尾', want = '甲新乙 **丙丁**\n\n尾';
  files.push({ id: 'pending-find', name: 'find.md', content: md }); switchFile('pending-find');
  openFind(false);
  document.querySelector('#fb-input').value = '乙'; doSearch();
  editor.focus();
  const el = editor.children[0], node = el.querySelector('p').firstChild;
  if (!startPlainEdit(el, 0, node, 1, 1)) throw Error('未進入局部編輯');
  document.execCommand('insertText', false, '新');
  if (serialize() !== want) throw Error('測試輸入不符 ' + serialize());
  gotoHit(1);
  if (serialize() !== want || getSelection().toString() !== '乙') throw Error('跳轉後遺失輸入或選錯字 ' + serialize());
  getSelection().selectAllChildren(editor);
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
  cmdUndo();
  if (serialize() !== want) throw Error('復原後遺失標記 ' + serialize());
}
