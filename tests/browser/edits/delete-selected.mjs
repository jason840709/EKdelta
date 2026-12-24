export default async function run() {
  const md = "前**甲乙丙**後";
  files.push({id:'delete-selected',name:'delete-selected.md',content:md});
  switchFile('delete-selected');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  for (const [i,key] of ['Backspace','Delete','Backspace','Delete'].entries()){
    const text=i<2?md:'前甲乙丙後',id='target'+i;
    files.push({id,name:id+'.md',content:text});
    switchFile(id);
    editor.focus();
    const el=editor.children[0], node=el.querySelector(i<2?'[data-si]':'p').firstChild;
    const a=node.data.indexOf('乙');
    getSelection().setBaseAndExtent(node,a+1,node,a);
    if (editor.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))){
      const inputType=key==='Delete'?'deleteContentForward':'deleteContentBackward';
      editor.dispatchEvent(new InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true}));
      document.execCommand(key==='Delete'?'forwardDelete':'delete');
    }
    check(text.replace('乙',''));
    cmdUndo();check(text);
    cmdRedo();check(text.replace('乙',''));
  }
}
