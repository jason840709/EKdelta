export default async function run() {
  const md = "| A | B |\n| --- | --- |";
  files.push({id:'table-head',name:'table-head.md',content:md});
  switchFile('table-head');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  enterTableEdit(0,{r:0,c:1});
  exitTableEdit();
  check(md);
  enterTableEdit(0,{r:0,c:0});
  document.execCommand('insertText',false,'X');
  exitTableEdit();
  check(md.replace('A','AX'));
  enterTableEdit(0,{r:1,c:0});
  document.execCommand('insertText',false,'新');
  exitTableEdit();
  check(md.replace('A','AX')+'\n| 新 |  |');
}
