export default async function run() {
  const md = "甲乙";
  files.push({id:'find-query',name:'find-query.md',content:md});
  switchFile('find-query');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  openFind(true);
  const field = document.querySelector('#fb-input');
  document.querySelector('#fb-rep').value = '新';
  field.value = '甲';
  gotoHit(1);
  field.value = '乙';
  field.dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('#fb-rep-one').click();
  check(md);
  document.querySelector('#fb-rep-one').click();
  check('甲新');
  cmdUndo(); check(md);
}
