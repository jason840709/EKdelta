/* $ 和前瞻都不消耗文字。插入後，下一筆必須越過原本的零寬命中。 */
export default async function run() {
  for (const [query, rep, want] of [
    ['$', '尾', '甲乙尾\n丙乙尾'],
    ['(?=乙)', '新', '甲新乙\n丙新乙'],
    ['^', '首', '首甲乙\n首丙乙'],
    ['乙', '', '甲\n丙'],
  ]) {
    const id = 'empty-hit' + files.length;
    files.push({ id, name: 'empty.md', content: '甲乙\n丙乙' }); switchFile(id);
    openFind(true);
    const rx = document.querySelector('#fb-rx');
    if (!rx.classList.contains('on')) rx.click();
    document.querySelector('#fb-input').value = query;
    document.querySelector('#fb-rep').value = rep;
    findState.last = { i: -1, start: -1 };
    gotoHit(1); replaceOne(); replaceOne();
    if (serialize() !== want) throw Error(JSON.stringify({ query, want, got: serialize() }));
    closeFind();
  }
}
