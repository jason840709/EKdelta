/* 刻意和 1.3.2 不同的地方。對照之前先把 1.3.2 也改成這樣，剩下的差別才是不小心造成的。
   每一條都必須在 1.3.2 裡找得到；找不到就停下來，表示這裡和程式沒有一起改。

   1. 臺灣論文的英文固定用內嵌字型（src/layout/thesis-fonts.ts），連續標點一律不壓窄。
   2. 獨立公式那一行至少和內文一行同高。
   3. 列印文件：單行圖說不再重新換行；頁框多兩條 Safari 需要的樣式。
   4. 被撐得太開的中文行會重新分配（src/layout/even-lines.ts）。1.3.2 沒有這個功能，所以是把新版的這一項關掉再比（comparable）；
      它自己由 tests/browser/even-lines.test.mjs 檢查。
   5. 論文固定用兩倍精細度排版（src/layout/pixel-ratio.ts）。比的時候也關掉；各種倍率由 thesis-ratio.mjs 確認完全一樣。
   6. 論文的字型、字級、版型寫在文件裡（src/core/thesis-settings.ts）。1.3.2 只記在電腦裡，所以比的時候讓新版也只改電腦的設定；
      寫進文件的部分由 tests/browser/thesis-settings.test.mjs 檢查。
   7. 在原始碼模式改的內容，切回來之後多一步可以復原（src/editor/history.ts）。1.3.2 沒有，比的時候關掉；由 tests/browser/source-history.test.mjs 檢查。
   8. 國際論文的版面設定，調整時才寫進文件（src/journal/document-settings.ts）。1.3.2 一打開就自動加上、改寫或補回，這裡把它的三處都關掉。 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..'), css = readFileSync(join(root, 'src/styles/01-app.css'), 'utf8');
/** 目前樣式表裡某個變數的字型順序；三種論文各有一套。 */
const stack = (name, nth = 0) => [...css.matchAll(new RegExp(`--${name}:([^;]+);`, 'g'))][nth][1];

/** 論文英文字型的 @font-face，和目前的樣式表同一份。 */
const fonts = () => readFileSync(join(root, 'src/styles/03-fonts-thesis.css'), 'utf8').split('\n').filter((line) => line.includes('EKdelta Book"')).join('\n')
  .replace(/url\(asset:([^|)]+)\|([^)]+)\)/g, (_, file, mime) => `url(data:${mime};base64,${readFileSync(join(root, 'src/assets', file)).toString('base64')})`);

export function adopt(html) {
  const swap = (from, to) => {
    if (!html.includes(from)) throw new Error('1.3.2 裡找不到要改的地方：' + from.slice(0, 80));
    html = html.replaceAll(from, () => to);
  };
  const variables = ['twthesis-font', 'twthesis-font', 'twthesis-sc-font', 'twthesis-euler-font'], seen = {};
  for (const name of variables) {
    const nth = seen[name] = (seen[name] ?? -1) + 1, old = [...html.matchAll(new RegExp(`--${name}: ?("[^;]+);`, 'g'))][nth]?.[1];
    if (!old) throw new Error(`1.3.2 裡找不到 --${name}`);
    html = html.replaceAll(old, () => stack(name, nth));    // 樣式表與偏好設定裡的同一串一起換
  }
  for (const chapter of [`font-family:"Palatino Linotype",Palatino,Georgia,serif;font-size:4.6em`, `font-family:"Palatino Linotype",Palatino,"URW Palladio L","P052",Georgia,serif;`])
    swap(chapter, chapter.replace(/font-family:[^;]+/, 'font-family:var(--twthesis-font)'));
  swap('body.twthesis-thesis #editor .mjx{font-size:.75em}', css.match(/body\.twthesis-thesis #editor \.mjx\{font-size:\.75em\}[\s\S]*?\.mjx\{display:inline-block\}/)[0] + '\nbody.twthesis-thesis #editor{text-spacing-trim:space-all}');
  swap('Georgia,"Times New Roman",serif;color:#3c3c3c', 'Georgia,"EKdelta Book","Times New Roman",serif;color:#3c3c3c');
  swap('font:700 10.5px Georgia,serif', "font:700 10.5px Georgia,'EKdelta Book',serif");
  swap("cp.style.setProperty('margin', '0', 'important');", "cp.style.setProperty('margin', '0', 'important'); if (ref.classList.contains('twthesis-cap') && rr.height < 1.6 * parseFloat(cs.lineHeight)) cp.style.setProperty('white-space', 'nowrap', 'important');");
  swap('.vpdf-page:last-child{break-after:auto;page-break-after:auto}', '.vpdf-page:last-child{break-after:auto;page-break-after:auto}html,body{display:block!important}.vpdf-page{contain:strict;height:1122px}');
  swap('if (needsCanonical) {', 'if (false) {');
  swap('if (nonEmpty && opt.ensureMissing !== false) {', 'if (false) {');
  swap("if (nonEmpty || hadManagedBlock) return syncRuntimeToDocument('block-removed');", 'if (!hadManagedBlock) return;');
  swap('<style id="appfonts-mono">', '<style id="appfonts-mono">' + fonts() + '\n');
  return html;
}

/** 關掉「整理太鬆的行」的成品。 */
export function withoutEvenLines(html) { return turnOff(html, /function evenLines\([^)]*\) \{/, 'return;', 'evenLines'); }
/** 和 1.3.2 比的成品：1.3.2 沒有的四項都關掉。 */
export const comparable = (html) => [
  [/function ratioFill\(\) \{/, 'return 1;', 'ratioFill'],
  [/function isThesisDocument\(\) \{/, 'return false;', 'isThesisDocument'],
  [/function pushSourceUndo\(\w+\) \{/, 'return;', 'pushSourceUndo'],
].reduce((all, part) => turnOff(all, ...part), withoutEvenLines(html));
function turnOff(html, where, code, name) {
  const off = html.replace(where, `$&\n    ${code}`);
  if (off === html) throw new Error(`成品裡找不到 ${name}：請和 tests/parity/intended.mjs 一起改`);
  return off;
}
