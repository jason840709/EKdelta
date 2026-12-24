export default async function run() {
  const md = "| A | B |\n| --- | --- |\n| 甲 | 乙 |\n| 丙 | 丁 |";
  files.push({id:'table-click',name:'table-click.md',content:md});
  switchFile('table-click');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const td = editor.querySelector('table.md-table tr:last-child td:last-child');
  if (td.textContent.trim() !== '丁') throw Error('測試格位置錯誤');
  td.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
  if (!document.execCommand('insertText',false,'X')) throw Error('無法輸入');
  exitTableEdit();
  check(md.replace('丁','丁X'));
  cmdUndo(); check(md);
}
