/* 無損核心：改一段只重新解析碰到的節點，結果必須和整份重新解析相同。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LosslessMarkdownDocument, llParseBlockNodes, llTextHash, llTextSum, llToLf } from '../../src/document/lossless-core.ts';
import { txnFromRawDiff, txnInvert } from '../../src/document/transactions.ts';
import { txnReplayUnit } from '../../src/document/undo-transactions.ts';

let state = 20261223;
const random = (n) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 0x80000000) * n); };
const pick = (list) => list[random(list.length)];
const LINES = ['', '', ' ', '文字 **粗**', '# 標題', '---', '...', '===', '- 項目', '> 引言', '```js', '~~~', '$$', 'x=1$$', '\\[', '\\]', '<!--', '-->', '<!-- ekdeta-html-table: {"a":1} -->', 'a|b', '---|---', '[r]: http://x', '\ufeff', '𠮷'];
const EOLS = [['\n'], ['\r\n'], ['\r'], ['\n', '\r\n', '\r']];
const plain = (nodes) => nodes.map(({ id, open, _hash, _sum, ...rest }) => ({ ...rest, open }));

test('隨機編輯：節點、換行統計、座標、指紋都和重新解析相同，交易可以逐字還原', () => {
  for (let round = 0; round < 400; round++) {
    const eol = pick(EOLS), text = (n) => Array.from({ length: n }, () => pick(LINES) + pick(eol)).join('');
    const doc = new LosslessMarkdownDocument((random(3) ? '' : '\ufeff') + text(random(12)));
    for (let step = 0; step < 8; step++) {
      const before = doc.serialize(), at = random(before.length + 1), end = Math.min(before.length, at + pick([0, 0, 1, 3, 20]));
      doc.replaceRawRange(at, end, pick([() => text(1), () => text(3), () => pick(LINES), () => pick(['$', '|', '\r', '\n', 'a']), () => ''])());
      const raw = doc.serialize(), full = llParseBlockNodes(raw, doc.bomLength, true).nodes;
      assert.deepEqual(plain(doc._nodes), plain(full), JSON.stringify([before, raw]));
      assert.equal(doc.getNormalizedText(), llToLf(raw.slice(doc.bomLength)));
      assert.deepEqual({ ...doc.eol }, { ...new LosslessMarkdownDocument(raw.slice(doc.bomLength)).eol });
      assert.equal(doc.textHash(), llTextHash(llTextSum(raw).sum, raw.length));
      const middle = random(raw.length + 1);
      assert.equal(doc.normalizedOffsetFromRaw(doc.rawOffsetFromNormalized(doc.normalizedOffsetFromRaw(middle))), doc.normalizedOffsetFromRaw(middle));
      const change = txnFromRawDiff('x', before, raw, 'test');
      if (change) {
        assert.equal(txnReplayUnit(doc, [change], true).serialize(), before);
        assert.equal(txnReplayUnit(txnReplayUnit(doc, [change], true), [change], false).serialize(), raw);
        assert.throws(() => txnReplayUnit(new LosslessMarkdownDocument(before + 'zz' + before), [{ ...change, steps: [{ rawStart: 0, rawEnd: 1, removed: '\u0001', insert: '' }] }], false));
        assert.equal(txnInvert(txnInvert(change)).steps.length, change.steps.length);
      }
      assert.equal(doc.serialize(), raw, '重播歷史不能動到原本那一份');
    }
  }
});

test('只有碰到的節點會重新解析', () => {
  const doc = new LosslessMarkdownDocument(Array.from({ length: 5000 }, (_, i) => `第 ${i} 段\n\n`).join(''));
  const far = doc._nodes[9000];
  doc.replaceNormalizedRange(20, 20, '字');
  assert.ok(doc.stats.reparsedNodes < 12);
  assert.equal(doc._nodes[9000], far);
});
