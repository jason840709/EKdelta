/* EKdelta neutral inline syntax utility. Independent code; no DOM, settings,
 * product parser or third-party editor implementation. Half-open UTF-16 ranges.
 * Named entity data: generated from Python stdlib html.entities.html5.
 * Only semicolon-terminated keys are included. See entityMetadata for provenance.
 */
import { ENTITY_DATA, ENTITY_META } from './entities.ts';
import type {
  CodePolicy,
  CodeSpan,
  Decoded,
  Destination,
  Encoded,
  Fields,
  Lexeme,
  Limits,
  Options,
  Policy,
  Result,
  Span,
  Tag,
  Title,
  Token,
} from './types.ts';

type Budget = ReturnType<typeof budget>;
type Entities = ReadonlyMap<string, string>;
type Run = Span & { length: number; escaped: boolean; next: Run | null };
type Entry = Lexeme | { kind: 'candidate'; start: number };
type Bracket = {
  start: number;
  open: number;
  labelStart: number;
  image: boolean;
  active: boolean;
  slot: number;
};

const VERSION = '1.0.0';
const DEFAULTS = Object.freeze({ maxSourceUnits: 262144, maxWork: null, maxNesting: 1024, maxTokens: 65536 });
const HARD = Object.freeze({
  maxSourceUnits: 1048576,
  maxWork: 67108864,
  maxNesting: 8192,
  maxTokens: 262144,
});
const range = (start: number, end: number) => ({ start, end });
const punct = (c: string) => {
  const n = c ? c.charCodeAt(0) : 0;
  return (n >= 33 && n <= 47) || (n >= 58 && n <= 64) || (n >= 91 && n <= 96) || (n >= 123 && n <= 126);
};
const hspace = (c: string) => c === ' ' || c === '\t';
const letter = (c: string) => !!c && ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'));
const digit = (c: string) => !!c && c >= '0' && c <= '9';
const nameChar = (c: string) => letter(c) || digit(c) || c === ':' || c === '-';
const newline = (c: string) => c === '\r' || c === '\n';
/* Characters that can start a construct. Everything between two of them is
 * plain text, so the scanners jump over it instead of trying every rule. */
const OPENERS = new Uint8Array(128);
for (const c of '`$\\<&![]') OPENERS[c.charCodeAt(0)] = 1;
function nextOpener(s: string, i: number) {
  for (const n = s.length; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c < 128 && OPENERS[c]) return i;
  }
  return i;
}
export class LimitError extends Error {
  declare code: string;
  declare at: number;
  declare limit: number;
  constructor(code: string, at: number, limit: number) {
    super(code);
    this.name = 'LimitError';
    this.code = code;
    this.at = at;
    this.limit = limit;
  }
}
function settingsLimits(input?: Partial<Limits>): Readonly<Limits> {
  const out: Limits = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS) as (keyof Limits)[]) {
    const value = input && input[key] !== undefined ? input[key] : DEFAULTS[key];
    if (key === 'maxWork' && value === null) {
      out[key] = null;
      continue;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > HARD[key])
      throw new RangeError('invalid limit: ' + key);
    out[key] = value;
  }
  return Object.freeze(out);
}
function budget(n: number, limits: Readonly<Limits>) {
  const max = limits.maxWork === null ? Math.min(64 * n + 4096, 16777216) : limits.maxWork;
  return {
    used: 0,
    max,
    limits,
    step(at: number, count = 1) {
      if (count > max - this.used) {
        this.used = max;
        throw new LimitError('work-limit', at, max);
      }
      this.used += count;
    },
    /** Same accounting as step(at), step(at + 1), … count times. */
    run(at: number, count: number) {
      if (count > max - this.used) {
        at += max - this.used;
        this.used = max;
        throw new LimitError('work-limit', at, max);
      }
      this.used += count;
    },
    depth(at: number, nesting: number) {
      if (nesting > limits.maxNesting) throw new LimitError('nesting-limit', at, limits.maxNesting);
    },
  };
}
function sourceCheck(raw: string, b: Budget) {
  if (typeof raw !== 'string') throw new TypeError('source must be a string');
  if (raw.length > b.limits.maxSourceUnits) throw new LimitError('input-limit', 0, b.limits.maxSourceUnits);
}
function hasAt(s: string, at: number, word: string, b: Budget) {
  for (let k = 0; k < word.length; k++) {
    b.step(at + k);
    if (s[at + k] !== word[k]) return false;
  }
  return true;
}
function codeIndex(s: string, b: Budget) {
  const at = new Map<number, Run>(),
    runs: Run[] = [];
  let line: Uint32Array | null = null,
    single: boolean | null = null;
  // Line numbers are only compared when a bracket closes; build them then,
  // and only if there is a second line at all.
  const sameLine = (x: number, y: number) => {
    single ??= !s.includes('\n') && !s.includes('\r');
    if (single) return true;
    if (!line) {
      line = new Uint32Array(s.length + 1);
      for (let i = 0; i < s.length; i++) line[i + 1] = line[i] + (newline(s[i]) ? 1 : 0);
    }
    return line[x] === line[y];
  };
  b.run(0, s.length);
  for (let i = 0; i < s.length; ) {
    if (s[i] !== '`') {
      const next = s.indexOf('`', i),
        end = next < 0 ? s.length : next;
      b.run(i, end - i);
      i = end;
      continue;
    }
    b.step(i);
    const start = i;
    while (i < s.length && s[i] === '`') {
      b.step(i);
      i++;
    }
    let slashes = 0;
    for (let k = start - 1; k >= 0 && s[k] === '\\'; k--) {
      b.step(k);
      slashes++;
    }
    const r = { start, end: i, length: i - start, escaped: !!(slashes & 1), next: null };
    runs.push(r);
    at.set(start, r);
  }
  const next = new Map<number, Run>();
  for (let i = runs.length - 1; i >= 0; i--) {
    b.step(runs[i].start);
    const r = runs[i];
    r.next = next.get(r.length) || null;
    next.set(r.length, r);
  }
  return { at, runs, sameLine };
}
function codeInfo(
  s: string,
  r: Run | undefined,
  options: CodePolicy | undefined,
  b: Budget,
): CodeSpan | null {
  if (!r || r.escaped || !r.next) return null;
  const bodyStart = r.end,
    bodyEnd = r.next.start,
    literalBody = !!(options && options.literalBody),
    lineEndings = options && options.lineEndings === 'space' ? 'space' : 'native';
  const pieces = [],
    offsets = [bodyStart];
  let nonSpace = false;
  for (let j = bodyStart; j < bodyEnd; ) {
    b.step(j);
    let ch = s[j++];
    if (!literalBody && newline(ch)) {
      if (ch === '\r' && s[j] === '\n') {
        b.step(j);
        j++;
      }
      ch = lineEndings === 'space' ? ' ' : '\n';
    }
    pieces.push(ch);
    offsets.push(j);
    if (ch !== ' ') nonSpace = true;
  }
  b.step(bodyStart, pieces.length);
  const value = pieces.join('');
  let a = 0,
    z = value.length;
  if (!literalBody && z > 1 && value[0] === ' ' && value[z - 1] === ' ' && nonSpace) {
    a++;
    z--;
  }
  b.step(bodyStart, z - a + 1);
  const boundaries = Uint32Array.from(offsets.slice(a, z + 1)),
    text = value.slice(a, z);
  const contentStart = boundaries[0],
    contentEnd = boundaries[boundaries.length - 1];
  return {
    start: r.start,
    end: r.next.end,
    markerLength: r.length,
    bodyStart,
    bodyEnd,
    contentStart,
    contentEnd,
    text,
    literalBody,
    lineEndings: literalBody ? 'literal' : lineEndings,
    toRaw(offset) {
      const n = Math.max(0, Math.min(text.length, Math.floor(Number(offset) || 0)));
      return boundaries[n];
    },
    toVisible(offset) {
      const n = Math.max(contentStart, Math.min(contentEnd, Number(offset) || 0));
      let lo = 0,
        hi = boundaries.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (boundaries[m] < n) lo = m + 1;
        else hi = m;
      }
      return lo;
    },
  };
}
const NUMERIC_REPLACEMENTS: Readonly<Record<number, number>> = Object.freeze({
  128: 8364,
  130: 8218,
  131: 402,
  132: 8222,
  133: 8230,
  134: 8224,
  135: 8225,
  136: 710,
  137: 8240,
  138: 352,
  139: 8249,
  140: 338,
  142: 381,
  145: 8216,
  146: 8217,
  147: 8220,
  148: 8221,
  149: 8226,
  150: 8211,
  151: 8212,
  152: 732,
  153: 8482,
  154: 353,
  155: 8250,
  156: 339,
  158: 382,
  159: 376,
});
function readEntity(s: string, i: number, z: number, entities: Entities, b: Budget) {
  if (s[i] !== '&') return null;
  let j = i + 1,
    body = '';
  for (; j < z && j - i <= 64; j++) {
    b.step(j);
    const c = s[j];
    if (c === ';') break;
    if (!letter(c) && !digit(c) && c !== '#') return null;
    body += c;
  }
  if (s[j] !== ';' || !body) return null;
  b.step(i, body.length);
  let value;
  if (body[0] === '#') {
    const hex = body[1] === 'x' || body[1] === 'X',
      start = hex ? 2 : 1;
    if (body.length <= start || body.length - start > 8) return null;
    let n = 0;
    for (let k = start; k < body.length; k++) {
      b.step(i + k);
      const c = body[k],
        v = digit(c)
          ? c.charCodeAt(0) - 48
          : c >= 'a' && c <= 'f'
            ? c.charCodeAt(0) - 87
            : c >= 'A' && c <= 'F'
              ? c.charCodeAt(0) - 55
              : -1;
      if (v < 0 || v >= (hex ? 16 : 10)) return null;
      n = n * (hex ? 16 : 10) + v;
    }
    if (n === 0 || n > 1114111 || (n >= 55296 && n <= 57343)) n = 65533;
    else if (Object.prototype.hasOwnProperty.call(NUMERIC_REPLACEMENTS, n)) n = NUMERIC_REPLACEMENTS[n];
    value = String.fromCodePoint(n);
  } else value = entities.get(body);
  return value === undefined ? null : { end: j + 1, value };
}
function decode(s: string, a: number, z: number, entities: Entities, b: Budget, markdownEscapes = true) {
  const out = [];
  for (let i = a; i < z; ) {
    b.step(i);
    if (markdownEscapes && s[i] === '\\' && punct(s[i + 1])) {
      b.step(i + 1);
      out.push(s[i + 1]);
      i += 2;
      continue;
    }
    if (s[i] === '&') {
      const e = readEntity(s, i, z, entities, b);
      if (e) {
        out.push(e.value);
        i = e.end;
        continue;
      }
    }
    out.push(s[i++]);
  }
  b.step(a, out.length);
  return out.join('');
}
function readMath(s: string, i: number, policy: Policy, b: Budget): Lexeme | null {
  const m = policy.math || {};
  if (m.legacy === true && s[i] === '\\' && (s[i + 1] === '(' || s[i + 1] === '[')) {
    const display = s[i + 1] === '[',
      close = display ? ']' : ')';
    for (let j = i + 2; j < s.length; ) {
      b.step(j);
      if (!display && newline(s[j])) return null;
      if (s[j] === '\\') {
        if (s[j + 1] === close) {
          b.step(j + 1);
          return {
            kind: 'math',
            start: i,
            end: j + 2,
            content: range(i + 2, j),
            form: display ? 'legacy-display' : 'legacy-inline',
          };
        }
        j += Math.min(2, s.length - j);
        continue;
      }
      j++;
    }
    return null;
  }
  if (s[i] !== '$' || s[i - 1] === '$') return null;
  const n = s[i + 1] === '$' ? 2 : 1;
  if (s[i + n] === '$' || (n === 1 ? m.dollar !== true : m.display !== true)) return null;
  const a = i + n;
  if (a >= s.length || (n === 1 && /\s/.test(s[a]))) return null;
  for (let j = a; j < s.length; ) {
    b.step(j);
    if (n === 1 && newline(s[j])) return null;
    if (s[j] === '\\') {
      j += Math.min(2, s.length - j);
      continue;
    }
    if (s[j] === '$') {
      let k = j;
      while (s[k] === '$') {
        b.step(k);
        k++;
      }
      if (k - j === n && j > a && (n === 2 || (!/\s/.test(s[j - 1]) && !digit(s[k]))))
        return {
          kind: 'math',
          start: i,
          end: k,
          content: range(a, j),
          form: n === 2 ? 'dollar-display' : 'dollar',
        };
      j = k;
      continue;
    }
    j++;
  }
  return null;
}
function readTag(s: string, i: number, b: Budget): (Tag & { kind: 'html-tag' }) | null {
  if (s[i] !== '<') return null;
  let j = i + 1,
    closing = false;
  if (s[j] === '/') {
    closing = true;
    j++;
  }
  if (!letter(s[j])) return null;
  const a = j;
  while (nameChar(s[j])) {
    b.step(j);
    j++;
    if (j - a > 64) return null;
  }
  if (!(hspace(s[j]) || newline(s[j]) || s[j] === '/' || s[j] === '>')) return null;
  b.step(a, j - a);
  const name = s.slice(a, j).toLowerCase();
  let quote = '';
  for (; j < s.length; j++) {
    b.step(j);
    const c = s[j];
    if (quote) {
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '>')
      return { kind: 'html-tag', start: i, end: j + 1, name, closing, selfClosing: s[j - 1] === '/' };
  }
  return null;
}
function readHTML(s: string, i: number, b: Budget): Lexeme | null {
  if (s[i] !== '<') return null;
  if (hasAt(s, i, '<!--', b)) {
    for (let j = i + 4; j < s.length; j++) {
      b.step(j);
      if (s[j] === '-' && hasAt(s, j, '-->', b)) return { kind: 'comment', start: i, end: j + 3 };
    }
    return null;
  }
  const tag = readTag(s, i, b);
  if (!tag) return null;
  const opaque =
    tag.name === 'code' ||
    tag.name === 'pre' ||
    tag.name === 'script' ||
    tag.name === 'style' ||
    tag.name === 'textarea' ||
    tag.name === 'kbd' ||
    tag.name === 'samp' ||
    tag.name === 'a';
  if (opaque && !tag.closing && !tag.selfClosing) {
    for (let j = tag.end; j < s.length; j++) {
      b.step(j);
      if (s[j] !== '<' || s[j + 1] !== '/') continue;
      const close = readTag(s, j, b);
      if (close && close.closing && close.name === tag.name)
        return { ...tag, kind: 'html-literal', end: close.end, content: range(tag.end, j), closed: true };
    }
  }
  return tag;
}
function readAuto(s: string, i: number, b: Budget): Lexeme | null {
  if (s[i] !== '<') return null;
  let j = i + 1;
  while (j < s.length) {
    b.step(j);
    if (s[j] === '>') break;
    if (s[j] === '<' || /\s/.test(s[j])) return null;
    j++;
  }
  if (s[j] !== '>') return null;
  const a = i + 1,
    z = j;
  let colon = -1,
    ats = 0;
  for (let k = a; k < z; k++) {
    b.step(k);
    if (s[k] === ':' && colon < 0) colon = k;
    if (s[k] === '@') ats++;
  }
  let scheme = colon - a >= 2 && colon - a <= 32 && letter(s[a]);
  if (scheme)
    for (let k = a + 1; k < colon; k++) {
      b.step(k);
      if (!letter(s[k]) && !digit(s[k]) && s[k] !== '+' && s[k] !== '.' && s[k] !== '-') {
        scheme = false;
        break;
      }
    }
  return scheme || ats === 1 ? { kind: 'autolink', start: i, end: j + 1, content: range(a, z) } : null;
}
function readTitle(s: string, i: number, b: Budget): Title | null {
  const open = s[i],
    close = open === '(' ? ')' : open;
  if (open !== '"' && open !== "'" && open !== '(') return null;
  for (let j = i + 1; j < s.length; j++) {
    b.step(j);
    if (newline(s[j])) return null;
    if (s[j] === '\\' && punct(s[j + 1])) {
      b.step(j + 1);
      j++;
      continue;
    }
    if (open === '(' && s[j] === '(') return null;
    if (s[j] === close) return { start: i, end: j + 1, content: range(i + 1, j), delimiter: open };
  }
  return null;
}
function readArgument(s: string, open: number, allowSpace: boolean, b: Budget) {
  if (s[open] !== '(') return null;
  let i = open + 1;
  while (hspace(s[i])) {
    b.step(i);
    i++;
  }
  const a = i;
  function finish(destination: Destination, after: number, title: Title | null) {
    let k = after;
    while (hspace(s[k])) {
      b.step(k);
      k++;
    }
    b.step(k);
    if (s[k] !== ')') return null;
    return { args: range(open, k + 1), destination, title: title || null, end: k + 1 };
  }
  const bare = (x: number, z: number): Destination => ({ ...range(x, z), outer: range(x, z), form: 'bare' });
  if (i > open + 1 && (s[i] === '"' || s[i] === "'" || s[i] === '(')) {
    const title = readTitle(s, i, b);
    if (title) {
      const q = finish(bare(i, i), title.end, title);
      if (q) return q;
    }
  }
  if (s[i] === '<') {
    for (let j = i + 1; j < s.length; j++) {
      b.step(j);
      const c = s[j];
      if (newline(c) || c === '<') return null;
      if (c === '\\' && punct(s[j + 1])) {
        b.step(j + 1);
        j++;
        continue;
      }
      if (c !== '>') continue;
      const dest: Destination = { ...range(i + 1, j), outer: range(i, j + 1), form: 'angle' };
      let k = j + 1;
      while (hspace(s[k])) {
        b.step(k);
        k++;
      }
      if (s[k] === ')') return finish(dest, k, null);
      if (k === j + 1) return null;
      const title = readTitle(s, k, b);
      return title ? finish(dest, title.end, title) : null;
    }
    return null;
  }
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    b.step(j);
    const c = s[j];
    if (newline(c) || c === '<' || c === '>' || (c && c.charCodeAt(0) < 32 && !hspace(c))) return null;
    if (c === '\\' && punct(s[j + 1])) {
      b.step(j + 1);
      j++;
      continue;
    }
    if (hspace(c)) {
      if (depth) {
        if (!allowSpace) return null;
        continue;
      }
      let k = j;
      while (hspace(s[k])) {
        b.step(k);
        k++;
      }
      if (s[k] === ')') return finish(bare(a, j), k, null);
      const title = readTitle(s, k, b);
      if (title) {
        const q = finish(bare(a, j), title.end, title);
        if (q) return q;
      }
      if (!allowSpace) return null;
      j = k - 1;
      continue;
    }
    if (c === '(') {
      depth++;
      b.depth(j, depth);
      continue;
    }
    if (c === ')') {
      if (depth) {
        depth--;
        continue;
      }
      return finish(bare(a, j), j, null);
    }
  }
  return null;
}
function protectedInput(input: Policy['protectedRanges'], n: number, b: Budget) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new LimitError('invalid-range', 0, 0);
  const out: Extract<Lexeme, { kind: 'opaque' }>[] = [];
  let end = 0;
  for (const x of input) {
    b.step(0);
    if (
      !x ||
      !Number.isInteger(x.start) ||
      !Number.isInteger(x.end) ||
      x.start < end ||
      x.end <= x.start ||
      x.end > n
    )
      throw new LimitError('invalid-range', (x && x.start) || 0, 0);
    out.push({
      kind: 'opaque',
      start: x.start,
      end: x.end,
      sourceKind: typeof x.kind === 'string' ? x.kind : 'protected',
      barrier: x.barrier === true,
    });
    end = x.end;
  }
  return out;
}
function forest(entries: Entry[], b: Budget) {
  const tokens: Token[] = [],
    roots: Token[] = [],
    stack: Token[] = [];
  for (const entry of entries) {
    b.step(entry.start);
    if (entry.kind === 'candidate') continue;
    // Assign tree metadata in place; only completed tokens leave this function.
    const t = entry as Token;
    while (stack.length && t.start >= stack[stack.length - 1].end) {
      b.step(t.start);
      stack.pop();
    }
    const parent = stack[stack.length - 1] || null;
    t.index = tokens.length;
    t.parentIndex = parent ? parent.index : null;
    t.depth = stack.length;
    t.children = [];
    if (parent) parent.children.push(t);
    else roots.push(t);
    tokens.push(t);
    if (t.kind === 'link' || t.kind === 'image') stack.push(t);
  }
  return { tokens, rootTokens: roots };
}
function scanSource(s: string, policy: Policy, entities: Entities, b: Budget) {
  const idx = codeIndex(s, b),
    entries: Entry[] = [],
    brackets: Bracket[] = [],
    protect = protectedInput(policy.protectedRanges, s.length, b);
  let pi = 0;
  const add = (t: Entry) => {
    b.step(t.start);
    if (entries.length >= b.limits.maxTokens)
      throw new LimitError('token-limit', t.start, b.limits.maxTokens);
    entries.push(t);
    return entries.length - 1;
  };
  for (let i = 0; i < s.length; ) {
    if (!protect.length) {
      const next = nextOpener(s, i);
      if (next > i) {
        b.run(i, next - i);
        i = next;
        continue;
      }
    }
    b.step(i);
    const external = protect[pi];
    if (external && i === external.start) {
      add({ ...external });
      if (external.barrier) brackets.length = 0;
      i = external.end;
      pi++;
      continue;
    }
    if (external && external.start < i) {
      throw new LimitError('invalid-range', external.start, 0);
    }
    const r = idx.at.get(i);
    if (r) {
      const code = codeInfo(s, r, policy.code, b);
      if (code) {
        if (external && code.end > external.start) throw new LimitError('invalid-range', external.start, 0);
        add({
          kind: 'code',
          start: i,
          end: code.end,
          content: range(code.contentStart, code.contentEnd),
          codeInfo: code,
        });
        i = code.end;
        continue;
      }
      i = r.end;
      continue;
    }
    const math = readMath(s, i, policy, b);
    if (math) {
      if (external && math.end > external.start) throw new LimitError('invalid-range', external.start, 0);
      add(math);
      i = math.end;
      continue;
    }
    if (s[i] === '\\' && punct(s[i + 1])) {
      add({ kind: 'escape', start: i, end: i + 2, value: s[i + 1] });
      i += 2;
      continue;
    }
    if (s[i] === '<') {
      const html = readAuto(s, i, b) || readHTML(s, i, b);
      if (html) {
        if (external && html.end > external.start) throw new LimitError('invalid-range', external.start, 0);
        add(html);
        i = html.end;
        continue;
      }
    }
    if (s[i] === '&') {
      const e = readEntity(s, i, s.length, entities, b);
      if (e) {
        add({ kind: 'entity', start: i, end: e.end, value: e.value });
        i = e.end;
        continue;
      }
    }
    const image = s[i] === '!' && s[i + 1] === '[';
    if (image || s[i] === '[') {
      b.depth(i, brackets.length + 1);
      const open = i + (image ? 1 : 0),
        slot = add({ kind: 'candidate', start: i });
      brackets.push({ start: i, open, labelStart: open + 1, image, active: true, slot });
      i = open + 1;
      continue;
    }
    if (s[i] === ']' && brackets.length) {
      const frame = brackets.pop()!;
      if (
        frame.active &&
        idx.sameLine(frame.labelStart, i) &&
        (frame.image || policy.links !== false)
      ) {
        const arg = readArgument(
          s,
          i + 1,
          policy.spaceDestination === true || (frame.image && policy.imageSpaceDestination !== false),
          b,
        );
        if (arg) {
          if (external && arg.end > external.start) throw new LimitError('invalid-range', external.start, 0);
          const label = { ...range(frame.labelStart, i), value: decode(s, frame.labelStart, i, entities, b) };
          const destination = {
            ...arg.destination,
            value: decode(s, arg.destination.start, arg.destination.end, entities, b),
          };
          const title = arg.title && {
            ...arg.title,
            value: decode(s, arg.title.content.start, arg.title.content.end, entities, b),
          };
          entries[frame.slot] = {
            kind: frame.image ? 'image' : 'link',
            start: frame.start,
            end: arg.end,
            label,
            args: arg.args,
            destination,
            title,
          };
          if (!frame.image)
            for (let k = brackets.length - 1; k >= 0; k--) {
              b.step(brackets[k].start);
              if (brackets[k].image) break;
              brackets[k].active = false;
            }
          i = arg.end;
          continue;
        }
      }
    }
    i++;
  }
  return forest(entries, b);
}
function entityTable(custom: Options['entityMap']) {
  const out = new Map(Object.entries(ENTITY_DATA));
  if (custom === undefined) return out;
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new TypeError('entityMap must be data');
  const descriptors = Object.getOwnPropertyDescriptors(custom),
    keys = Object.keys(descriptors);
  if (keys.length > 4096) throw new RangeError('entityMap too large');
  for (const key of keys) {
    const d = descriptors[key];
    if (
      !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(key) ||
      !Object.prototype.hasOwnProperty.call(d, 'value') ||
      typeof d.value !== 'string' ||
      d.value.length > 16
    )
      throw new TypeError('invalid entity data');
    out.set(key, d.value);
  }
  return out;
}
function encodeFieldValue(kind: string, value: string, limits: Readonly<Limits>): Encoded {
  if (kind !== 'label' && kind !== 'destination' && kind !== 'title')
    return { ok: false, error: 'invalid-field' };
  if (typeof value !== 'string') return { ok: false, error: 'invalid-value' };
  if (value.length > limits.maxSourceUnits) return { ok: false, error: 'input-limit' };
  for (let i = 0; i < value.length; i++)
    if (newline(value[i]) || value.charCodeAt(i) === 0) return { ok: false, error: 'line-break' };
  const out = [];
  let angle = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (kind === 'label') {
      out.push(punct(c) ? '\\' + c : c);
      continue;
    }
    if (c === '&') {
      out.push('&amp;');
      continue;
    }
    if (c === '\\') {
      out.push('\\\\');
      continue;
    }
    if (kind === 'title') {
      out.push(c === '"' ? '\\"' : c);
      continue;
    }
    if (kind !== 'destination') return { ok: false, error: 'invalid-field' };
    if (/\s/.test(c)) angle = true;
    out.push(c === '(' || c === ')' || c === '<' || c === '>' ? '\\' + c : c);
  }
  const body = out.join(''),
    text = kind === 'title' ? '"' + body + '"' : kind === 'destination' && angle ? '<' + body + '>' : body;
  return text.length > limits.maxSourceUnits ? { ok: false, error: 'input-limit' } : { ok: true, text };
}
export function create(options: Options = {}) {
  const limits = settingsLimits(options.limits),
    entities = entityTable(options.entityMap);
  function scan(raw: string, policy: Policy = {}): Result {
    if (typeof raw !== 'string') throw new TypeError('source must be a string');
    const b = budget(raw.length, limits);
    try {
      sourceCheck(raw, b);
      const plan = scanSource(raw, policy || {}, entities, b);
      return {
        version: VERSION,
        offsetEncoding: 'utf16',
        status: 'ok',
        sourceLength: raw.length,
        ...plan,
        diagnostics: [],
        fallback: null,
        stats: { work: b.used, workLimit: b.max, sourceUnits: raw.length },
      };
    } catch (e) {
      if (!(e instanceof LimitError)) throw e;
      return {
        version: VERSION,
        offsetEncoding: 'utf16',
        status: 'fallback',
        sourceLength: raw.length,
        tokens: [],
        rootTokens: [],
        diagnostics: [{ code: e.code, at: e.at, limit: e.limit }],
        fallback: { start: 0, end: raw.length, mode: 'literal' },
        stats: { work: b.used, workLimit: b.max, sourceUnits: raw.length },
      };
    }
  }
  function codeSpanInfo(raw: string, at = 0, policy?: CodePolicy) {
    if (typeof raw !== 'string') throw new TypeError('source must be a string');
    const b = budget(raw.length, limits);
    sourceCheck(raw, b);
    const idx = codeIndex(raw, b),
      start = Math.max(0, Math.floor(Number(at) || 0));
    return codeInfo(raw, idx.at.get(start), policy, b);
  }
  function codeSpans(raw: string, policy?: CodePolicy) {
    if (typeof raw !== 'string') throw new TypeError('source must be a string');
    const b = budget(raw.length, limits);
    sourceCheck(raw, b);
    const idx = codeIndex(raw, b),
      out = [];
    let until = 0;
    for (const r of idx.runs) {
      b.step(r.start);
      if (r.start < until) continue;
      const info = codeInfo(raw, r, policy, b);
      if (info) {
        if (out.length >= limits.maxTokens) throw new LimitError('token-limit', r.start, limits.maxTokens);
        out.push(info);
        until = info.end;
      }
    }
    return out;
  }
  function decodeEntities(raw: string): Decoded {
    if (typeof raw !== 'string') return { ok: false, error: 'invalid-value' };
    const b = budget(raw.length, limits);
    try {
      sourceCheck(raw, b);
      return { ok: true, value: decode(raw, 0, raw.length, entities, b, false) };
    } catch (e) {
      if (!(e instanceof LimitError)) throw e;
      return { ok: false, error: e.code };
    }
  }
  const encodeField = (kind: string, value: string) => encodeFieldValue(kind, value, limits);
  function encode(kind: 'image' | 'link', fields: Fields): Encoded {
    if (!fields || typeof fields !== 'object') return { ok: false, error: 'invalid-value' };
    const label = encodeField('label', fields.label === undefined ? '' : fields.label),
      dest = encodeField('destination', fields.destination === undefined ? '' : fields.destination);
    if (!label.ok) return label;
    if (!dest.ok) return dest;
    let suffix = '';
    if (fields.title !== undefined && fields.title !== null) {
      const title = encodeField('title', fields.title);
      if (!title.ok) return title;
      suffix = ' ' + title.text;
    }
    const text = (kind === 'image' ? '!' : '') + '[' + label.text + '](' + dest.text + suffix + ')';
    if (text.length > limits.maxSourceUnits) return { ok: false, error: 'input-limit' };
    return { ok: true, text };
  }
  return Object.freeze({
    version: VERSION,
    scan,
    codeSpanInfo,
    codeSpans,
    markdownCodeSpanInfo: codeSpanInfo,
    markdownCodeSpans: codeSpans,
    decodeEntities,
    encodeField,
    encodeImage: (fields: Fields) => encode('image', fields),
    encodeLink: (fields: Fields) => encode('link', fields),
    limits,
    entityMetadata: ENTITY_META,
  });
}
const standard = create();
/** The editor's one fixed policy. Rendering a paragraph asks for the same string several times,
 * so the last few plans are kept: they depend on nothing but the string and callers only read them. */
const recent: { raw: string; plan: Result }[] = [];
function scanMarkdown(raw: string): Result {
  for (const seen of recent) if (seen.raw === raw) return seen.plan;
  const plan = standard.scan(raw, {
    spaceDestination: true,
    math: { dollar: true, display: true, legacy: true },
  });
  if (recent.length === 4) recent.shift();
  recent.push({ raw, plan });
  return plan;
}
export const inlineSyntax = Object.freeze({ ...standard, scanMarkdown, create, LimitError });
