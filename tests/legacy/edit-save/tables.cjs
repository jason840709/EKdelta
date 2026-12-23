'use strict';
// Run the same source ranges as the ordinary editor, including both table readers.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {loadSharedInline} = require('../shared_inline_loader.cjs');
const scripts = path.resolve(__dirname, '../../src/scripts');
const ctx = vm.createContext({});
loadSharedInline(scripts, ctx);
function load(file, from, to) {
  const text = fs.readFileSync(path.join(scripts, file), 'utf8');
  const start = text.indexOf(from), end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw Error('Missing source: ' + from);
  vm.runInContext(text.slice(start, end), ctx, {filename:file});
}
load('01.js', 'function markdownCodeSpanInfo(', 'const EMPH_RE_TRIPLE');
load('02.js', 'function tableMathSpanEnd(', 'const TABLE_LAYOUT_MARK');
load('02.js', 'function escTableCell(', 'function buildTableRaw(');
load('06.js', 'function cp162DScanTableLine(', 'function cp162DCommitExact(');

const head = '| A | B |\n| :--- | ---: |\n';
const samples = [
  // value in the editor, source expected inside this cell
  ['C`'], ['C``'], ['`a|b`'], ['``a`b|c``'], ['` a | b `'], ['C`|', 'C`\\|'],
  ['a\\'], ['a\\|b', 'a\\\\\\|b'], ['a|b', 'a\\|b'], ['a  b'], [''],
  ['$a|b$'], ['$$a|b$$'], ['$5|6', '$5\\|6'], ['\\alpha'], ['中文`'],
];
const frames = [
  ['| ', ' | D |'], ['|', '|D|'], ['  ', '  |  D ']
];
let count = 0, errors = 0;
function verify(start, rest, value, encoded) {
  count++;
  const raw = head + start + 'C' + rest;
  const model = {rows:[['A','B'],[value,'D']], align:['left','right']};
  const actual = ctx.cp162DExactTableRaw(raw, model);
  const again = ctx.cp162DExactTableRaw(actual, model);
  const row = actual.split('\n')[2];
  const scan = ctx.cp162DScanTableLine(row);
  const cells = ctx.splitTableRow(row);
  if (actual !== head + start + encoded + rest || actual !== again ||
      scan.cells.length !== 2 || scan.cells[0].raw !== encoded ||
      cells.length !== 2 || cells[0] !== value || cells[1] !== 'D') {
    errors++;
    if (errors <= 6) console.error({value, expected:start+encoded+rest, row, cells,
                                   spans:scan.cells.length, second:again.split('\n')[2]});
  }
}
for (const [start, rest] of frames) {
  for (const [value, literal=value] of samples) {
    const escaped = literal.endsWith('\\') && rest.startsWith('|') ? literal+'\\' : literal;
    verify(start, rest, value, escaped);
  }
  for (let n = 1; n <= 6; n++) {
    const slashes = '\\'.repeat(n);
    verify(start, rest, slashes+'|', slashes.repeat(2)+'\\|');
  }
}
console.log(count-errors, '/', count);
if (errors) process.exitCode = 1;

// Exhaustively exercise every 1–5 key suffix over four collision-prone
// characters, in either column. Do not normalize a neighbouring literal
// or code cell to make the new edit fit.
let walks = 0, failures = 0;
function pair(value, neighbor, left, compact) {
  const line = (a, b) => compact ? '|'+a+'|'+b+'|' : '| '+a+' | '+b+' |';
  const cells = v => left ? [neighbor, v] : [v, neighbor];
  const model = {rows:[['A','B'], cells(value)], align:['left','right']};
  const actual = ctx.cp162DExactTableRaw(head + line(...cells('C')), model);
  const row = actual.split('\n')[2];
  const scan = ctx.cp162DScanTableLine(row);
  const match = scan.cells.length === 2 && scan.cells[left ? 0 : 1].raw === neighbor &&
    scan.values[0] === model.rows[1][0] && scan.values[1] === model.rows[1][1] &&
    actual === ctx.cp162DExactTableRaw(actual, model);
  walks++;
  if (!match && ++failures <= 3) console.error({value, neighbor, row, read:scan.values});
}
function walk(prefix, depth) {
  if (!depth) return;
  for (const key of 'a|\\`') {
    const value = prefix + key;
    for (const n of ['D', 'D`x|y`', 'D`'])
      for (const left of [false,true])
        for (const compact of [false,true]) pair(value, n, left, compact);
    walk(value, depth - 1);
  }
}
walk('C', 5);
console.log(walks-failures, '/', walks, 'neighbour round trips');
if (failures || walks !== 16368) process.exitCode = 1;
