export default async function run() {
  const md = "<!-- noindent -->原文\n\n> <!-- noindent -->noindent";
  files.push({id:'find-marker',name:'find-marker.md',content:md});
  switchFile('find-marker');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  openFind(true);
  const field = document.querySelector('#fb-input');
  document.querySelector('#fb-rep').value = '新';
  field.value = 'noindent';
  doSearch();
  if (findState.hits.length !== 1) throw Error('搜尋筆數不是 1');
  document.querySelector('#fb-rep-all').click();
  check('<!-- noindent -->原文\n\n> <!-- noindent -->新');
  cmdUndo(); check(md);
  field.value = '(?<word>noindent)';
  document.querySelector('#fb-rx').click();
  document.querySelector('#fb-rep-all').click();
  check('<!-- noindent -->原文\n\n> <!-- noindent -->新');
  cmdUndo(); check(md);
  field.value = '原文\\n\\n>';
  document.querySelector('#fb-rep-all').click();
  check('<!-- noindent -->新 <!-- noindent -->noindent');
}
