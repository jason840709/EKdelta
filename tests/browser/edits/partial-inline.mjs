export default async function run() {
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  for (const [i,token] of ['**甲乙丙**','*甲乙丙*','[甲乙丙](notes.md)','`甲乙丙`'].entries()){
    const text='前'+token+'後', id='s'+i;
    files.push({id,name:id+'.md',content:text}); switchFile(id);
    editor.focus();
    const span=editor.children[0].querySelector('[data-si]');
    setCaretRange(span,1,2);
    if (getSelection().toString()!=='乙') throw Error('目標字不是乙');
    const data = new DataTransfer(); data.setData('text/plain','X');
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    check(text.replace('乙','X'));
    cmdUndo();check(text);
    commitMathEdit();deactivate(true);   // 復原之後游標回到粗體裡，編輯框是開著的
    setCaretRange(editor.children[0].querySelector('[data-si]'),1,2);
    const cut=new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('cut',{clipboardData:cut,bubbles:true,cancelable:true}));
    check(text.replace('乙',''));
    if (cut.getData('text/plain')!=='乙') throw Error('剪下了別的文字');
    cmdUndo();check(text);
  }
}
