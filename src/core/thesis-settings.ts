/* 臺灣論文的版面設定跟著文件走。

   文件裡有 ```twthesis-settings 區塊，就照區塊；沒有，才用這台電腦的設定。
   區塊裡沒寫到或看不懂的項目一律用預設值，不看電腦的設定：同一份文件在每台電腦才會排得一樣。
   寫入文件由 thesis/document-layout.ts 負責，這裡只讀設定、改區塊的文字。 */
import { cleanFontSetting } from './settings-schema.ts';
import { blocks, isTwThesisEnglishTheme, isTwThesisTheme, settings, srcview } from './state.ts';

export type Variant = 'compact' | 'book' | 'print';
export interface ThesisLayout {
  /** 版型：電子版精簡、電子版書冊、紙本。英文論文的電子版只有一種，記成 book。 */
  variant: Variant;
  /** 字級：和 12 pt 差幾個 0.5 pt。 */
  step: number;
  /** 字型；空字串是內建字型。 */
  cjk: string;
  latin: string;
  indent: 'two-em' | 'none' | 'standard' | 'section-first-flush';
  /** 段落可以跨頁。 */
  split: boolean;
}

export const THESIS_STEPS = { min: -8, max: 8 };
export const thesisPoints = (step: number): number => 12 + step / 2;
const defaults = (english: boolean): ThesisLayout => ({ variant: 'book', step: 0, cjk: '', latin: '', indent: english ? 'none' : 'two-em', split: true });

/* ---------- 區塊的寫法 ---------- */
type Name = keyof ThesisLayout;
/** 中文鍵、英文鍵；兩種都認得，寫的時候照論文的語言。optional：和預設一樣就不必寫出來。 */
const FIELDS: { name: Name; zh: string; en: string; optional?: true }[] = [
  { name: 'variant', zh: '版型', en: 'layout' },
  { name: 'step', zh: '字級', en: 'font-size' },
  { name: 'cjk', zh: '中文字型', en: 'chinese-font' },
  { name: 'latin', zh: '英文字型', en: 'latin-font' },
  { name: 'indent', zh: '首行縮排', en: 'indent', optional: true },
  { name: 'split', zh: '段落跨頁', en: 'split-paragraphs', optional: true },
];
const LINE = /^(\s*)([^:：]+?)(\s*[:：]\s*)(.*?)\s*$/;
const fieldOf = (key: string) => FIELDS.find((f) => f.zh === key || f.en === key.toLowerCase().replace(/[\s_]+/g, '-'));

/** 字型名稱來自別人的文件，會放進樣式表：只留字型名稱用得到的字元。 */
const fontName = (text: string) => (/^(?:預設|default)/i.test(text) ? '' : cleanFontSetting(text.replace(/[<>{}();:"'\\@\u0000-\u001f]/g, '')).slice(0, 80));

function read(name: Name, text: string, english: boolean): ThesisLayout[Name] {
  switch (name) {
    case 'variant': return /紙本|print/i.test(text) ? 'print' : !english && /精簡|電子版\s*1|compact/i.test(text) ? 'compact' : 'book';
    case 'step': {
      const points = Number(/\d+(?:\.\d+)?/.exec(text)?.[0] ?? 12);
      return Math.max(THESIS_STEPS.min, Math.min(THESIS_STEPS.max, Math.round((points - 12) * 2)));
    }
    case 'indent':
      if (/^(?:無|不|none|no\b|0$)/i.test(text)) return 'none';
      if (!english) return 'two-em';
      return /except|除外|section/i.test(text) ? 'section-first-flush' : text ? 'standard' : 'none';
    case 'split': return !/^(?:否|不|no|false|off)/i.test(text);
    default: return fontName(text);
  }
}

function write(name: Name, layout: ThesisLayout, english: boolean): string {
  switch (name) {
    case 'variant': return english ? (layout.variant === 'print' ? 'print' : 'digital')
      : { compact: '電子版 1（精簡）', book: '電子版 2（書冊）', print: '紙本版' }[layout.variant];
    case 'step': return thesisPoints(layout.step) + ' pt';
    case 'indent':
      if (!english) return layout.indent === 'none' ? '無' : '兩字';
      return { none: 'none', standard: '0.5 in', 'section-first-flush': '0.5 in, except after headings', 'two-em': '0.5 in' }[layout.indent];
    case 'split': return layout.split ? (english ? 'yes' : '是') : (english ? 'no' : '否');
    default: return layout[name] as string || (english ? 'default' : '預設');
  }
}

/** 讀一個區塊的文字；同一項寫兩次，以第一次為準。 */
export function parseThesisLayout(block: string, english: boolean): ThesisLayout {
  const layout = defaults(english), seen = new Set<Name>();
  for (const line of block.split('\n').slice(1, -1)) {
    const m = LINE.exec(line), field = m && fieldOf(m[2]);
    if (!field || seen.has(field.name)) continue;
    seen.add(field.name);
    Object.assign(layout, { [field.name]: read(field.name, m[4], english) });
  }
  return layout;
}

/** 把設定寫成區塊。已有區塊時只改內容不同的那幾行，註解、認不得的行、鍵名寫法都原樣留著。 */
export function writeThesisLayout(block: string | null, layout: ThesisLayout, english: boolean): string {
  const plain = defaults(english), key = (f: typeof FIELDS[number]) => (english ? f.en : f.zh), make = (f: typeof FIELDS[number]) => `${key(f)}: ${write(f.name, layout, english)}`;
  if (block === null) return ['```twthesis-settings', ...FIELDS.filter((f) => !f.optional || layout[f.name] !== plain[f.name]).map(make), '```'].join('\n');
  const lines = block.split('\n'), seen = new Set<Name>();
  for (let i = 1; i < lines.length - 1; i++) {
    const m = LINE.exec(lines[i]), field = m && fieldOf(m[2]);
    if (!field || seen.has(field.name)) continue;
    seen.add(field.name);
    if (read(field.name, m[4], english) !== layout[field.name]) lines[i] = m[1] + m[2] + (/\s$/.test(m[3]) ? m[3] : m[3] + ' ') + write(field.name, layout, english);
  }
  lines.splice(-1, 0, ...FIELDS.filter((f) => !seen.has(f.name) && layout[f.name] !== plain[f.name]).map(make));
  return lines.join('\n');
}

/* ---------- 目前這份文件 ---------- */
const WHOLE = /^ {0,3}(`{3,}|~{3,})[ \t]*twthesis-settings[ \t]*\n(?:[^]*\n)? {0,3}\1[`~]*[ \t]*$/i;
const INSIDE = /^ {0,3}(`{3,}|~{3,})[ \t]*twthesis-settings[ \t]*\n(?:[^]*?\n)? {0,3}\1[`~]*[ \t]*$/im;
const THESIS = /^ {0,3}(?:`{3,}|~{3,})[ \t]*(?:twthesis2?|npl2?)(?:-en)?-[a-z]/i;
export const isThesisSettingsBlock = (block: string): boolean => block.includes('twthesis-settings') && WHOLE.test(block);

/** 設定區塊在哪裡。原始碼模式的全文在輸入框，at 是字元位置；其他模式 at 是第幾段。 */
export function thesisSettingsBlock(): { at: number; text: string } | null {
  if (settings.srcmode) { const m = INSIDE.exec(srcview.value); return m && { at: m.index, text: m[0] }; }
  const at = blocks.findIndex(isThesisSettingsBlock);
  return at < 0 ? null : { at, text: blocks[at] };
}
/** 這份文件是不是論文稿（有封面、目錄等任何一種論文區塊）。只是借用論文版面看的一般文件不算，不該替它加設定。 */
export function isThesisDocument(): boolean {
  return (settings.srcmode ? srcview.value.split('\n') : blocks).some((text: string) => THESIS.test(text));
}

/** 目前這份文件該用的版面。 */
export function thesisLayout(english = isTwThesisEnglishTheme()): ThesisLayout {
  const own = thesisSettingsBlock();
  return own ? parseThesisLayout(own.text, english) : computerLayout(english);
}
/** 這台電腦的設定：文件沒有寫的時候用。 */
export function computerLayout(english: boolean): ThesisLayout {
  const fonts = settings.userFonts ?? {};
  return {
    variant: (english ? settings.twthesisEnPrint : settings.twthesisPrint) ? 'print' : !english && settings.twthesisDigitalStyle === 'compact' ? 'compact' : 'book',
    step: Math.max(THESIS_STEPS.min, Math.min(THESIS_STEPS.max, Math.round(Number(settings.fzPaper) || 0))),
    cjk: cleanFontSetting(english ? fonts.twthesisEnCjk : fonts.twthesisZhCjk),
    latin: cleanFontSetting(english ? fonts.twthesisEnLatin : fonts.twthesisZhLatin),
    indent: english ? settings.thesisIndentEn : settings.thesisIndentZh,
    split: !!settings.paperFillPages,
  };
}
/** 選單用：目前論文的版型；不是臺灣論文模式就是空字串。 */
export const thesisVariant = (): Variant | '' => (isTwThesisTheme() ? thesisLayout().variant : '');
/** 論文模式與臺灣論文目前的字級差。 */
export const paperStep = (): number => (isTwThesisTheme() ? thesisLayout().step : settings.fzPaper);
/** 段落能不能跨頁。 */
export const paragraphsSplit = (): boolean => (isTwThesisTheme() ? thesisLayout().split : !!settings.paperFillPages);
/** 目前該套用的字型；臺灣論文的兩格換成文件指定的。 */
export function userFonts(): Record<string, string> {
  const fonts = settings.userFonts ?? {};
  if (!isTwThesisTheme() || !thesisSettingsBlock()) return fonts;
  const { cjk, latin } = thesisLayout();
  return { ...fonts, ...(isTwThesisEnglishTheme() ? { twthesisEnCjk: cjk, twthesisEnLatin: latin } : { twthesisZhCjk: cjk, twthesisZhLatin: latin }) };
}
