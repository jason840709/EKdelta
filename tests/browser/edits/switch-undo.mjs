export default async function run() {
  const md = "甲";
  files.push({id:'switch-undo',name:'switch-undo.md',content:md});
  switchFile('switch-undo');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const key = key => editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  activate(0,1);
  key('('); check('甲()');
  files.push({id:'other',name:'乙.md',content:'乙'});
  switchFile('other');
  activate(0,1);
  key('['); check('乙[]');
  cmdUndo(); check('乙');
  cmdRedo(); check('乙[]');
}
