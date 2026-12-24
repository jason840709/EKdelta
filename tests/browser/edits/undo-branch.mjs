export default async function run() {
  const md = "甲";
  files.push({id:'undo-branch',name:'undo-branch.md',content:md});
  switchFile('undo-branch');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  activate(0,1);
  const key = key => editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  key('('); check('甲()');
  cmdUndo(); check(md);
  key('['); check('甲[]');
  cmdRedo(); check('甲[]');
  cmdUndo(); check(md);
  cmdRedo(); check('甲[]');
}
