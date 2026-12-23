/* 備份檔分段組出來，內容必須和一次轉成 JSON 逐字相同。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// 備份模組會牽到整個編輯器，這裡只取要驗證的那一個函式
const source = readFileSync(new URL('../../src/documents/backup.ts', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('export function workspaceJson'), source.indexOf('export function exportBackup')).replace('export function workspaceJson(workspace): string[]', 'return function (workspace)');
const workspaceJson = new Function(body)();

test('分段的備份和 JSON.stringify 完全相同', () => {
  const settings = { lang: 'zh', nested: { list: [], empty: {}, '"files": []': '"files": []' }, text: '換行\n引號"反斜線\\' };
  const files = [{ id: 'a', name: '稿 "一".md', content: '\ufeff第一行\r\n\t\u0000\ud800 尾\u2028' }, { id: 'b', name: '', content: '' }, { id: 'c', name: '"files": []', content: '"files": []' }];
  for (const list of [[], files.slice(0, 1), files]) for (const savedAt of [undefined, 1766000000000]) {
    const workspace = { v: 2, savedAt, files: list, activeId: null, settings };
    assert.equal(workspaceJson(workspace).join(''), JSON.stringify(JSON.parse(JSON.stringify(workspace)), null, 2));
  }
  const odd = { v: 2, files: [{ id: 'a', name: undefined, content: 'x' }], activeId: 'a', settings: {} };
  assert.equal(workspaceJson(odd).join(''), JSON.stringify(odd, null, 2));
});
