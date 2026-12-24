/* 原稿改過之後，位置要跟著原本的字走。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followPoint, textBetween } from '../../src/editor/follow-point.ts';

const at = (list, i, off) => list[i].slice(0, off) + '｜' + list[i].slice(off);
test('在前、在後、在同一段的別處改，都跟著原本的字', () => {
  const before = ['甲乙', '', '丙丁戊', '', '己'];
  for (const [after, want] of [
    [before, '丙｜丁戊'], [['甲乙多'].concat(before.slice(1)), '丙｜丁戊'], [['新', '', ...before], '丙｜丁戊'], [[...before, '', '尾'], '丙｜丁戊'], [before.slice(2), '丙｜丁戊'],
    [['甲乙', '', '丙字丁戊', '', '己'], '丙｜字丁戊'], [['甲乙', '', '丙丁戊字', '', '己'], '丙｜丁戊字'], [['甲乙', '', '字丙丁戊', '', '己'], '字丙｜丁戊'], [['甲乙', '', '丙', '', '丁戊', '', '己'], '丙｜'],
  ]) { const p = followPoint(before, after, 2, 1); assert.equal(at(after, p.i, p.off), want, JSON.stringify(after)); }
  assert.deepEqual(followPoint(before, [''], 2, 1), { i: 0, off: 0 });
  assert.deepEqual(followPoint(['a', 'b'], ['a'], 1, 1), { i: 0, off: 1 });
});
test('隨機插入一段字：位置前後的字都還在原位', () => {
  let state = 5; const random = (n) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
  for (let n = 0; n < 3000; n++) {
    const before = Array.from({ length: 1 + random(6) }, (_, k) => Array.from({ length: random(5) }, (_, m) => String.fromCharCode(97 + k * 5 + m)).join('')), i = random(before.length), off = random(before[i].length + 1);
    const text = before.join('\n'), at = before.slice(0, i).join('\n').length + (i ? 1 : 0) + off, put = random(text.length + 1), after = (text.slice(0, put) + '【新\n字】' + text.slice(put)).split('\n');
    const p = followPoint(before, after, i, off), now = after.slice(0, p.i).join('\n').length + (p.i ? 1 : 0) + p.off;
    if (put !== at) assert.equal(now, put < at ? at + 5 : at, JSON.stringify([before, after, i, off, p])); else assert.ok(now === at || now === at + 5);
  }
});
test('取出兩個位置之間的字', () => { assert.equal(textBetween(['甲乙', '', '丙丁'], { i: 0, off: 1 }, { i: 2, off: 1 }), '乙\n\n丙'); assert.equal(textBetween(['甲乙'], { i: 0, off: 0 }, { i: 0, off: 1 }), '甲'); });
