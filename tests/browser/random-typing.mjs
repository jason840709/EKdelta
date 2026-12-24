/* 隨機操作，每一步都核對：沒有刪字的動作，原稿一個字都不能少、也不能多；刪字只能刪掉選到的或游標旁的那一個，刪一個詞、刪到行首只能少掉連在一起的一段；
   寫著「已儲存」時，存檔就等於原稿；復原只會回到出現過的樣子，全部復原就是最初的原稿。
     node tests/browser/random-typing.mjs [秒數] [起始種子]     失敗時印出種子與步驟，同一個種子可以重跑：--seed N */
import { withApp } from './harness.mjs';

const args = process.argv.slice(2), only = args.includes('--seed') ? +args[args.indexOf('--seed') + 1] : 0, seconds = +args[0] || 40, first = only || +args[1] || 1;
const SAMPLES = [
  '甲乙丙丁。', '## 標題甲乙', '- 甲乙丙\n- 丁戊 **己庚** 辛\n- 壬癸', '- 甲\n  - 乙丙\n    - 丁戊\n- 己', '1. 甲乙\n2. 丙 `丁戊` 己', '- [ ] 甲乙\n- [x] 丙丁', '> 甲乙 **丙丁** 戊', '> 甲乙\n> 丙丁', '> - 甲乙\n> - 丙丁', '甲 **乙丙** 丁 *戊己* 庚', '甲 [乙丙](https://example.com) 丁戊', '甲 `乙丙` 丁 ~~戊己~~ 庚', '**甲乙** 丙 ***丁戊***', '甲 $x^2$ 乙丙', '甲[^1] 乙丙', '甲乙  \n丙丁', '- 甲 [乙丙](https://example.com) 丁', '| 甲乙 | 丙 |\n| --- | --- |\n| 丁 | **戊** 己 |', '```js\n甲乙\n丙\n```',
];
const letters = (s) => s.replace(/[^\u3400-\u4dbf]/g, '');
const removed = (before, after) => { let k = 0; const gone = []; for (const c of before) if (after[k] === c) k++; else gone.push(c); return k === after.length ? gone.join('') : null; };   // after 是 before 拿掉一些字；不是就 null

async function trial(page, seed) {
  let state = seed * 7919 + 13; const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); }, pick = (list) => list[random(list.length)];
  let code = 0x3400; const fresh = (s) => s.replace(/[\u4e00-\u9fff]/g, () => String.fromCharCode(code++));
  const md = Array.from({ length: 3 + random(4) }, () => fresh(pick(SAMPLES))).join('\n\n') + '\n\n' + fresh('甲乙丙'), log = [], seen = [md];
  const now = () => page.evaluate(() => ({ away: document.activeElement === document.body, text: serialize(), stored: files.find((f) => f.id === activeId).content, saved: /^已儲存/.test(document.querySelector('#save-state').textContent) && !saveNeeded, picked: getSelection().isCollapsed ? '' : getSelection().toString(), view: editor.innerText }));
  await page.evaluate(async (md) => { const id = 'r' + files.length; files.push({ id, name: id + '.md', content: md }); switchFile(id); await saveNow(); }, md); await page.waitForTimeout(80);
  const fail = (why, extra = '') => `種子 ${seed}：${why}\n  原稿 ${JSON.stringify(md)}\n  步驟 ${log.join(' → ')}\n  ${extra}`;
  const click = async (extend) => {
    const at = await page.evaluate((k) => { const spots = [], w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { if (n.parentElement.closest('.cp162-source-shadow,.katex-mathml,.table-toolbar,button') || !n.parentElement.getClientRects().length) continue; for (let i = 0; i < n.data.length; i++) if (/[\u3400-\u4dbf]/.test(n.data[i])) spots.push([n, i]); } if (!spots.length) { const b = editor.getBoundingClientRect(); return ['空白', b.left + 60, b.top + 60]; } const [n, i] = spots[k % spots.length]; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); n.parentElement.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const b = r.getBoundingClientRect(); return [n.data[i], k % 2 ? b.right - 1 : b.left + 1, b.top + b.height / 2]; }, random(997));
    log.push((extend ? '⇧點' : '點') + at[0]); if (extend) await page.keyboard.down('Shift'); await page.mouse.click(at[1], at[2], { delay: 15 }); if (extend) await page.keyboard.up('Shift');
  };
  let before = await now();
  for (let step = 0; step < 26; step++) {
    const roll = step ? random(100) : 0; let kind = '不變', typed = '';
    if (roll < 26) await click(false);
    else if (roll < 54) { typed = String.fromCharCode(code++); log.push('打' + typed); kind = before.picked ? '取代' : '打字'; await page.keyboard.type(typed); }
    else if (roll < 61) { const key = pick(['Backspace', 'Delete']); log.push(key); kind = '刪'; await page.keyboard.press(key); }
    else if (roll < 63) { const key = pick(['Alt+Backspace', 'Meta+Backspace', 'Alt+Delete', 'Control+k', 'Meta+x']); log.push(key); kind = key === 'Meta+x' ? '刪' : '刪一段'; await page.keyboard.press(key); }
    else if (roll < 66) { log.push('Enter'); kind = 'Enter'; await page.keyboard.press('Enter'); }
    else if (roll < 74) { const key = pick(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']); log.push(key); await page.keyboard.press(key); }
    else if (roll < 80) { const key = pick(['Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+Home', 'Shift+End']), n = 1 + random(3); log.push(key + '×' + n); for (let k = 0; k < n; k++) await page.keyboard.press(key); }
    else if (roll < 88) { log.push('復原'); kind = '復原'; await page.keyboard.press('Meta+z'); }
    else if (roll < 91) { log.push('重做'); kind = '復原'; await page.keyboard.press('Meta+Shift+z'); }
    else if (roll < 94) { log.push('存檔'); await page.keyboard.press('Meta+s'); }
    else if (roll < 97) { log.push('換檔再回來'); await page.evaluate(async () => { const id = activeId; switchFile(files[0].id); await new Promise((r) => setTimeout(r, 40)); switchFile(id); }); seen.length = 0; }
    else { log.push('等存好'); await page.waitForTimeout(1500); }
    await page.waitForTimeout(pick([20, 60, 120]));
    const after = await now(), a = letters(before.text), b = letters(after.text);
    if (kind === '不變' && after.text !== before.text && letters(after.text) !== a) return fail('沒有改字的動作卻改了原稿', JSON.stringify([before.text, after.text]));
    // 換檔回來、畫面停在中間時沒有游標（away），打字本來就沒有作用
    if (kind === '打字' && !(before.away && after.text === before.text && !after.view.includes(typed))) { const rest = b.replace(typed, ''); if (rest !== a || !b.includes(typed)) return fail('打字之後不對', JSON.stringify([before.text, after.text])); }
    // 跨段選取碰到表格的一部分時，表格整個留著（selection-source.ts），其他選到的字照樣拿掉
    const inTables = letters(before.text.split('\n').filter((line) => line.startsWith('|')).join('')), chosen = letters(before.picked), outside = [...chosen].filter((c) => !inTables.includes(c));
    const kept = outside.length && outside.length < chosen.length, wanted = (gone) => [chosen, ...(kept ? [outside.join('')] : [])].some((s) => [...gone].sort().join('') === [...s].sort().join(''));
    if (kind === '取代') { const rest = b.replace(typed, ''), gone = removed(a, rest); if (!b.includes(typed) || gone === null || !wanted(gone)) return fail('取代之後不對，選的是 ' + before.picked, JSON.stringify([before.text, after.text])); }
    if (kind === '刪' || kind === 'Enter') { const gone = removed(a, b), most = before.picked ? letters(before.picked).length : kind === '刪' ? 1 : 0; if (gone === null || gone.length > most || (before.picked && gone.length && !wanted(gone))) return fail(kind + ' 之後不對，選的是「' + before.picked + '」', JSON.stringify([before.text, after.text])); }
    if (kind === '刪一段') { const gone = removed(a, b); if (gone === null || !(before.picked ? [...gone].every((c) => before.picked.includes(c)) : a.includes(gone))) return fail('刪一段之後不對，選的是「' + before.picked + '」', JSON.stringify([before.text, after.text])); }
    if (kind === '復原' && !seen.some((s) => letters(s) === b)) return fail('復原到沒出現過的樣子', JSON.stringify([before.text, after.text]));
    if (after.saved && after.stored !== after.text) return fail('寫著已儲存，存的卻不一樣', JSON.stringify([after.stored, after.text]));
    const view = letters(after.view); if ([...new Set(b)].some((c) => !view.includes(c)) || [...new Set(view)].some((c) => !b.includes(c))) return fail('畫面和原稿不一樣', JSON.stringify([after.view, after.text]));
    if (!seen.length || seen.at(-1) !== after.text) seen.push(after.text); before = after;
  }
  await page.evaluate(() => { for (let n = 0; n < 60 && undoStack.length; n++) cmdUndo(); }); await page.waitForTimeout(60);
  const last = await now(); if (!log.includes('換檔再回來') && letters(last.text) !== letters(md)) return fail('全部復原沒有回到最初', JSON.stringify(last.text));
  return page.errors.length ? fail('程式出錯 ' + page.errors.splice(0).join('；')) : '';
}
const until = Date.now() + seconds * 1000, bad = []; let next = first, done = 0;
await Promise.all((only ? [0] : [0, 1, 2]).map(() => withApp(async ({ page }) => { do { const seed = next++; let why; try { why = await trial(page, seed); } catch (e) { why = `種子 ${seed} 中斷：${String(e.message).split('\n')[0]}`; } done++; if (why) bad.push(why); } while (!only && Date.now() < until); })));
for (const b of bad.slice(0, 14)) console.log('✖ ' + b); console.log(`隨機打字：${done} 串，不對 ${bad.length}`); process.exit(bad.length ? 1 : 0);
