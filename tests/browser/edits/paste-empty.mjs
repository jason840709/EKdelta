export default async function run() {
  const md = "甲乙丙";
  files.push({id:'paste-empty',name:'paste-empty.md',content:md});
  switchFile('paste-empty');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  activate(0,1);
  setCaretRange(editor.children[0],1,2);
  const data = new DataTransfer();
  data.setData('application/x-example','test');
  editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  check(md);
  data.setData('text/plain','X');
  editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  check('甲X丙');
  files.push({id:'html',name:'區塊.md',content:'<div>甲乙丙</div>'});
  switchFile('html');
  window.__CP162D_ATOMIC_COMPAT__.startHtml(0);
  const ta = editor.querySelector('.cp162d-html-source');
  ta.setSelectionRange(6,7);
  ta.dispatchEvent(new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true}));
  check('<div>甲乙丙</div>');
}
