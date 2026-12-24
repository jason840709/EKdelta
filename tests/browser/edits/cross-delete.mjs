export default async function run() {
  const md = "甲乙\n\n# 丙丁戊己";
  files.push({id:'cross-delete',name:'cross-delete.md',content:md});
  switchFile('cross-delete');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  activate(2,3);
  const first = editor.children[0].querySelector('p').firstChild;
  const last = editor.children[2].firstChild;
  getSelection().setBaseAndExtent(last,3,first,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));
  check('甲丁戊己');
  cmdUndo(); check(md);
  const forward = '# 甲乙丙丁\n\n戊己';
  files.push({id:'forward',name:'正向.md',content:forward});
  switchFile('forward');
  activate(0,3);
  getSelection().setBaseAndExtent(editor.children[0].firstChild,3,editor.children[2].querySelector('p').firstChild,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'X',bubbles:true,cancelable:true}));
  check('# 甲X己');
  cmdUndo(); check(forward);
}
