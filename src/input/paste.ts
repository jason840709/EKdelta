import { caretOffsetIn, setCaret } from '../core/caret.ts';
import { mathEditEl, mathEditInfo, tableEdit } from '../core/edit-state.ts';
import { activeIndex, blocks, editor } from '../core/state.ts';
import { getRawText } from '../document/current-text.ts';
import { activeClassFor } from '../editor/activation.ts';
import { activate, deactivate, insertBlockAfter, insertBlocksAfter, onEdited, rerender } from '../editor/block-lifecycle.ts';
import { deleteMulti, multiBlockSelection } from '../editor/cross-block.ts';
import { pushUndo, pushUndoSoft } from '../editor/history.ts';
import { ilArmUndo } from '../editor/inline-text-edit.ts';
import { showMathPreview } from '../editor/math-preview.ts';
import { blockElOf, blockIndexOf } from '../editor/rendered-mapping.ts';
import { handleImageFiles } from '../images/insert.ts';
import { listStateAt, splitToBlocks } from '../markdown/block-split.ts';
import { htmlInlineToMd, htmlToMd, htmlUnescape, restorePasteCodeTokens } from '../markdown/paste-html.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { buildTableRaw, sheetTextToModel } from '../markdown/table-syntax.ts';
import { enterTableEdit, syncTableFromDOM } from '../tables/exact-table.ts';
import { hiddenInitialCaret, openAtCaret } from './input.ts';
import { placeAtCaret } from './image-place.ts';
import { keepFences } from './keyboard.ts';
import { clearTableSelection, replaceSelection, selectionInTable } from './selection-edit.ts';

/* ============ CP81:智慧貼上 v2 — HTML 表格 → 表格模型 ============ */
/* 網頁/郵件/Word 複製的表格(text/html 含 <table>、text/plain 非 TSV/CSV)→ 解析首個
   <table> 為 CP49 表格模型 { align, rows },交 buildTableRaw 序列化。零依賴字串掃描
   (不用 DOMParser,同 htmlToMd 先例)— 供 t42 離線抽測。
   讓位規則(回 null=退回既有純文字路徑):非恰一張表(>1 含巢狀)、表外剝標籤後有
   實質文字(剪貼簿不是「一張表」就不整表轉換,避免丟內容)、列<2 或欄<2、>2MB(同 htmlToMd)。
   儲存格=行內格式保留為 MD 記號(CP82 v3:htmlInlineToMd 共用轉換 — 粗/斜/碼/刪/連結/圖),
   其餘標籤剝除、<br>→空白、空白壓單、實體反跳脫;| 字面存模型,
   buildTableRaw 寫出時自跳脫(CP49 保真契約)。colspan 以空儲存格補位(夾 50);
   rowspan 不展開(MD 表格無此語意,短列由欄數補齊吸收)。對齊:首列 align 屬性 / style text-align。
   文件化限制:未閉合 <td>(規格允許、但瀏覽器剪貼簿為 DOM 序列化必閉合)會併吃下一格。 */
export function htmlTableToModel(html){
  let s = String(html || '');
  if (s.length > 2000000) return null;
  const fs = s.indexOf('<!--StartFragment-->'), fe = s.indexOf('<!--EndFragment-->');
  if (fs >= 0 && fe > fs) s = s.slice(fs + 20, fe);
  else { const bm = s.match(/<body[^>]*>([^]*?)<\/body>/i); if (bm) s = bm[1]; }
  s = s.replace(/<!--[^]*?-->/g, '').replace(/<(script|style|title)[^>]*>[^]*?<\/\1>/gi, '');
  if ((s.match(/<table[\s>]/gi) || []).length !== 1) return null;
  const tm = s.match(/<table[^>]*>([^]*?)<\/table>/i);
  if (!tm) return null;
  const outside = (s.slice(0, tm.index) + s.slice(tm.index + tm[0].length)).replace(/<[^>]+>/g, '');
  if (htmlUnescape(outside).trim()) return null;
  const rows = [], align = [];
  const trRe = /<tr[^>]*>([^]*?)<\/tr>/gi;
  let trm;
  while ((trm = trRe.exec(tm[1]))){
    const cells = [];
    const cRe = /<(th|td)([^>]*)>([^]*?)<\/\1>/gi;
    let cm;
    while ((cm = cRe.exec(trm[1]))){
      /* CP82 v3:行內格式保留為 MD 記號 — 先 htmlInlineToMd 轉(粗/斜/碼/刪/連結/圖),
         再剝殘標籤(span/p 等包裝)、再實體反跳脫、壓空白;| 字面存模型由 buildTableRaw
         跳脫(契約同 v2)。連結 URL 實體於轉換內已解,外層 unescape 對 & 冪等=文件化邊角。 */
      const codeSpans=[];
      const t=restorePasteCodeTokens(htmlUnescape(htmlInlineToMd(cm[3].replace(/<br\s*\/?>/gi,' '),codeSpans).replace(/<[^>]+>/g,''))
        .replace(/\s+/g,' ').trim(),codeSpans);
      if (!rows.length){
        const am = cm[2].match(/(?:^|\s)align\s*=\s*["']?(left|center|right)/i)
                || cm[2].match(/text-align\s*:\s*(left|center|right)/i);
        align.push(am ? am[1].toLowerCase() : '');
      }
      cells.push(t);
      const sp = cm[2].match(/(?:^|\s)colspan\s*=\s*["']?(\d+)/i);
      const n = sp ? Math.min(parseInt(sp[1], 10) || 1, 50) : 1;
      for (let k = 1; k < n; k++){ cells.push(''); if (!rows.length) align.push(''); }
    }
    if (cells.length) rows.push(cells);
  }
  if (rows.length < 2) return null;
  const nc = Math.max(...rows.map(r => r.length));
  if (nc < 2) return null;
  const fix = r => { const x = r.slice(0, nc); while (x.length < nc) x.push(''); return x; };
  const al = align.slice(0, nc); while (al.length < nc) al.push('');
  return { align: al, rows: rows.map(fix) };
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
editor.addEventListener('paste', e => {
  e.preventDefault();
  if (hiddenInitialCaret()) return;
  if (getSelection()?.anchorNode === editor) openAtCaret(getSelection());
  /* 剪貼簿圖片(截圖 / 複製的圖片)→ 存檔並插入連結(CP6) */
  const imgItems = [...((e.clipboardData || {}).items || [])]
    .filter(it => it.kind === 'file' && /^image\//.test(it.type));
  if (imgItems.length){
    handleImageFiles(imgItems.map(it => it.getAsFile()).filter(Boolean), '貼上的圖片', placeAtCaret());
    return;
  }
  const text = (e.clipboardData || window.clipboardData).getData('text/plain');
  if (!text) return;
  if (!mathEditEl && selectionInTable()) return;
  const emptied = replaceSelection('', { raw:true });   // 選取的字先從原稿拿掉，接著就是在游標處貼上
  if (mathEditEl){                                   // 公式/樣式編輯:貼上壓成單行純文字
    ilArmUndo();                                     /* T8 v1.1:execCommand 未必觸發 beforeinput */
    document.execCommand('insertText', false, text.replace(/\s*\n+\s*/g, ' '));
    if (mathEditInfo && mathEditInfo.isMath) showMathPreview(mathEditEl, mathEditEl.textContent);
    return;
  }
  if (tableEdit){                                    // 表格儲存格:貼上純文字(換行轉空白)
    pushUndoSoft(); clearTableSelection();
    document.execCommand('insertText', false, text.replace(/\s*\n+\s*/g, ' '));
    syncTableFromDOM();
    onEdited();
    return;
  }
  /* CP74:智慧貼上 — 剪貼簿含 HTML 且轉換有結構增益才採用;
     含 <table> 一律讓位(既有純文字/TSV 表格路徑更優,CP50);公式/表格儲存格分支已在上方早退。 */
  let mdText = null, htmlSheet = null;
  {
    const html = (e.clipboardData || window.clipboardData).getData('text/html');
    if (html && !/<table[\s>]/i.test(html)){
      const conv = htmlToMd(html);
      if (conv && conv !== text) mdText = conv;
    }
    /* CP81:含 <table> → 試 HTML 表解析(採用與否於下方 TSV/CSV 判定後決定 —
       試算表 text/plain 為 TSV,既有 CP50 路徑優先;此為網頁/郵件/Word 表格後備)。 */
    else if (html) htmlSheet = htmlTableToModel(html);
  }
  if (!emptied) pushUndo();
  const multi = multiBlockSelection();
  if (multi) deleteMulti(multi);
  else if (!getSelection().isCollapsed){ keepFences(); if (!getSelection().isCollapsed) document.execCommand('delete'); }
  if (activeIndex < 0){
    const el = blockElOf(getSelection().anchorNode);
    if (el) activate(blockIndexOf(el), null); else return;
  }
  const el = editor.children[activeIndex];
  const off = caretOffsetIn(el);
  const src = getRawText(el);
  const bt = blockType(src);
  const isCode = bt === 'code' || bt === 'table' || bt === 'math';
  const ptext = (mdText && !isCode) ? mdText : text;   /* CP74:碼/表/數學塊內永遠純文字 */
  /* CP50:試算表/CSV 貼上 → 轉 Markdown 表格並進入表格編輯(指南 §7.1)。
     僅一般區塊;程式碼/表格/數學內維持原樣。順序:先 deactivate(false) 離開
     原始碼態(不回讀),再改 blocks 補渲染 — 避開 deactivate(true) 的 DOM 回讀時序。 */
  let sheet = (!isCode && text.includes('\n')) ? sheetTextToModel(text) : null;
  if (!sheet && htmlSheet && !isCode) sheet = htmlSheet;   /* CP81:讓位序 TSV → HTML 表 → 純文字 */
  if (sheet){
    const tblRaw = buildTableRaw(sheet);
    const head = src.slice(0, off), tail = src.slice(off);
    const headT = head.trim(), tailT = tail.trim();
    const i = activeIndex;
    deactivate(false);
    let ti;
    if (!headT){ blocks[i] = tblRaw; ti = i; if (tailT) insertBlockAfter(i, tail); }
    else { blocks[i] = head; ti = i + 1; insertBlockAfter(i, tblRaw); if (tailT) insertBlockAfter(ti, tail); }
    rerender(i);
    onEdited();
    enterTableEdit(ti, { r: 0, c: 0 }, true); // 貼上前已記錄復原點，進入首格是同一個動作。
    return;
  }
  if (!ptext.includes('\n') || isCode){
    const next = src.slice(0, off) + ptext + src.slice(off);
    blocks[activeIndex] = next; el.textContent = next;
    el.className = activeClassFor(next);
    setCaret(el, off + ptext.length);
  } else {                                     // 多行貼上 → 切成多個區塊
    const head = src.slice(0, off), tail = src.slice(off);
    const parts = splitToBlocks(ptext, listStateAt(blocks, activeIndex + (src.slice(0, off).trim() ? 1 : 0)));   // 貼進清單裡，縮排的項目才認得出來
    const i = activeIndex;
    /* CP51:先 deactivate(false) 再寫 blocks。舊序「blocks[i]=… 後 deactivate(true)」
       會被 commit 的 getRawText 以殘留 DOM(仍是整段原文)覆寫 → 首段貼文遺失、
       tail 重複(空段落貼多段則首段消失)。CP32 已在 handleEnter 修過同族,
       此為漏網同型;handleBackspace 合併路徑為正確範例。 */
    deactivate(false);
    blocks[i] = head + parts[0];
    const at = i + parts.length - 1;
    insertBlocksAfter(i, parts.slice(1));
    blocks[at] += tail;
    rerender(i); rerender(at);
    activate(at, blocks[at].length - tail.length);
  }
  onEdited();
});
}
