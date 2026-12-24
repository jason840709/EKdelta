export default async function run() {
  const md = "前**甲乙丙**後";
  files.push({id:'type-inline',name:'type-inline.md',content:md});
  switchFile('type-inline');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  for (const [k,text] of [md,'前*甲乙丙*後','前甲乙丙**後**'].entries()){
    if (k){
      files.push({id:'type'+k,name:k+'.md',content:text});
      switchFile('type'+k);
    }
    editor.focus();
    const p=editor.querySelector('p.md-p');
    const node=k===2?p.firstChild:p.querySelector('[data-si]').firstChild;
    const start=node.data.indexOf('乙');
    getSelection().setBaseAndExtent(node,start+1,node,start);
    for(const data of ['x','y']){
      const event=new InputEvent('beforeinput',{inputType:'insertText',bubbles:true,cancelable:true,data});
      if(editor.dispatchEvent(event)) document.execCommand('insertText',false,data);
    }
    check(text.replace('乙','xy'));
    cmdUndo();check(text);
    cmdRedo();check(text.replace('乙','xy'));
  }
}
