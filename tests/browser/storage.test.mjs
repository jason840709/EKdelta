/* 儲存：任何情況都不能掉稿，也不能把失敗說成成功。 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withApp } from './harness.mjs';

const users = (page) => page.evaluate(() => files.filter((f) => !isBuiltinFile(f)).map((f) => ({ name: f.name, content: f.content })));
const status = (page) => page.evaluate(() => document.querySelector('#save-state').textContent);
const add = (page, count, chars) => page.evaluate(([count, chars]) => {
  for (let i = 0; i < count; i++) files.push({ id: `t${i}`, name: `t${i}.md`, content: `# 第 ${i} 份\n\n` + '測試內容'.repeat(chars / 4) });
}, [count, chars]);

describe('儲存', { concurrency: 4 }, () => {
  test('800 份、770 萬字：存檔後重開，一份都不少', () => withApp(async ({ page, reload }) => {
    await add(page, 800, 9600);
    assert.equal(await page.evaluate(async () => { switchFile('t799'); blocks[0] = '# 改過'; mountDoc(serialize()); onEdited(); return saveNow(true); }), true);
    assert.equal(await status(page), '已儲存');
    await reload();
    const all = await users(page);
    assert.equal(all.length, 800);
    assert.ok(all.find((f) => f.name === 't799.md').content.startsWith('# 改過'));
    assert.equal(all[400].content.length, '# 第 400 份\n\n'.length + 9600);
  }));

  test('只寫有改動的那一份', () => withApp(async ({ page }) => {
    await add(page, 200, 4000);
    await page.evaluate(() => { switchFile('t3'); return saveNow(); });
    const puts = await page.evaluate(async () => {
      let n = 0; const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...a) { if (this.name === 'documents') n++; return put.apply(this, a); };
      blocks[0] = '# 只改這份'; mountDoc(serialize()); onEdited(); await saveNow();
      IDBObjectStore.prototype.put = put; return n;
    });
    assert.equal(puts, 1);
  }));

  test('1.3.2 的資料自動搬過來，內容不變', () => withApp(async ({ page, reload }) => {
    const before = await users(page);
    assert.deepEqual(before, [{ name: '舊稿.md', content: '\ufeff第一行\r\n\r\n第二行  \r\n' }]);
    await page.waitForFunction(() => document.querySelector('#save-state').textContent === '已儲存');
    await page.waitForTimeout(400);
    await page.evaluate(() => localStorage.removeItem('ekdeta')); // 確定已經在新的儲存庫裡
    await reload();
    assert.deepEqual(await users(page), before);
  }, { before: { run: () => localStorage.setItem('ekdeta', JSON.stringify({ v: 2, files: [{ id: 'old', name: '舊稿.md', content: '\ufeff第一行\r\n\r\n第二行  \r\n' }], activeId: 'old', settings: {} })) } }));

  /* 模擬舊版：讀出舊格式那一份，改掉再存；舊版存檔沒有時間欄位 */
  const editWithOldVersion = (page, keep) => page.evaluate((keep) => {
    const data = JSON.parse(localStorage.getItem('ekdeta')); delete data.savedAt;
    data.files = data.files.filter((f) => keep.includes(f.id)); data.files[0].content = '用舊版改的'; data.activeId = data.files[0].id;
    localStorage.setItem('ekdeta', JSON.stringify(data));
  }, keep);

  test('回到 1.3.2 修改並關閉一份，再升級：兩件事都算數', () => withApp(async ({ page, reload }) => {
    await add(page, 3, 40);
    await page.evaluate(() => { switchFile('t0'); return saveNow(); });
    await editWithOldVersion(page, ['t0', 't2']);
    await reload();
    assert.deepEqual((await users(page)).map((f) => f.name), ['t0.md', 't2.md']);
    assert.equal((await users(page))[0].content, '用舊版改的');
  }));

  test('工作區大到舊格式裝不下時，舊版沒看到的文件不會消失', () => withApp(async ({ page, reload }) => {
    await add(page, 1, 40);
    await page.evaluate(() => { switchFile('t0'); return saveNow(); }); // 這時舊格式只有 t0
    await page.evaluate(() => { for (let i = 0; i < 4; i++) files.push({ id: `big${i}`, name: `big${i}.md`, content: '大'.repeat(500000) }); return saveNow(); });
    await editWithOldVersion(page, ['t0']);
    await reload();
    const all = await users(page);
    assert.equal(all.find((f) => f.name === 't0.md').content, '用舊版改的');
    assert.equal(all.filter((f) => f.name.startsWith('big') && f.content.length === 500000).length, 4);
  }));

  test('寫入失敗：不顯示已儲存，前一次的內容還在', () => withApp(async ({ page, reload }) => {
    await add(page, 1, 40);
    await page.evaluate(() => { switchFile('t0'); return saveNow(); });
    const result = await page.evaluate(async () => {
      const fail = () => { throw new DOMException('disk full', 'QuotaExceededError'); };
      IDBObjectStore.prototype.put = fail; Storage.prototype.setItem = fail;
      blocks[0] = '寫不進去的內容'; mountDoc(serialize()); onEdited(); return saveNow(true);
    });
    assert.equal(result, false);
    assert.match(await status(page), /失敗/);
    assert.equal(await page.evaluate(() => document.body.classList.contains('dirty')), true);
    await reload();
    assert.ok((await users(page))[0].content.startsWith('# 第 0 份'));
  }));

  test('兩個視窗：一邊存檔不會刪掉另一邊新建的文件', () => withApp(async ({ page, open, reload }) => {
    const other = await open();
    await other.evaluate(() => { files.push({ id: 'b', name: 'b.md', content: '另一個視窗' }); switchFile('b'); return saveNow(); });
    await page.evaluate(() => { files.push({ id: 'a', name: 'a.md', content: '這個視窗' }); switchFile('a'); return saveNow(); });
    await reload();
    assert.deepEqual((await users(page)).map((f) => f.name).sort(), ['a.md', 'b.md']);
  }));

  test('一次開 500 個檔案：全部開啟、存檔、重開都在', () => withApp(async ({ page, reload }) => {
    const buffer = (i) => Buffer.from(`# 檔案 ${i}\r\n\r\n` + '內容'.repeat(1500));
    const chooser = page.waitForEvent('filechooser');
    await page.evaluate(() => openFile());
    const picker = await chooser;
    assert.equal(picker.isMultiple(), true);
    const start = Date.now();
    await picker.setFiles(Array.from({ length: 500 }, (_, i) => ({ name: `f${i}.md`, mimeType: 'text/markdown', buffer: buffer(i) })));
    await page.waitForFunction(() => files.length === 506 && document.querySelector('#save-state').textContent === '已儲存', null, { timeout: 20000 });
    assert.ok(Date.now() - start < 10000, `花了 ${Date.now() - start} 毫秒`);
    await reload();
    const all = await users(page);
    assert.equal(all.length, 500);
    assert.ok(all[123].content.startsWith('# 檔案 123\r\n\r\n內容'));
  }));

  test('關閉的文件重開後不會復活', () => withApp(async ({ page, reload }) => {
    await add(page, 3, 40);
    await page.evaluate(() => { switchFile('t0'); return saveNow(); });
    await page.evaluate(() => { doCloseFile('t1'); return saveNow(); });
    await reload();
    assert.deepEqual((await users(page)).map((f) => f.name).sort(), ['t0.md', 't2.md']);
  }));

  test('打字後自動存檔，重開內容相同', () => withApp(async ({ page, reload }) => {
    await page.evaluate(() => newFile());
    await page.keyboard.type('hello typed text');
    await page.waitForTimeout(1800);
    assert.equal(await status(page), '已儲存');
    await reload();
    assert.equal((await users(page))[0].content, 'hello typed text');
    assert.deepEqual(page.errors, []);
  }));
});
