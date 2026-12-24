export default async function run() {
  const md = "甲乙丙丁";
  files.push({id:'enter-selected',name:'enter-selected.md',content:md});
  switchFile('enter-selected');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const enter = shiftKey => editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey,bubbles:true,cancelable:true}));
  activate(0,1);
  setCaretRange(editor.children[0],1,3);
  enter(false);
  check('甲\n丁');
  cmdUndo(); check(md);
  const node = editor.children[0].firstChild;
  getSelection().setBaseAndExtent(node,3,node,1);
  enter(true);
  check('甲\n丁');
  cmdUndo(); check(md);
  const code = '```js\nabcdef\n```';
  files.push({id:'code',name:'code.md',content:code});
  switchFile('code');
  activate(0,7);
  setCaretRange(editor.children[0],7,11);
  enter(false);
  check('```js\na\nf\n```');
  cmdUndo(); check(code);
}
