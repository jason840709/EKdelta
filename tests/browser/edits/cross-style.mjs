export default async function run(){
  const md='前**甲乙丙**後文';
  for(const reverse of [false,true]){
    const id=reverse?'right':'left';
    files.push({id,name:id+'.md',content:md});switchFile(id);
    editor.focus();
    const p=editor.querySelector('p.md-p'), bold=p.querySelector('[data-si]').firstChild;
    if(reverse) getSelection().setBaseAndExtent(bold,2,p.firstChild,0);
    else getSelection().setBaseAndExtent(bold,1,p.lastChild,1);
    const data=new DataTransfer();
    data.setData('text/plain','X');
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    const want=reverse?'X**丙**後文':'前**甲**X文';
    if(serialize()!==want)throw Error(JSON.stringify({want,got:serialize()}));
    if(caretOffsetIn(editor.children[0])!==want.indexOf('X')+1)throw Error('游標離開貼上位置');
    cmdUndo();if(serialize()!==md)throw Error('未還原');
    cmdRedo();if(serialize()!==want)throw Error('重做錯誤');
  }
}
