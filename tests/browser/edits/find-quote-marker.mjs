/* 比對的是拿掉 noindent 的內文。取代碰到引言前綴時也要留下原有指令。 */
export default async function run() {
  const md = '> <!-- noindent -->甲\n\n> <!-- noindent -->乙';
  const field = document.querySelector('#fb-input'), rx = document.querySelector('#fb-rx');
  for (const one of [false, true]) for (const [q, rep, want] of [
    ['^> (?=甲)', '> ', md],
    ['^> 甲$', '> 新', md.replace('甲', '新')],
    ['^> (?=甲)', '', md.slice(2)],
    ['甲$', '尾', md.replace('甲', '尾')],
  ]) {
    const id = 'quote' + files.length;
    files.push({ id, name: 'quote.md', content: md }); switchFile(id);
    openFind(true); if (!rx.classList.contains('on')) rx.click();
    field.value = q; document.querySelector('#fb-rep').value = rep; doSearch();
    if (one) { gotoHit(1); replaceOne(); } else replaceAll();
    if (serialize() !== want) throw Error(JSON.stringify({ q, one, got: serialize(), want }));
    cmdUndo();
    if (serialize() !== md) throw Error('取代後復原遺失縮排指令');
    closeFind();
  }
}
