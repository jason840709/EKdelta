/* 正規表示式的 ^ 和 $ 指每一段的開頭與結尾：列出幾筆，全部取代就改幾筆 */
export default async function run() {
  const md = '甲乙\n\n甲丙\n\n> <!-- noindent -->甲丁\n\n[^甲] 甲';
  files.push({id:'find-anchors',name:'find-anchors.md',content:md});
  const find = document.querySelector('#fb-input'), by = document.querySelector('#fb-rep'), rx = document.querySelector('#fb-rx');
  const all = (q, rep, want, count) => {
    switchFile('find-anchors'); if (serialize() !== md) throw Error('原文沒有還原');
    find.value = q; by.value = rep; openFind(true); if (!rx.classList.contains('on')) rx.click();
    find.value = q; doSearch(); const shown = document.querySelector('#fb-count').textContent.split('/')[1];
    if (+shown !== count) throw Error(JSON.stringify({ q, shown, count }));
    replaceAll(); if (serialize() !== want) throw Error(JSON.stringify({ q, want, got: serialize() }));
    cmdUndo(); if (serialize() !== md) throw Error('復原之後不一樣：' + serialize());
  };
  all('^甲', '新', '新乙\n\n新丙\n\n> <!-- noindent -->甲丁\n\n[^甲] 甲', 2);
  all('甲$', '尾', '甲乙\n\n甲丙\n\n> <!-- noindent -->甲丁\n\n[^甲] 尾', 1);
  all('[^甲\\n]丙', '新', md, 0);
  all('\\^甲', '新', '甲乙\n\n甲丙\n\n> <!-- noindent -->甲丁\n\n[新] 甲', 1);
  rx.click(); closeFind();
}
