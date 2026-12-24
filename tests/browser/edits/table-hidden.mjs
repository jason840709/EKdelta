export default async function run() {
  const md = "| A | B |\n| --- | --- |\n| 甲 | 乙 | 保留這些 |\n| 丙 | 丁 |";
  files.push({id:'table-hidden',name:'table-hidden.md',content:md});
  switchFile('table-hidden');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  enterTableEdit(0,{r:1,c:0});
  exitTableEdit();
  check(md);
  enterTableEdit(0,{r:1,c:0});
  document.execCommand('insertText',false,'X');
  exitTableEdit();
  check(md.replace('甲','甲X'));
  cmdUndo(); check(md);
  enterTableEdit(0,{r:1,c:0});
  tableOp('rowDown'); tableOp('colNext');
  exitTableEdit();
  check('| B | A |\n| --- | --- |\n| 丁 | 丙 |\n| 乙 | 甲 | 保留這些 |');
  const short = '| A | B |\n| --- | --- |\n| 甲 |';
  files.push({id:'short',name:'短列.md',content:short});
  switchFile('short');
  enterTableEdit(0,{r:1,c:0});
  exitTableEdit();
  check(short);
}
