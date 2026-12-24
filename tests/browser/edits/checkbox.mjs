export default async function run() {
  const md = "- [ ] 查閱 [x](notes.md)";
  files.push({id:'checkbox',name:'checkbox.md',content:md});
  switchFile('checkbox');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const click = () => editor.querySelector('.task-check,.cp162-task-check').click();
  click();
  check('- [x] 查閱 [x](notes.md)');
  click(); check(md);
  const nested = '- 大項\n  - [ ] 子項 [X]';
  files.push({id:'nested',name:'子項.md',content:nested});
  switchFile('nested');
  await new Promise(requestAnimationFrame);
  editor.querySelector('.cp162-task-check').click();
  check('- 大項\n  - [x] 子項 [X]');
}
