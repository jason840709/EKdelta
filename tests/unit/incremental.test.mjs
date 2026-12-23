/* 為了速度而「沿用上一次結果」的地方：和從頭算的結果必須完全相同。 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

globalThis.document ??= { querySelector: () => null, body: { classList: { contains: () => false } } };
const src = (path) => import(`../../src/${path}`);
let state, definitions, parse, scanner, options, split, typography;
before(async () => {
  state = await src('core/state.ts'); state.init();
  let provideMarkdown, containers;
  [{ provideMarkdown }, containers, typography] = await Promise.all(['markdown/engine.ts', 'markdown/composite-containers.ts', 'markdown/smart-typography.ts'].map(src));
  definitions = await src('markdown/definitions.ts');
  provideMarkdown({ ...containers, cp162IsAtomic: definitions.cp162IsAtomic, blockType: typography.blockType, cp162Doc: () => null });
  parse = await src('markdown/containers/parse.ts');
  scanner = await src('markdown/inline/scanner.ts');
  options = await src('markdown/profile-options.ts');
  split = (await src('markdown/block-split.ts')).splitToBlocks;
});
/* 固定的亂數，失敗時可以重現 */
let seed = 1; const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const pick = (list) => list[random(list.length)];
const rows = ['', '', '', '文字', '文字 [甲][r]', '[r]: https://one', '[r]: https://two', '- 項目', '- [x]: a.png', '  續行', '> 引言', '> [y]: b.png', '1. 一', '   - 子項', '## 標題', '```\ncode\n```', '| a | b |\n| - | - |'];
const edit = (list) => {
  const at = random(list.length + 1), remove = random(3), add = Array.from({ length: random(4) }, () => pick(rows));
  if (random(2) && list.length) list[random(list.length)] = pick(rows); else list.splice(at, remove, ...add);
};

describe('沿用上一次的結果', () => {
  test('參照定義：原地改、增刪、整份換掉之後，都和重新搜尋全文相同', () => {
    const scan = (list) => { const map = new Map(); for (const raw of list) { const p = raw.includes(']:') && definitions.cp162DLinkDefParts(raw); if (!p) continue; const key = definitions.cp162DNormRef(p.name); if (key && !map.has(key)) map.set(key, p); } return [...map]; };
    let list = Array.from({ length: 30 }, () => pick(rows)); state.setBlocks(list);
    for (let n = 0; n < 2000; n++) {
      if (n % 97 === 0) { list = Array.from({ length: 1 + random(40) }, () => pick(rows)); state.setBlocks(list); } else edit(list);
      assert.deepEqual([...definitions.cp162DReferenceDefs()], scan(list), `第 ${n} 次編輯`);
    }
  });
  test('語法樹：局部更新後，每個節點的位置和重新整理的紀錄相符', () => {
    const list = split(Array.from({ length: 40 }, () => pick(rows)).join('\n'));
    let ast = parse.cp162Parse(list, {}), last = list.slice();
    for (let n = 0; n < 1500; n++) {
      edit(list); if (!list.length) list.push('');
      const update = parse.cp162UpdateAst(ast, last, list, parse.cp162DirtyWindow(last, list), {}); ast = update.ast; last = list.slice();
      assert.equal(update.fallback, null);
      const text = list.join('\n'), covered = [];
      const walk = (node) => { for (const g of node.source.segments) assert.equal(text.slice(g.normalizedStart, g.normalizedEnd), list[g.blockIndex].slice(g.localStart, g.localEnd)); node.children.forEach(walk); };
      walk(ast);
      for (const node of ast.children) for (let i = node.blockRange.start; i <= node.blockRange.end; i++) covered.push(i);
      assert.deepEqual(covered, list.map((_, i) => i), `第 ${n} 次編輯`);
    }
  });
  test('節點配對：略過相同的頭尾，和完整的最長共同順序表逐步相同', () => {
    const whole = (a, b) => {
      const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0)), out = [];
      for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      for (let i = 0, j = 0; i < a.length && j < b.length; ) if (a[i] === b[j]) out.push([i++, j++]); else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
      return out;
    };
    for (let n = 0; n < 20000; n++) { const a = Array.from({ length: random(9) }, () => pick(['x', 'y', 'z'])), b = Array.from({ length: random(9) }, () => pick(['x', 'y', 'z'])); assert.deepEqual(parse.cp162MatchFingerprints(a, b), whole(a, b), a + ' / ' + b); }
  });
  test('大範圍比對：先把每一行編號再找對應點，和直接比文字相同', async () => {
    const { llDiffHunks, llFindDiffAnchor, llNumberLines } = await src('document/lossless-core.ts');
    const lines = ['重複出現的一行文字', '另一行重複的文字', '短', '', '        ', '| 甲 | 乙 | 丙 |'];
    for (let n = 0; n < 60; n++) {
      const list = Array.from({ length: 1500 }, (_, i) => (random(3) ? `第 ${random(3) ? i : random(80)} 行的內容，甲乙丙丁戊己庚` : pick(lines)));
      const next = list.map((line) => line.replace('內容', '文字')); next.splice(random(next.length), random(200)); next.splice(random(next.length), 0, ...next.splice(random(next.length), 40));
      const a = list.join('\n'), b = next.join('\n'), numbered = llNumberLines(a, b);
      for (let k = 0; k < 20; k++) {
        const [a0, a1] = [random(a.length), random(a.length)].sort((x, y) => x - y), [b0, b1] = [random(b.length), random(b.length)].sort((x, y) => x - y);
        assert.deepEqual(numbered(a0, a1, b0, b1), llFindDiffAnchor(a, a0, a1, b, b0, b1), `第 ${n} 份 ${[a0, a1, b0, b1]}`);
      }
      let made = a; for (const h of llDiffHunks(a, b).reverse()) made = made.slice(0, h.start) + h.insert + made.slice(h.end);
      assert.equal(made, b);
    }
  });
  test('清單續行：只看清單附近，和分析全文相同', async () => {
    const { listCompatAnalyze } = await src('markdown/list-structure.ts'), { listCompatAnalyzeNear } = await src('editor/list-compat.ts');
    const rows = ['- 甲', '  - 乙', '10. 丙', '- [ ] 丁', '-', '1)', '   續行', '     續行', '\t續行', '文字', '', '', ' ', '\u3000', '一\n二', '> - 引', '* * *', '2026 年', '# 標題'];
    for (let n = 0; n < 5000; n++) { const list = Array.from({ length: random(25) }, () => pick(rows)); assert.deepEqual(listCompatAnalyzeNear(list), listCompatAnalyze(list), JSON.stringify(list)); }
  });
  test('行內掃描：跳過普通文字後，結果與計算的工作量都沒變', () => {
    const { inlineSyntax } = scanner, policy = { spaceDestination: true, math: { dollar: true, display: true, legacy: true } };
    const plain = (x) => JSON.parse(JSON.stringify(x));
    for (const raw of ['一般文字，沒有符號。', 'a `b` [c](d "e") $x$ &amp; <b>', '[一\n二](u)', '\\[x\\] ]] ![a](b)', '`'.repeat(5) + 'x']) assert.deepEqual(plain(inlineSyntax.scanMarkdown(raw)), plain(inlineSyntax.create().scan(raw, policy)));
    const small = inlineSyntax.create({ limits: { maxWork: 10 } }).scan('字'.repeat(20));
    assert.deepEqual([small.status, small.stats.work, small.diagnostics], ['fallback', 10, [{ code: 'work-limit', at: 10, limit: 10 }]]);
  });
  test('語法選項：原地修改也看得到，沒改就是同一份', () => {
    const first = options.markdownOptions(); assert.equal(options.markdownOptions(), first);
    state.settings.markdownOptions.noAutoLink = true; assert.equal(options.markdownOptions().noAutoLink, true); assert.notEqual(options.markdownOptions(), first);
    state.settings.markdownOptions.noAutoLink = false; assert.equal(options.markdownOptions().noAutoLink, false);
    globalThis.window ??= {}; typography.init(); window.__CP164_UNICODE_MATH_SMART__.options().noAutoLink = true; assert.equal(options.markdownOptions().noAutoLink, false); // 給外面的是複本
    state.settings.markdownProfile = 'strict'; assert.equal(options.markdownOptions().strictMarkdown, true);
    state.settings.markdownProfile = 'legacy-current'; state.settings.markdownOptions = {}; assert.deepEqual(options.markdownOptions(), options.options());
  });
});
