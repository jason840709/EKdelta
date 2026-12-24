export default async function run() {
  const md = "甲乙";
  files.push({id:'paste-sheet',name:'paste-sheet.md',content:md});
  switchFile('paste-sheet');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const paste = text => {
    const data = new DataTransfer();
    data.setData('text/plain',text);
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  };
  activate(0,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'(',bubbles:true,cancelable:true}));
  check('甲()乙');
  setCaret(editor.children[0],3);
  paste('A\tB\nC\tD');
  const pasted = '甲()\n| A | B |\n| --- | --- |\n| C | D |\n乙';
  check(pasted);
  cmdUndo(); check('甲()乙');
  cmdUndo(); check(md);
  cmdRedo(); check('甲()乙');
  cmdRedo(); check(pasted);
}
