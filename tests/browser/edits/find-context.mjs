export default async function run() {
  const md = "甲乙 甲丙";
  files.push({id:'find-context',name:'find-context.md',content:md});
  switchFile('find-context');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  openFind(true);
  const field = document.querySelector('#fb-input');
  document.querySelector('#fb-rep').value = '新';
  field.value = '甲(?=乙)';
  document.querySelector('#fb-rx').click();
  gotoHit(1);
  document.querySelector('#fb-rep-one').click();
  check('新乙 甲丙');
  cmdUndo(); check(md);
}
