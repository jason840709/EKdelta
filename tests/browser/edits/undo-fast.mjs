export default async function run() {
  const md = "- [ ] 甲\n- [ ] 乙";
  files.push({id:'undo-fast',name:'undo-fast.md',content:md});
  switchFile('undo-fast');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  const click = i => editor.querySelectorAll('.task-check')[i].click();
  click(0);
  const first = '- [x] 甲\n- [ ] 乙';
  check(first);
  click(1);
  const second = '- [x] 甲\n- [x] 乙';
  check(second);
  cmdUndo(); check(first);
  cmdUndo(); check(md);
  cmdRedo(); check(first);
  cmdRedo(); check(second);
}
