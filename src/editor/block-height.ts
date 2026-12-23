/* 還沒排版過的段落大約多高。只用來讓捲軸長度在開檔當下就接近正確；
   真正的高度由 offscreen.ts 在空檔量出來換掉，捲到附近時則直接正常排版。 */
import { editor } from '../core/state.ts';
import { renderBlockHTML } from '../markdown/render.ts';

/** 各種段落的樣本。實際排一次版，字級、行距、間距就都是目前主題真正的值。 */
const SAMPLES = {
  text: '字', h1: '# 字', h2: '## 字', h3: '### 字', h4: '#### 字', h5: '##### 字', h6: '###### 字',
  item: '- 字', quote: '> 字', code: '```\n字\n```', code2: '```\n字\n字\n```',
  table: '| 字 | 字 |\n| --- | --- |\n| 字 | 字 |', table2: '| 字 | 字 |\n| --- | --- |\n| 字 | 字 |\n| 字 | 字 |', math: '$$\nx\n$$',
};
type Heights = Record<keyof typeof SAMPLES | 'blank', number>;
export type HeightGuess = (raw: string) => number;

let known = '';
let guess: HeightGuess | null = null;

/** 編輯區必須是空的，而且看得到。key 是版面條件（寬度、主題、字級…），沒變就沿用上次的樣本。 */
export function heightGuess(key: string): HeightGuess | null {
  if (!editor.clientWidth) return null;
  if (key === known) return guess;
  const block = (raw: string) => { const el = document.createElement('div'); el.className = 'block'; el.innerHTML = renderBlockHTML(raw); return el; };
  /* 空行、空行、樣本、空行、樣本、空行…：間距會和鄰居合併，前後都夾空行，量到的就是多出這一段會長高多少 */
  const names = Object.keys(SAMPLES) as (keyof typeof SAMPLES)[], blanks = [block(''), block('')], samples = names.map((name) => { const el = block(SAMPLES[name]); blanks.push(block('')); return el; });
  editor.append(blanks[0], blanks[1], ...samples.flatMap((el, i) => [el, blanks[i + 2]]));
  const ends = blanks.map((el) => el.offsetTop + el.offsetHeight), heights = { blank: ends[1] - ends[0] } as Heights;
  names.forEach((name, i) => { heights[name] = ends[i + 2] - ends[i + 1] - heights.blank; });
  const paragraph = samples[0].firstElementChild ?? samples[0], css = getComputedStyle(paragraph);
  const size = parseFloat(css.fontSize) || 16, line = parseFloat(css.lineHeight) || heights.text, width = paragraph.clientWidth || editor.clientWidth;
  editor.replaceChildren();
  known = key;
  return guess = (raw) => estimate(raw, heights, size, line, width);
}

const FIRST = { '#': 'heading', '>': 'quote', '|': 'table', '`': 'code', '~': 'code', '$': 'math', '-': 'item', '*': 'item', '+': 'item' } as const;

function estimate(raw: string, h: Heights, size: number, line: number, width: number): number {
  if (raw === '') return h.blank;
  const kind = FIRST[raw[0] as keyof typeof FIRST];
  if (raw.includes('\n')) {
    const lines = raw.split('\n').length;
    if (kind === 'code') return h.code + (h.code2 - h.code) * (lines - 3);
    if (kind === 'table') return h.table + (h.table2 - h.table) * (lines - 3);
    if (kind === 'math') return h.math * Math.max(1, (lines - 2) / 1.5);
    return h.text + line * (lines - 1);
  }
  const extra = line * (Math.ceil(widthOf(raw, size) / width) - 1);
  if (kind === 'heading') return h[`h${Math.min(6, /^#+/.exec(raw)![0].length)}` as keyof Heights] + extra;
  return (kind === 'quote' ? h.quote : kind === 'item' && raw[1] === ' ' ? h.item : h.text) + extra;
}

/** 不會顯示的語法符號：強調、程式碼、公式的記號，以及連結的網址。 */
const HIDDEN = /[*_`~=$\\{}^]|\]\([^)\n]*\)|\[|^ *(?:#+|>|[-+]|\d+\.) /g;
/** 漢字與全形算一個字寬，其他算半個。 */
function widthOf(raw: string, size: number): number {
  const text = raw.replace(HIDDEN, '');
  let wide = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 0x2e7f) wide++;
  return Math.max(1, (wide + (text.length - wide) * 0.5) * size);
}
