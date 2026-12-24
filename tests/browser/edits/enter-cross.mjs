export default async function run() {
  const md = "甲乙\n\n丙丁";
  files.push({id:'enter-cross',name:'enter-cross.md',content:md});
  switchFile('enter-cross');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  activate(0,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'(',bubbles:true,cancelable:true}));
  const original = '甲()乙\n\n丙丁';
  check(original);
  getSelection().setBaseAndExtent(editor.children[0].firstChild,3,editor.children[2].querySelector('p').firstChild,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  check('甲()\n丁');
  cmdUndo(); check(original);
  cmdUndo(); check(md);
  cmdRedo(); check(original);
  cmdRedo(); check('甲()\n丁');
}
