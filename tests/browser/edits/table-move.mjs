export default async function run() {
  const md = '| A | B |\n| :--- | ---: |\n| 甲 | 乙 |\n| 丙 | 丁 |';
  files.push({id:'move',name:'搬移.md',content:md});
  switchFile('move');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  enterTableEdit(0,{r:1,c:0});
  tableOp('colNext');
  const moved = '| B | A |\n| ---: | :--- |\n| 乙 | 甲 |\n| 丁 | 丙 |';
  check(moved);
  tableOp('colDel');
  check('| B |\n| ---: |\n| 乙 |\n| 丁 |');
  exitTableEdit();
  cmdUndo(); check(moved);
  cmdUndo(); check(md);
  enterTableEdit(0,{r:1,c:0});
  tableOp('rowDown');
  check('| A | B |\n| :--- | ---: |\n| 丙 | 丁 |\n| 甲 | 乙 |');
  tableOp('rowUp');
  exitTableEdit();
  check(md);
}
