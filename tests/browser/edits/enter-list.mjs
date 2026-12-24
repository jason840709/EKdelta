export default async function run() {
  const md = "- 甲乙丙丁";
  files.push({id:'enter-list',name:'enter-list.md',content:md});
  switchFile('enter-list');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  openStructuredEdit(0,3,true);
  setCaretRange(mathEditEl,1,3);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  check('- 甲\n- 丁');
  cmdUndo(); check(md);
  files.push({id:'q',name:'引言.md',content:'> 甲乙丙丁'});
  switchFile('q');
  openStructuredEdit(0,3,true);
  setCaretRange(mathEditEl,1,3);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  check('> 甲\n> 丁');
  cmdUndo(); check('> 甲乙丙丁');
}
