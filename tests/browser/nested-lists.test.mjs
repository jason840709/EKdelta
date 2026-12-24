/* 巢狀清單：縮排用兩格、四格或 Tab，不論幾層、每層幾項，一般畫面、論文、匯出 HTML 都要是真正的清單。
   1.3.2 只要連續兩行縮排四格以上，就當成程式碼或接成一行文字。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withApp } from './harness.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
/** 原稿 → 層級樹（括號表示下一層） */
const TREES = [
  ['- 甲\n  - 乙\n    - 丙\n    - 丁\n  - 戊\n- 己', '甲(乙(丙,丁),戊),己'], ['- 甲\n    - 乙\n    - 丙\n- 丁', '甲(乙,丙),丁'], ['- 甲\n    - 乙\n        - 丙\n            - 丁\n            - 戊', '甲(乙(丙(丁,戊)))'],
  ['- 甲\n\t- 乙\n\t\t- 丙\n\t\t- 丁', '甲(乙(丙,丁))'], ['1. 甲\n    1. 乙\n    2. 丙\n2. 丁', '甲(乙,丙),丁'], ['- 甲\n\n    - 乙\n\n    - 丙', '甲(乙,丙)'], ['- [ ] 甲\n    - [x] 乙\n    - [ ] 丙', '甲(乙,丙)'], ['* 甲\n    1. 乙\n    2. 丙\n* 丁', '甲(乙,丙),丁'],
];
/** 真正的縮排程式碼不受影響 */
const CODE = ['甲\n\n    - 乙', '甲\n\n    - 乙\n    - 丙', '    code\n    - x', '- 甲\n\n乙\n\n    - 丙\n    - 丁', '# 標題\n    code\n    - x'];
const tree = `(root) => { const own = (li) => [...li.childNodes].filter((n) => !(n instanceof Element && n.matches('ul,ol'))).map((n) => n.textContent).join('').replace(/[\\s\\u200b]/g, ''); const list = (el) => [...el.children].filter((c) => c.matches('li')).map((li) => { const kids = [...li.querySelectorAll(':scope > ul, :scope > ol')].map(list).join(','); return own(li) + (kids ? '(' + kids + ')' : ''); }).join(','); return [...root.querySelectorAll('ul,ol')].filter((l) => !l.parentElement.closest('ul,ol') && !l.closest('.cp162-source-shadow')).map(list).join(','); }`;
const show = (page, md) => page.evaluate(async (md) => { const id = 'n' + files.length; files.push({ id, name: 'x.md', content: md }); switchFile(id); editor.focus(); await new Promise((r) => setTimeout(r, 120)); }, md);

test('畫面、匯出 HTML 與論文', () => withApp(async ({ page }) => {
  const wrong = [];
  /** 項目的順序、沒有程式碼框，而且愈深的愈靠右 */
  const placed = async (where, md, want) => {
    const { items, left, code } = await page.evaluate(() => { const out = [], w = document.createTreeWalker(editor, 4); for (let n; (n = w.nextNode());) { const text = n.data.replace(/[\s\u200b]/g, ''); if (!text || n.parentElement.closest('.cp162-source-shadow')) continue; const r = document.createRange(); r.selectNodeContents(n); out.push([text, Math.round(r.getBoundingClientRect().left)]); } return { items: out.slice(1, -1).map((x) => x[0]).join(''), left: out.slice(1, -1).map((x) => x[1]), code: editor.querySelectorAll('pre').length }; });
    let level = 0; const levels = []; for (const c of want) if (c === '(') level++; else if (c === ')') level--; else if (c !== ',') levels.push(level);
    if (items !== want.replace(/[(),]/g, '') || code || !levels.every((l, k) => !k || Math.sign(l - levels[k - 1]) === Math.sign(left[k] - left[k - 1]))) wrong.push([where, md, items, left.join(), code]);
  };
  for (const [md, want] of TREES) {
    await show(page, '首\n\n' + md + '\n\n尾'); await placed('畫面', md, want);
    const html = await page.evaluate(async (f) => { let text = ''; const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click; URL.createObjectURL = (b) => { b.text().then((t) => { text = t; }); return 'blob:none'; }; HTMLAnchorElement.prototype.click = function () {}; await exportHTML(); for (let n = 0; n < 50 && !text; n++) await new Promise((r) => setTimeout(r, 30)); URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; return eval(f)(new DOMParser().parseFromString(text, 'text/html').body); }, tree); if (html !== want) wrong.push(['匯出', md, html]);
  }
  for (const md of CODE) { await show(page, md); const n = await page.evaluate(() => [...editor.querySelectorAll('pre')].filter((p) => p.textContent.includes('- ')).length); if (n !== 1) wrong.push(['應該是一塊程式碼', md, n]); }
  await page.evaluate(() => __CP170B_THEME_MODE__.setMode('twthesis'));
  for (const [md, want] of TREES) { await show(page, '首\n\n' + md + '\n\n尾'); await rest(300); await placed('論文', md, want); }
  assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
}));

test('在深層項目裡編輯', () => withApp(async ({ page }) => {
  /** 點「丙」前面，按這些鍵，得到的原稿 */
  const md = '- 甲\n    - 乙\n        - 丙\n        - 丁\n    - 戊', wrong = [];
  for (const [keys, want] of [[['字'], md.replace('丙', '字丙')], [['Delete'], md.replace('丙', '')], [['ArrowRight', '字'], md.replace('丙', '丙字')], [['ArrowRight', 'Enter', '字'], md.replace('        - 丙', '        - 丙\n        - 字')], [['ArrowRight', 'Shift+Tab', '字'], null]]) {
    await show(page, '首\n\n' + md + '\n\n尾');
    const [x, y] = await page.evaluate(() => { const w = document.createTreeWalker(editor, 4); let n; while ((n = w.nextNode()) && !(n.data.includes('丙') && !n.parentElement.closest('.cp162-source-shadow'))); const r = document.createRange(); r.setStart(n, n.data.indexOf('丙')); r.setEnd(n, n.data.indexOf('丙') + 1); const b = r.getBoundingClientRect(); return [b.left + 1, b.top + b.height / 2]; });
    await page.mouse.click(x, y); await rest(80); for (const k of keys) { if (k === '字') await page.keyboard.type(k); else await page.keyboard.press(k); await rest(60); }
    const { raw, same } = await page.evaluate(() => { commitMathEdit(); deactivate(true); const raw = serialize(), kept = blocks.join('\u0001'); return { raw: raw.slice(3, -3), same: kept === splitToBlocks(raw).join('\u0001') }; });
    if (want !== null && raw !== want) wrong.push([keys.join('+'), raw]); if (want === null && !/丙/.test(raw)) wrong.push([keys.join('+'), raw]); if (!same) wrong.push([keys.join('+'), '段落和重新切出來的不同', raw]);
    await page.evaluate(() => { while (undoStack.length) cmdUndo(); }); if (await page.evaluate(() => serialize()) !== '首\n\n' + md + '\n\n尾') wrong.push([keys.join('+'), '復原不了']);
  }
  /* 貼進清單裡的深層項目，馬上就是清單 */
  await show(page, '- 甲\n\n尾'); await page.evaluate(() => { activate(0, 3); const t = new DataTransfer(); t.setData('text/plain', '\n    - 乙\n    - 丙'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); deactivate(true); }); await rest(200);
  const pasted = await page.evaluate((f) => eval(f)(editor), tree); if (pasted !== '甲(乙,丙)') wrong.push(['貼上', pasted, await page.evaluate(() => serialize())]);
  assert.deepEqual(wrong, []); assert.deepEqual(page.errors, []);
}));
