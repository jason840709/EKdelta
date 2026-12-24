export default async function run() {
  const md = "<div>重要文字</div>\n\n| A | B |\n| --- | --- |\n| 甲 | 乙 |\n| 丙 | 丁 |";
  files.push({id:'html-table',name:'html-table.md',content:md});
  switchFile('html-table');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const atomic = window.__CP162D_ATOMIC_COMPAT__;
  if (!atomic.startHtml(0)) throw Error('未開啟 HTML');
  const ta = editor.querySelector('.cp162d-html-source');
  ta.value = '<div>修改後</div>';
  ta.dispatchEvent(new Event('input',{bubbles:true}));
  const next = md.replace('重要文字','修改後');
  check(next);
  editor.querySelector('table.md-table td').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
  if (!tableEdit) throw Error('未進入表格');
  exitTableEdit();
  check(next);
  if (atomic.active) throw Error('前一個編輯框未關閉');
}
