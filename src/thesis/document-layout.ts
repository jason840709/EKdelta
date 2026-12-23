/* 改臺灣論文的版面設定：論文稿寫進文件自己的 ```twthesis-settings 區塊，其他文件改這台電腦的設定。
   設定怎麼讀、區塊怎麼寫，見 core/thesis-settings.ts。 */
import { Editing } from '../core/services/editing.ts';
import { blocks, isTwThesisEnglishTheme, settings, srcview } from '../core/state.ts';
import { type ThesisLayout, computerLayout, isThesisDocument, thesisLayout, thesisSettingsBlock, writeThesisLayout } from '../core/thesis-settings.ts';
import { insertBlocksAfter, onEdited, rerender } from '../editor/block-lifecycle.ts';
import { pushUndo } from '../editor/history.ts';
import { schedulePaginate } from '../layout/schedule.ts';
import { replaceInSource } from '../source/write.ts';
import { persist } from '../storage/workspace.ts';

const COVER = /^ {0,3}(?:`{3,}|~{3,})[ \t]*(?:twthesis2?|npl2?)-(?:titlepage|cover|meta)[ \t]*$/im;

/** 改幾項版面設定。畫面由分頁時一起更新（ui/theme.ts 的 syncThesisLayout）。 */
export function changeThesisLayout(change: Partial<ThesisLayout>, english = isTwThesisEnglishTheme()): void {
  const before = thesisLayout(english), after = { ...before, ...change };
  if ((Object.keys(after) as (keyof ThesisLayout)[]).every((k) => after[k] === before[k])) return;
  if (!isThesisDocument()) { changeComputerLayout(change, english); return; }
  saveThesisLayout(after, english);
}

/** 改這台電腦的設定；沒有自己設定的文件用它。 */
export function changeComputerLayout(change: Partial<ThesisLayout>, english: boolean): void {
  const layout = { ...computerLayout(english), ...change };
  if (english) settings.twthesisEnPrint = layout.variant === 'print';
  else { settings.twthesisPrint = layout.variant === 'print'; if (layout.variant !== 'print') settings.twthesisDigitalStyle = layout.variant; }
  settings.fzPaper = layout.step;
  settings.paperFillPages = layout.split;
  settings[english ? 'thesisIndentEn' : 'thesisIndentZh'] = layout.indent;
  Object.assign(settings.userFonts, english ? { twthesisEnCjk: layout.cjk, twthesisEnLatin: layout.latin } : { twthesisZhCjk: layout.cjk, twthesisZhLatin: layout.latin });
  schedulePaginate();
  persist();
}

/** 把整組設定寫進目前這份文件；沒有設定區塊就在封面前面加一個。 */
export function saveThesisLayout(layout: ThesisLayout, english: boolean): void {
  const own = thesisSettingsBlock(), text = writeThesisLayout(own?.text ?? null, layout, english);
  if (settings.srcmode) { writeSource(own, text); return; }
  Editing.commitPaperEdit();                     // 新增一段會改變段落編號，先收好正在編輯的地方
  if (Editing.commitMathEdit() === false || Editing.exitTableEdit() === false) return;
  Editing.deactivate(true);
  pushUndo();
  if (own) { blocks[own.at] = text; rerender(own.at); }
  else {
    const cover = blocks.findIndex((block) => COVER.test(block.split('\n', 1)[0])), at = Math.max(0, cover);
    if (at > 0) insertBlocksAfter(at - 1, blocks[at - 1].trim() ? ['', text, ''] : [text, '']);
    else { const first = blocks[0]; blocks[0] = text; rerender(0); insertBlocksAfter(0, ['', first]); }
  }
  onEdited();
  schedulePaginate();
}

function writeSource(own: { at: number; text: string } | null, text: string): void {
  if (own) replaceInSource(own.at, own.at + own.text.length, text);
  else { const at = Math.max(0, srcview.value.search(COVER)); replaceInSource(at, at, text + '\n\n'); }
}
