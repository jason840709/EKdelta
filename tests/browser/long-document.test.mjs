/* 長文件加速（src/editor/offscreen.ts）不能改變看到的東西。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';

const open = (page) => page.evaluate(async () => {
  let md = '';
  for (let i = 0; i < 1200; i++) md += (i % 30 === 0 ? `## 小節 ${i / 30}\n\n` : '') + `第 ${i} 段。` + '量測**局部電子態密度**與 $dI/dV$ 的關係。'.repeat(1 + (i % 5)) + '\n\n' + (i % 100 === 50 ? '- 甲\n- 乙\n\n' : '');
  files.push({ id: 'long', name: 'long.md', content: md }); switchFile('long');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.fullHeight = scroller.scrollHeight;
  window.source = serialize();
});
const settled = (page) => page.waitForFunction(() => {
  const n = editor.querySelectorAll('.offscreen').length, same = n > 500 && n === window.lastCount;
  window.lastCount = n; return same;
}, null, { polling: 300 });
const visible = () => {
  const view = scroller.getBoundingClientRect();
  return [...editor.children].filter((el) => { const r = el.getBoundingClientRect(); return r.height && r.bottom > view.top && r.top < view.bottom; });
};

describe('長文件加速', { concurrency: 3 }, () => {
  test('暫停排版後，捲軸長度與原文不變', () => withApp(async ({ page }) => {
    await open(page); await settled(page);
    const [before, after, same] = await page.evaluate(() => [fullHeight, scroller.scrollHeight, serialize() === source]);
    assert.ok(Math.abs(after - before) / before < 0.005, `${before} → ${after}`);
    assert.equal(same, true);
  }));

  test('一路捲到底，看得到的段落都是正常排版，位置和沒加速時一致', () => withApp(async ({ page }) => {
    await open(page); await settled(page);
    for (const part of [0.2, 0.55, 0.9, 1, 0.4]) {
      await page.evaluate((p) => { scroller.scrollTop = p * scroller.scrollHeight; }, part);
      await page.waitForTimeout(250);
      const bad = await page.evaluate(`(${visible})().filter((el) => el.classList.contains('offscreen')).length`);
      assert.equal(bad, 0, `捲到 ${part}`);
    }
    const drift = await page.evaluate(async () => { // 同一段在加速前後，與前一段的距離要相同
      const gaps = (list) => list.map((el) => Math.round((el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().top) * 10) / 10);
      const view = scroller.getBoundingClientRect(), near = [...editor.children].filter((el) => { const r = el.getBoundingClientRect(); return r.height && r.top > view.top && r.bottom < view.bottom; }).slice(1);
      const now = gaps(near); editor.querySelectorAll('.offscreen').forEach((el) => el.classList.remove('offscreen')); const plain = gaps(near);
      return now.filter((g, i) => g !== plain[i]).length;
    });
    assert.equal(drift, 0);
  }));

  test('大綱跳到遠處的標題，再在那裡打字', () => withApp(async ({ page }) => {
    await open(page); await settled(page);
    await page.evaluate(() => { [...editor.querySelectorAll('h2')].find((h) => h.textContent.includes('小節 35')).scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(400);
    const box = await page.evaluate(() => { const r = [...editor.querySelectorAll('h2')].find((h) => h.textContent.includes('小節 35')).getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2, height: innerHeight }; });
    assert.ok(box.y > 0 && box.y < box.height, `標題在 y=${box.y}`);
    await page.mouse.click(box.x, box.y); await page.keyboard.press('End'); await page.keyboard.type('XYZ');
    await page.waitForTimeout(200);
    assert.match(await page.evaluate(() => serialize()), /^## .*XYZ/m);
  }));

  test('自動編號的公式：一開始就有的、隔離之後才插入的，都要接著編下去', () => withApp(async ({ page }) => {
    await open(page); await settled(page);
    assert.equal(await page.evaluate(() => editor.hasAttribute('data-isolated')), true); // 沒有編號時才隔離
    const numbers = () => page.evaluate(async () => { // 計數器的值讀不到；改成「第 n 號畫 n 個 M」，由寬度得知
      const style = document.createElement('style'); document.head.append(style);
      style.textContent = '@counter-style tally{system:additive;additive-symbols:1 "M"}.katex .eqn-num::before{content:counter(katexEqnNo,tally)!important}.katex .eqn-num{display:inline-block!important;width:auto!important}#tally{font:inherit;position:absolute}';
      const out = [];
      for (const el of [...editor.querySelectorAll('.eqn-num')]) {
        el.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 300));
        const one = document.createElement('span'); one.id = 'tally'; one.textContent = 'M'; el.append(one); const unit = one.getBoundingClientRect().width; one.remove();
        out.push(Math.round(el.getBoundingClientRect().width / unit));
      }
      style.remove(); return out;
    });
    await page.evaluate(async () => {
      for (const at of [1500, 700, 20]) { insertBlockAfter(at, '$$\n\\begin{equation}\nx\n\\end{equation}\n$$'); onEdited(); await new Promise((r) => setTimeout(r, 500)); }
    });
    assert.deepEqual(await numbers(), [1, 2, 3]);
    await page.evaluate(async () => { files.push({ id: 'again', name: 'again.md', content: serialize() }); switchFile('again'); await new Promise((r) => setTimeout(r, 2000)); });
    assert.ok(await page.evaluate(() => editor.querySelectorAll('.offscreen').length > 500));
    assert.deepEqual(await numbers(), [1, 2, 3]);
  }));

  test('點完馬上打字：電腦正忙、通知還沒到，字也不會不見', () => withApp(async ({ page }) => {
    await page.evaluate(() => { files.push({ id: 'k', name: 'k.md', content: '# 標題\n\n一般段落\n\n- 清單甲\n- 清單乙\n\n> 引言\n\n結尾' }); switchFile('k'); }); await page.waitForTimeout(200);
    for (const [word, i] of [['標題', 0], ['一般段落', 2], ['清單乙', 5], ['引言', 7], ['', 6]]) {
      await page.evaluate(async () => { deactivate(true); getSelection().removeAllRanges(); await new Promise((r) => setTimeout(r, 120)); });
      const busy = page.evaluate(([word, i]) => new Promise((done) => setTimeout(() => { // 放好游標，然後讓頁面忙一陣子；按鍵在這段時間到達
        editor.focus(); const walk = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT); let node = null; while (word && walk.nextNode()) if (walk.currentNode.data.includes(word)) { node = walk.currentNode; break; }
        if (node) getSelection().collapse(node, node.data.indexOf(word) + word.length); else getSelection().collapse(editor.children[i].firstElementChild, 0);
        for (const t = performance.now(); performance.now() - t < 300; ); done();
      }, 60)), [word, i]);
      await new Promise((r) => setTimeout(r, 150)); await Promise.all([busy, page.keyboard.type('xy')]); await page.waitForTimeout(250);
      const text = await page.evaluate(() => serialize()); assert.ok(text.split('\n')[i].endsWith(word + 'xy'), `${word || '空白段落'}：${JSON.stringify(text)}`);
      await page.evaluate(() => { const id = activeId; files.find((f) => f.id === id).content = '# 標題\n\n一般段落\n\n- 清單甲\n- 清單乙\n\n> 引言\n\n結尾'; losslessResetAll(); deactivate(true); mountDoc(files.find((f) => f.id === id).content); }); await page.waitForTimeout(150);
    }
  }));

  test('切到論文模式，分頁和沒加速時相同', () => withApp(async ({ page }) => {
    const pages = () => page.evaluate(async () => {
      __CP170B_THEME_MODE__.setMode('twthesis'); await document.fonts.ready; await new Promise((r) => setTimeout(r, 700)); clearTimeout(paperTimer); paginatePaper();
      const top = editor.getBoundingClientRect().top;
      return document.querySelectorAll('#paper-bg .sheet').length + '|' + [...editor.children].map((el) => Math.round(el.getBoundingClientRect().top - top)).join();
    });
    await open(page); await settled(page);
    const fast = await pages();
    await page.evaluate(() => { editor.querySelectorAll('.offscreen').forEach((el) => el.classList.remove('offscreen')); });
    assert.equal(await pages(), fast);
  }));
});
