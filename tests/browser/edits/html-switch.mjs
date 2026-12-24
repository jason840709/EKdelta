export default async function run() {
  const md = "<div>甲</div>";
  files.push({id:'html-switch',name:'html-switch.md',content:md});
  switchFile('html-switch');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const atomic = window.__CP162D_ATOMIC_COMPAT__;
  atomic.startHtml(0);
  files.push({id:'other',name:'乙.md',content:'乙**丙**'});
  switchFile('other');
  const el = editor.children[0], node = el.querySelector('p').firstChild;
  if (!startPlainEdit(el,0,node,1,1)) throw Error('未開啟局部編輯');
  document.execCommand('insertText',false,'X');
  check('乙X**丙**');
  if (atomic.active) throw Error('切檔後仍在編輯舊文件');
  cmdSrcMode();
  if (srcview.value !== '乙X**丙**') throw Error('切原始碼後文字遺失');
}
