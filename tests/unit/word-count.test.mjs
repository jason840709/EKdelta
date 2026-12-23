/* 字數：改一段只重算那一組，結果必須和整份一起算完全相同。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cntText, countBlocks, stripMD } from '../../src/ui/word-count.ts';

let state = 7;
const random = (n) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 0x80000000) * n); };
const pick = (list) => list[random(list.length)];
const PLAIN = ['內文', 'word ', '。', '\n- 項目', '**粗**', '$x$', '[字](u)'];
const MARKS = ['```', '`', '$$', '$', '<!--', '-->', '[', ']', '(', ')', '](', '![', '# ', '## ', '> ', '- ', '1. ', '[x] ', '\n', '\n\n', ' ', '<b>', '|', '*'];

test('隨機編輯後的字數，和整份重算相同', () => {
  for (let round = 0; round < 60; round++) {
    const rare = pick([3, 40, 400]);
    const block = () => Array.from({ length: random(20) }, () => pick(random(rare) ? PLAIN : MARKS)).join('').repeat(1 + random(8));
    const list = Array.from({ length: 1 + random(300) }, block);
    for (let step = 0; step < 12; step++) {
      assert.deepEqual(countBlocks(list.slice()), cntText(stripMD(list.join('\n'))));
      const at = random(list.length);
      pick([() => list.splice(at, 0, block()), () => list.length > 1 && list.splice(at, 1), () => { list[at] += pick(MARKS); }, () => { list[at] = block(); }, () => list.push(block())])();
    }
  }
});
