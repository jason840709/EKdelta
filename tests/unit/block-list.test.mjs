/* 切段：只重切有改到的附近，結果必須和整份重切完全相同。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksOf } from '../../src/document/block-list.ts';
import { splitToBlocks } from '../../src/markdown/block-split.ts';

let state = 11;
const random = (n) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 0x80000000) * n); };
const pick = (list) => list[random(list.length)];
const EVERY = ['', '', ' ', '文字', '# 標題', '---', '...', '===', '- 項目', '> 引言', '```', '~~~', '$$', '$$x$$', 'x$$', '\\[', '\\]', '| a | b |', 'a|b', '---|---', '<div>', '</div>', '    code', '     '];
const SETS = [['<!-- ekdeta-html-table: {"a":1} -->', 'a|b', '---|---', 'x', ''], ['$$', 'x', 'x$$', '', '$$x$$'], ['---', 'x', '...', ''], ['    a', '', '\tb', 'x', '  '], ['<div>', '</div>', '', 'x'], ['```', '~~~', 'x', ''], ['- a', '    - b', '        - c', '\t- d', '    x', '', 'e', '1. f', '   g', '    2. h', '# i', '  j'], ['- a', '    - b', '    - c', '', 'x'], EVERY, EVERY];

test('隨機編輯後切出的段落，和整份重切相同', () => {
  for (let round = 0; round < 1500; round++) {
    const lines = pick(SETS), some = (n) => Array.from({ length: n }, () => pick(lines)).join('\n');
    let text = some(1 + random(pick([6, 25, 60])));
    for (let step = 0; step < 8; step++) {
      const got = blocksOf(text);
      assert.deepEqual(got, splitToBlocks(text), JSON.stringify(text));
      got.length = 0; // 拿到的陣列可以隨意改，不影響下一次
      const at = random(text.length + 1), end = Math.min(text.length, at + pick([0, 0, 1, 2, 30]));
      text = text.slice(0, at) + pick([() => '', () => '\n', () => pick(lines), () => `\n${some(random(4))}\n`, () => pick(['$', '|', '-', ' '])])() + text.slice(end);
    }
  }
});
