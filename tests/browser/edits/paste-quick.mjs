export default async function run() {
  const md = "甲乙\n\n丙丁";
  files.push({id:'paste-quick',name:'paste-quick.md',content:md});
  switchFile('paste-quick');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const paste = text => {
    const data = new DataTransfer();
    data.setData('text/plain',text);
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  };
  activate(0,1);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  const node = editor.children[2].querySelector('p').firstChild;
  getSelection().collapse(node,1);
  paste('X');
  check('甲乙\n\n丙X丁');
  cmdUndo(); check(md);
}
