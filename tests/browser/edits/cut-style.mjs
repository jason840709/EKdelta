export default async function run(){
  const md='前**甲乙丙**後文';
  for(const reverse of [false,true]){
    const id=reverse?'right':'left';
    files.push({id,name:id+'.md',content:md});switchFile(id);
    editor.focus();
    const p=editor.querySelector('p.md-p'), bold=p.querySelector('[data-si]').firstChild;
    if(reverse) getSelection().setBaseAndExtent(bold,2,p.firstChild,0);
    else getSelection().setBaseAndExtent(bold,1,p.lastChild,1);
    const copied=reverse?'前**甲乙**':'**乙丙**後';
    for (const action of ['copy','cut']){
      const data=new DataTransfer();
      editor.dispatchEvent(new ClipboardEvent(action,{clipboardData:data,bubbles:true,cancelable:true}));
      if(data.getData('text/plain')!==copied)throw Error('剪貼簿內容不符 '+data.getData('text/plain'));
      if(action==='copy' && serialize()!==md)throw Error('複製改變原文');
    }
    const want=reverse?'**丙**後文':'前**甲**文';
    if(serialize()!==want)throw Error(JSON.stringify({want,got:serialize()}));
    cmdUndo();if(serialize()!==md)throw Error('未還原');
    cmdRedo();if(serialize()!==want)throw Error('重做錯誤');
  }
}
