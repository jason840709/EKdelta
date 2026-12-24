/* 段尾按向前刪除，下一段是程式碼、表格或分隔線：不能接在一起，否則圍欄和框線會壞掉。 */
export default async function run() {
  const cases = ['甲乙\n```js\nlet a;\n```\n\n尾', '甲乙\n| a | b |\n|---|---|\n| 1 | 2 |', '甲乙\n***\n丙', '甲乙\n$$\nx\n$$'];
  for (const [k, md] of cases.entries()) {
    files.push({ id: 'solid' + k, name: 'x.md', content: md }); switchFile('solid' + k); activate(0, 2);
    await new Promise((r) => setTimeout(r, 60));
    if (editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))) throw Error('瀏覽器會自己合併畫面：' + md);
    if (serialize() !== md) throw Error(JSON.stringify({ want: md, got: serialize() }));
  }
}
