/* 引擎層單獨執行：不開瀏覽器，直接匯入 markdown/ 與 document/。
   只要解析器偷用了編輯器或介面，這裡就跑不起來。
   畫成 HTML 的部分要用瀏覽器的 HTML 解析器，由 tests/parity 驗證。 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

// 「目前是不是論文模式」記在頁面的 class 上，這裡固定回答「不是」
globalThis.document ??= { querySelector: () => null, body: { classList: { contains: () => false } } };
const src = (path) => import(`../../src/${path}`);
let split, type, lossless, table;
before(async () => {
  (await src('core/state.ts')).init();
  const [{ provideMarkdown }, containers, definitions, typography, splitter] = await Promise.all(
    ['markdown/engine.ts', 'markdown/composite-containers.ts', 'markdown/definitions.ts', 'markdown/smart-typography.ts', 'markdown/block-split.ts'].map(src));
  provideMarkdown({ ...containers, cp162IsAtomic: definitions.cp162IsAtomic, blockType: typography.blockType, cp162Doc: () => null });
  split = splitter.splitToBlocks; type = typography.blockType;
  lossless = await src('document/lossless-core.ts');
  table = await src('markdown/table-syntax.ts');
});

describe('Markdown 引擎', () => {
  test('切成區塊，並認出每一塊是什麼', () => {
    const blocks = split('# 標題\n\n內文\n\n```js\nlet a;\n```\n\n$$\nx^2\n$$\n- 項目\n\n| a | b |\n| --- | --- |\n| 1 | 2 |').filter(Boolean);
    assert.deepEqual(blocks.map(type), ['h', 'p', 'code', 'math', 'ul', 'table']);
  });
  test('區塊接回去就是原文', () => {
    const raw = '第一段  \n第二行\n\n> 引言\n>\n> 續\n\n1. 一\n   - 二\n';
    assert.equal(split(raw).join('\n'), raw);
  });
  test('表格：拆格與寫回', () => {
    const raw = '| 甲 | 乙 |\n| --- | :-: |\n| 1 | a\\|b |';
    const model = table.parseTableModel(raw);
    assert.deepEqual(table.parseTableModel(table.buildTableRaw(model)), model);
  });
});

describe('無損文件', () => {
  test('混合換行與 BOM：只改一個字，其他位元組不動', () => {
    const raw = '\ufeff第一行\r\n第二行  \n第三行\r第四行';
    const doc = new lossless.LosslessMarkdownDocument(raw);
    assert.equal(doc.serialize(), raw);
    doc.syncNormalized(doc.getNormalizedText().replace('第三行', '第三列'));
    assert.equal(doc.serialize(), raw.replace('第三行', '第三列'));
  });
});
