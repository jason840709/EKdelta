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
   8. 國際論文的版面設定，調整時才寫進文件（src/journal/document-settings.ts）。1.3.2 一打開就自動加上、改寫或補回，這裡把它的三處都關掉。
   9. 游標剛好貼在粗體等標記旁邊時開啟局部編輯框，不把整段變成原始碼（src/editor/inline-text-edit.ts）；字全部刪光的段落不會多一個空行。
      選取文字之後的刪除、取代 1.3.2 大多是錯的，對照時不比，由 tests/browser/selection.test.mjs 檢查。
  10. 復原一次只退一步：連續快速的修改各自記錄，復原之後的新輸入另外算；在段落最後按 Delete 會把下一段的原文一起接上來。
      這幾項由 tests/browser/edits/ 檢查。
  11. 離開原始碼模式時游標停在空白行，不再往上跳半個螢幕；全部取代之後關閉尋找列，不再跳到文件開頭（tests/browser/huge-document.test.mjs）。
  12. 程式碼與公式的圍欄那一行，換行不能刪；剛換文件、游標還在整份開頭時，Enter、Backspace、Delete 改的是第一段（tests/browser/delete-edges.test.mjs）。
  13. 清單裡縮排四格以上（或 Tab）的「- 項目」是下一層的項目，各自成一段；1.3.2 會把連續幾行接成一塊，畫成「- 乙 - 丙」一行文字
      （src/markdown/block-split.ts、tests/browser/nested-lists.test.mjs）。
  14. 在粗體、連結等中間按 Enter 分段，兩半的標記各自成對（src/markdown/format/cut.ts 的 splitMarks）。
  15. 點進去沒有改的不佔復原步驟，也不讓重做失效（src/editor/history.ts、tests/browser/undo-steps.test.mjs）。
  16. 復原、重做之後，游標回到改動的地方，並打開那裡的編輯框；1.3.2 會停在文件開頭或清單第一項。對照時復原後先收起編輯再比，
      游標由 tests/browser/edit-places.test.mjs 與 random-typing.mjs 檢查。 */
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
  swap('    for (const t of top){\n      /* CP37:token 可見文字的 0/尾端', `    for (const t of top){
      if (caretNode === t.el.parentNode){ const at = Array.prototype.indexOf.call(caretNode.childNodes, t.el); if (caretOffset === at){ next = t; break; } if (caretOffset === at + 1){ prev = t; continue; } }
      /* CP37:token 可見文字的 0/尾端`);
  swap('function pushUndo(){\n  undoStack.push(snapshot());', `function pushUndo(){
  const snap = snapshot(); if (losslessSyncTimer && !composing && !settings.srcmode && txnEnabled()) losslessSyncActiveText(snap.md, 'before-undo-mark'); expireRedo(snap.md); dropUnchanged(snap.md); undoStack.push(snap);`);
  swap('function pushUndo(){', `let settledMd = null;
function dropUnchanged(md){ while (undoStack.length && undoStack[undoStack.length - 1].md === md){ undoStack.pop(); txnMarks.pop(); } tbUpdateHistory(); }
let travelling = false;
function expireRedo(md){ if (travelling || !redoStack.length || settledMd === md) return; redoStack.length = 0; txnRedo.length = 0; tbUpdateHistory(); }
function pushUndo(){`);
  swap("  if (typeof txnMark === 'function') txnMark();     /* CP100b:交易檢查點與快照堆疊平行 */", '  txnMark(redoStack.length > 0);');
  swap('  redoStack.length = 0; undoArmed = false;\n  if (typeof tbUpdateHistory', '  undoArmed = false;\n  if (typeof tbUpdateHistory');
  swap('  undoStack = []; redoStack = [];', '  undoStack = []; redoStack = []; undoArmed = true;');
  swap('function txnMark(){', 'function txnMark(keepRedo){');
  swap('  txnRedo.length = 0;              /* 對齊 pushUndo 清 redoStack */', '  if (!keepRedo) txnRedo.length = 0;');
  swap('  if (!skipDirty) markDirty();\n  clearTimeout(uiTimer);', '  if (!skipDirty){ markDirty(); if (redoStack.length) expireRedo(serialize()); }\n  clearTimeout(uiTimer);');
  swap('  redoStack.push(snapshot());\n', '  redoStack.push(now); travelling = true;\n');
  swap("typeof txnPerformUndo === 'function' && txnPerformUndo(snapU))){\n    applySnapshot(snapU);                        /* CP100b:交易路徑不可用 → 快照 fallback */\n    if (typeof txnOnSnapshotFallback === 'function') txnOnSnapshotFallback();\n  }", "txnPerformUndo(snapU))){\n    applySnapshot(snapU); txnOnSnapshotFallback();\n  }\n  travelling = false; settledMd = serialize();");
  swap("  undoStack.push(snapshot());\n  const snapR", '  undoStack.push(now); travelling = true;\n  const snapR');
  swap("    applySnapshot(snapR);\n    if (typeof txnOnSnapshotFallback === 'function') txnOnSnapshotFallback();\n  }", '    applySnapshot(snapR); txnOnSnapshotFallback();\n  }\n  travelling = false; settledMd = serialize();');
  swap("  if (!undoStack.length){ toast('沒有可復原的步驟'); return; }", "  const now = snapshot(); expireRedo(now.md); dropUnchanged(now.md);\n  if (!undoStack.length){ toast('沒有可復原的步驟'); return; } undoArmed = true;");
  swap("  if (!redoStack.length){ toast('沒有可重做的步驟'); return; }", "  const now = snapshot(); expireRedo(now.md); dropUnchanged(now.md);\n  if (!redoStack.length){ toast('沒有可重做的步驟'); return; } undoArmed = true;");
  swap("  if (e.key === 'Backspace'){ if (handleBackspace()) e.preventDefault(); return; }", `  if ((e.key === 'Backspace' || e.key === 'Delete') && activeIndex >= 0 && getSelection().isCollapsed){ const el = editor.children[activeIndex], raw = getRawText(el), type = blockType(raw), at = caretOffsetIn(el) - (e.key === 'Backspace' ? 1 : 0); if ((type === 'code' || type === 'math') && /^\\s*(?:\`{3}|~{3}|\\$\\$)/.test(raw) && raw[at] === '\\n' && (at === raw.indexOf('\\n') || at === raw.lastIndexOf('\\n'))){ e.preventDefault(); return; } }
  if (e.key === 'Backspace'){ if (handleBackspace()) e.preventDefault(); return; }
  if (e.key === 'Delete' && activeIndex >= 0 && getSelection().isCollapsed){ const i = activeIndex, el = editor.children[i]; if (i+1 >= blocks.length || !el.contains(getSelection().anchorNode)) return; const raw = getRawText(el); if (caretOffsetIn(el) !== raw.length) return; e.preventDefault(); if (raw && blocks[i+1] && [raw, blocks[i+1]].some(t => t.includes('\\n') || ['table','math','code','hr'].includes(blockType(t)))) return; pushUndo(); blocks[i] = raw + blocks[i+1]; removeBlockAt(i+1); activate(i,raw.length); onEdited(); return; }`);
  swap('const r=srcRangeRectAt(sel.focusNode,sel.focusOffset),sr=scroller.getBoundingClientRect();if(!r)return false;', 'const at=srcRangeRectAt(sel.focusNode,sel.focusOffset),r=at&&(at.width||at.height||at.top||at.left)?at:blockElOf(sel.focusNode)?.getBoundingClientRect(),sr=scroller.getBoundingClientRect();if(!r)return false;');
  swap("  fhApply();\n  editor.focus();", "  fhApply();\n  editor.focus({ preventScroll: activeIndex < 0 && !mathEditEl });");
  swap('  if (composing || e.keyCode === 229) return;\n  const meta = e.metaKey || e.ctrlKey;\n', `  if (composing || e.keyCode === 229) return;
  const meta = e.metaKey || e.ctrlKey;
  { const s = getSelection(); if (!meta && ['Enter','Backspace','Delete','Tab'].includes(e.key) && s.isCollapsed && s.anchorNode === editor && activeIndex < 0 && !mathEditEl && !tableEdit && !settings.srcmode && !inPaperMode()){ const el = editor.children[Math.min(s.anchorOffset, editor.children.length - 1)]; if (el) s.collapse(el, 0); const held = suppressSel; suppressSel = 0; onSelectionChange(); suppressSel += held; } }
`);
  swap('function splitToBlocks(md){\n', `const LIST_ITEM=/^[ \\t]*(?:[-+*]|\\d+[.)])[ \\t]/;
function passBlock(st,block){
  if(!block.trim()){st.blank=true;return;}
  if(/^(?:  | ?\\t)/.test(block)){st.blank=false;return;}
  if(LIST_ITEM.test(block))st.list=true;else if(st.list)st.list=!st.blank&&!block.includes('\\n')&&!/^ ?[#>\`~|<$\\\\=:]/.test(block);
  st.blank=false;
}
function splitToBlocks(md){
  const st={list:false,blank:false};
`);
  swap('function handleEnter(shift){', `function splitMarks(raw, from, to){
  let a = from, b = to, close = '', open = '';
  if (!raw.includes('\\n')) for (const r of [...inlineFormatRanges(raw).ranges].sort((x, y) => x.start - y.start || y.end - x.end)) {   // 由外而內
    if (r.protected || !r.openText || !r.closeText) continue;
    if (from > r.start && from <= r.innerStart) a = Math.min(a, r.start); else if (from >= r.innerEnd && from < r.end) a = Math.max(a, r.end); else if (from > r.innerStart && from < r.innerEnd) close = r.closeText + close;
    if (to > r.start && to <= r.innerStart) b = Math.min(b, r.start); else if (to >= r.innerEnd && to < r.end) b = Math.max(b, r.end); else if (to > r.innerStart && to < r.innerEnd) open += r.openText;
  }
  return [raw.slice(0, a) + close, open + raw.slice(b)];
}
function handleEnter(shift){`);
  swap('let a = src.slice(0, off), b = src.slice(off);', 'let [a, b] = splitMarks(src, off, off);');
  swap('const head = part.content.slice(0, contentPos), tail = part.content.slice(contentPos);', 'const [head, tail] = splitMarks(part.content, contentPos, contentPos);');
  swap(',head=content.slice(0,pos),tail=content.slice(pos),prefix=st.raw.slice(0,line.start);', ',[head,tail]=splitMarks(content,pos,pos),prefix=st.raw.slice(0,line.start);');
  swap('const currentContent=st.raw.slice(line.start),head=currentContent.slice(0,pos),tail=currentContent.slice(pos);', 'const currentContent=st.raw.slice(line.start),[head,tail]=splitMarks(currentContent,pos,pos);');
  const nested = 'const nested=/^[ \\t]*(?:[-+*]|\\d+[.)])[ \\t][^\\n]*$/.test(raw);';
  swap("  if(INDENTED_CODE_OPEN_RE.test(first))return 'code';", "  " + nested + "\n  if(!nested&&INDENTED_CODE_OPEN_RE.test(first))return 'code';");
  swap("  if(INDENTED_CODE_OPEN_RE.test(raw))return 'code';\n", "  if(!nested&&INDENTED_CODE_OPEN_RE.test(raw))return 'code';\n");
  swap(" if(typeof cp162MatchIndentedCode==='function'&&cp162MatchIndentedCode(raw))return 'code';", " " + nested + "if(typeof cp162MatchIndentedCode==='function'&&!nested&&cp162MatchIndentedCode(raw))return 'code';");
  swap("  if(n.type==='paragraph')return n.lines.length>1;\n", "  if(n.type==='paragraph')return n.lines.length>1;\n  if(n.type==='indented_code')return n.lines.length===1&&/^[ \\t]*(?:[-+*]|\\d+[.)])[ \\t][^\\n]*$/.test(n.lines[0].record.raw);\n");
  swap('    if(INDENTED_CODE_OPEN_RE.test(lines[i])){\n      const buf=[lines[i]];let j=i+1;', "    if(i)passBlock(st,out[out.length-1]);\n    if(INDENTED_CODE_OPEN_RE.test(lines[i])){\n      if(st.list&&LIST_ITEM.test(lines[i])){out.push(lines[i]);continue;}\n      const more=l=>INDENTED_CODE_PREFIX_RE.test(l)&&!(st.list&&LIST_ITEM.test(l));\n      const buf=[lines[i]];let j=i+1;");
  swap('if(INDENTED_CODE_PREFIX_RE.test(lines[j])){buf.push(lines[j]);j++;continue;}\n        if(/^\\s*$/.test(lines[j])){\n          let k=j+1;while(k<lines.length&&/^\\s*$/.test(lines[k]))k++;\n          if(k<lines.length&&INDENTED_CODE_PREFIX_RE.test(lines[k]))', 'if(more(lines[j])){buf.push(lines[j]);j++;continue;}\n        if(/^\\s*$/.test(lines[j])){\n          let k=j+1;while(k<lines.length&&/^\\s*$/.test(lines[k]))k++;\n          if(k<lines.length&&more(lines[k]))');
  swap('function getRawText(el){', "function getRawText(el){ if (el.childNodes.length === 1 && el.firstChild.nodeName === 'BR') return '';");
  swap('if (needsCanonical) {', 'if (false) {');
  swap('if (nonEmpty && opt.ensureMissing !== false) {', 'if (false) {');
  swap("if (nonEmpty || hadManagedBlock) return syncRuntimeToDocument('block-removed');", 'if (!hadManagedBlock) return;');
  swap('<style id="appfonts-mono">', '<style id="appfonts-mono">' + fonts() + '\n');
  return html;
}

/** 關掉「整理太鬆的行」的成品。 */
export function withoutEvenLines(html) { return turnOff(html, /function evenLines\([^)]*\) \{/, 'return;', 'evenLines'); }
/** 和 1.3.2 比的成品：1.3.2 沒有的五項都關掉。 */
export const comparable = (html) => [
  [/function ratioFill\(\) \{/, 'return 1;', 'ratioFill'],
  [/function isThesisDocument\(\) \{/, 'return false;', 'isThesisDocument'],
  [/function pushSourceUndo\(\w+\) \{/, 'return;', 'pushSourceUndo'],
  [/function showLastLine\(\w+\) \{/, 'return;', 'showLastLine'],   // 段落以換行結尾時，多顯示最後那一行空行
].reduce((all, part) => turnOff(all, ...part), hollowEarly(withoutEvenLines(html)));
/** 超大文件才會拿掉遠處的內容（src/editor/hollow.ts）。對照用的文件沒有那麼長，所以把門檻調低，但每一段照樣量準，才能和 1.3.2 逐項比。 */
const hollowEarly = (html) => [['var HUGE_BLOCKS = 4e3;', 'var HUGE_BLOCKS = 1e3;'], ['var WINDOW = 1e3;', 'var WINDOW = 1e9;']].reduce((all, [from, to]) => { if (all.includes(to)) return all; if (all.split(from).length !== 2) throw new Error(`成品裡找不到 ${from}`); return all.replace(from, to); }, html);
function turnOff(html, where, code, name) {
  const off = html.replace(where, `$&\n    ${code}`);
  if (off === html) throw new Error(`成品裡找不到 ${name}：請和 tests/parity/intended.mjs 一起改`);
  return off;
}
