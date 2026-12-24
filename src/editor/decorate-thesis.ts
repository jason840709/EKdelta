/* 標記臺灣論文的附錄與不佔版面的段落。
   每次分頁都會重算一遍，但只寫入有變的地方：先全部拿掉再加回去，會讓瀏覽器以為整份都改過。 */
import { blocks, editor } from '../core/state.ts';
import { twthesisRawBlockIsZeroInk } from '../layout/geometry.ts';
import { outline } from '../layout/outline.ts';
import { contentForAll, huge } from './hollow.ts';

const FIRST = 'twthesis-heading-first';
const VISIBLE = 'img,table,figure,pre,.md-math-block,.twthesis-titlepage,.twthesis-titlebackpage,.twthesis2-approvalpage';

/** 藏起或還原一段；理由分成「封面之前的空段」與「只有註解」。 */
function conceal(el: HTMLElement, lead: boolean, zeroInk: boolean): void {
  const { twthesisLeadHidden, twthesisZeroInk } = el.dataset;
  if (!lead && !zeroInk && !twthesisLeadHidden && !twthesisZeroInk) return;
  if (!lead && !zeroInk) el.style.display = '';
  if (twthesisLeadHidden === '1') delete el.dataset.twthesisLeadHidden;
  if (twthesisZeroInk === '1') delete el.dataset.twthesisZeroInk;
  if (lead) el.dataset.twthesisLeadHidden = '1';   // 標記每次重貼，屬性的先後才固定；樣式只在有變時寫
  if (zeroInk) el.dataset.twthesisZeroInk = '1';
  if ((lead || zeroInk) && el.style.display !== 'none') el.style.display = 'none';
}

/* CP17:附錄分界標記後的所有區塊標記 .twthesis-app(供字母章號計數與目錄)。冪等、便宜。 */
export function decorateTwThesis(){
  contentForAll();
  const entries = huge() ? [] : outline();   // 一般模式的超大文件：遠處沒有內容可看，標題後第一段的標記也只有論文用得到
  /* CP160:標題後第一個非空普通段落只依 Markdown 結構標記，A4 換頁不參與。
     空白／純註解 block 可略過；若先遇到圖片、表格、引言等其他內容，便結束
     本次章節起首判斷。class 只屬 renderer，serialize() 仍完全讀取 blocks。 */
  const first = new Set<Element>();
  let twthesisHeadingPending = false;
  for (const { el, heading, paragraph } of entries){
    if (heading){ twthesisHeadingPending = true; continue; }
    if (!twthesisHeadingPending) continue;
    const semanticEmpty = !el.textContent.trim() &&
      !el.querySelector('img,table,figure,pre,blockquote,details,.md-math-block,.twthesis-titlepage,.twthesis-titlebackpage,.twthesis2-approvalpage');
    if (semanticEmpty) continue;
    if (paragraph) first.add(paragraph);
    twthesisHeadingPending = false;
  }
  editor.querySelectorAll('p.md-p.' + FIRST).forEach(p => {
    if (first.has(p) && p.classList[p.classList.length - 1] === FIRST) first.delete(p);
    else p.classList.remove(FIRST);
  });
  first.forEach(p => p.classList.add(FIRST));

  if (!document.body.classList.contains('twthesis-thesis')){
    editor.querySelectorAll<HTMLElement>('[data-twthesis-lead-hidden="1"],[data-twthesis-zero-ink="1"]').forEach(el => conceal(el, false, false));
    editor.querySelectorAll('.block.twthesis-app').forEach(el => el.classList.remove('twthesis-app'));
    return;
  }
  /* Markdown 註解與其後空白行可能先於封面形成空 block；它們不應把制式封面整頁下推。 */
  const tpBlock = editor.querySelector('.twthesis-titlepage')?.closest('.block');
  let leading = !!tpBlock, inApp = false;
  entries.forEach(({ el, appendix }, i) => {
    if (leading && (el === tpBlock || !!el.textContent.trim() || !!el.querySelector(VISIBLE))) leading = false;
    conceal(el, leading, twthesisRawBlockIsZeroInk(blocks[i]));
    if (appendix) inApp = true;
    if (el.classList.contains('twthesis-app') !== inApp) el.classList.toggle('twthesis-app', inApp);
  });
}
