export default async function run() {
  const md = "甲乙\n丙丁";
  files.push({id:'delete-join',name:'delete-join.md',content:md});
  switchFile('delete-join');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  editor.focus();activate(0,2);
  const del=()=>{
    const useNative = editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}));
    if (useNative) document.execCommand('forwardDelete');
  };
  del();check('甲乙丙丁');
  if(editor.children.length!==1 || caretOffsetIn(editor.children[0])!==2) throw Error('段數或游標錯誤');
  cmdUndo();check(md);
  cmdRedo();check('甲乙丙丁');
  files.push({id:'next',name:'格式.md',content:'甲\n**乙**丙'});
  switchFile('next');activate(0,1);
  del();check('甲**乙**丙');
  cmdUndo();check('甲\n**乙**丙');
}
