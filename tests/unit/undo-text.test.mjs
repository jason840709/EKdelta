/* 復原紀錄共用沒改過的部分：內容必須和整份存起來完全相同，而且真的有共用。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detached } from '../../src/document/block-list.ts';
import { UndoText } from '../../src/editor/undo-text.ts';

let state = 7; const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };

test('隨機增、刪、改 400 步，每一步都和整份相同', () => {
  let list = Array.from({ length: 3000 }, (_, i) => (i % 5 ? '第 ' + i + ' 段' : '')), before; const steps = [];
  for (let n = 0; n < 400; n++) {
    before = new UndoText(list.slice(), before); steps.push([before, list.join('\n')]);
    const at = random(list.length + 1), kind = random(6);
    if (kind < 3) { if (at < list.length) list[at] += '字' + n; } else if (kind === 3) list.splice(at, 0, '新' + n, ''); else if (kind === 4) list.splice(at, random(700)); else list = list.concat(Array(random(300)).fill('補' + n));
  }
  for (const [text, whole] of steps) assert.equal(text.toString(), whole);
});

test('改一段只多一塊，前後都共用', () => {
  const list = Array.from({ length: 20_000 }, (_, i) => '段' + i), a = new UndoText(list), next = list.slice(); next[9000] = '改過'; next.splice(4000, 0, '插入');
  const b = new UndoText(next, a), shared = b.chunks.filter((c) => a.chunks.includes(c)).length;
  assert.equal(b.toString(), next.join('\n')); assert.ok(b.chunks.length - shared <= 22, `重做了 ${b.chunks.length - shared} 塊，共 ${b.chunks.length} 塊`);
  const c = new UndoText(next.with(100, '再改'), b); assert.equal(c.chunks.filter((x) => !b.chunks.includes(x)).length, 1);
  assert.equal(new UndoText([]).toString(), ''); assert.equal(new UndoText([''], a).toString(), '');
  assert.equal(detached('一二三四五六七八九十一二三'), '一二三四五六七八九十一二三');
});
