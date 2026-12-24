export default async function run() {
  const md = "甲";
  files.push({id:'pairs',name:'pairs.md',content:md});
  switchFile('pairs');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  activate(0,1);
  for (const key of '()[]{}') {
    const native = editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    if (native) document.execCommand('insertText',false,key);
  }
  check('甲()[]{}');
  if (caretOffsetIn(editor.children[0]) !== 7) throw Error('游標未在括號後');
  setCaretRange(editor.children[0],0,1);
  if (!editor.dispatchEvent(new KeyboardEvent('keydown',{key:')',bubbles:true,cancelable:true})))
    throw Error('選字時右括號不應觸發包覆');
}
