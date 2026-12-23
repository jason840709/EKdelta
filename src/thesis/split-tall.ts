import { editor } from '../core/state.ts';
import { cp191RecordPaginationStruts } from '../editor/containers/view.ts';
import { schedulePaginate } from '../layout/schedule.ts';

/* ============================================================
   CP14 病因二根修:超長文字/程式碼「行級撐條分頁」
   高於一頁的純文字區塊(長段落、長程式碼)無法整塊推移,舊版任其橫跨頁界
   → 壓到頁碼、上方留白。此處以 Range 逐字量測行盒,在「會跨過頁尾的那一行」
   之前插入一個 display:block 的空撐條(<span data-pstrut>),把該行及其後
   內容推到次頁頂,像 Word 一樣自然斷行續排。撐條為空節點,serialize 走
   blocks[](權威資料)不受影響;每輪分頁開頭統一移除並 normalize 還原。
   螢幕與 PDF(buildEditorCloneHTML 複製 live DOM)自動一致,無需另寫合成器。
   ============================================================ */
export function splitTallBlockBase(el, USABLE, STRIDE, edTop, padTop){
  /* CP106:回傳 true/false 表示本次是否真的插入了跨頁撐條(供 paginatePaper
     的填滿頁面模式判斷「切不動就退回整塊推頁」,而不是靜默維持自然跨頁)。 */
  const lines = visualLines(el);
  if (!lines) return false;
  const inserts = planLineBreaks(lines.map(line => ({
    top:line.top - edTop - padTop,
    bottom:line.bottom - edTop - padTop
  })), USABLE, STRIDE);
  if (!inserts.length) return false;
  insertStruts(inserts.filter(x => x.line > 0).map(x => ({ anchor:lines[x.line].anchor, h:x.h })));
  /* CP158：首行已放不下時，跨頁空白屬於整個語意區塊之前，而不是段落
     的第一行。將同高位移放在外層 .block，既保留當前中英文縮排偏好、
     no-indent／標題後首段等原生 CSS 契約，也讓 quote/pre/details 的外框
     從下一頁才開始；同段後續頁的 pstrut 仍維持原路徑與 CP157 裁切。 */
  if (inserts[0].line === 0){
    const add = Math.max(0, +inserts[0].h || 0);
    const base = parseFloat(getComputedStyle(el).paddingTop) || 0;
    el.style.paddingTop = (base + add) + 'px';
    el.dataset.ppush = '1';
    el.dataset.ppushPx = String((+el.dataset.ppushPx || 0) + add);
  }
  return true;
}

/** 一個視覺行：第一個字（或行內公式）的位置，以及整行墨跡的上下緣。 */
export interface VisualLine { anchor: LineAnchor; top: number; bottom: number }
export interface LineAnchor { kind: 'text' | 'before'; node: Node; offset?: number }

/** 把一段拆成視覺行；不能切或行數太少就回傳 null。只讀不寫。 */
export function visualLines(el): VisualLine[] | null {
  /* CP122:只有真正的 block 級不可切內容才拒絕。行內 .mjx／.math-error 由下方
     token walker 視為單一原子盒：可在公式所在文字行之前換頁，但絕不進入
     KaTeX 內層逐字量測，也不會把撐條插進公式 DOM。 */
  if (paperHasHardUnsplitContent(el)) return null;
  const host = paperLineSplitHost(el);
  const txtLen = (host.textContent || '').length;
  if (txtLen < 2 || txtLen > 40000) return null;     // 太短無需切、過長保護(避免逐字過慢)

  /* 依 DOM 流序收集可見 token：普通文字逐字量測；行內公式／錯誤／行內 display
     只取自己的外框並保存「插在元素之前」的 anchor。這避開 KaTeX 的 strut、
     上下標與巢狀 glyph top 差異被誤認為新行，也是本次偶發整段推頁的根修。

     將 token 聚成視覺行。不能再用舊版 top>prevTop+1：同一行的行內公式、
     上下標或不同字型本來就可能有數 px 的 top 差；改以 computed line-height
     的比例作垂直門檻，並以 x 回捲作輔助。每行記錄完整墨跡 top/bottom，
     分頁判定因此同時涵蓋比正文稍高的公式盒。 */
  const cssLineH = parseFloat(getComputedStyle(host).lineHeight) ||
                   parseFloat(getComputedStyle(el).lineHeight) || 0;
  const lineTol = Math.max(3, cssLineH * .38);
  const lines = [];
  let cur = null;
  const rng = document.createRange();
  const addToken = (kind, node, offset, rect) => {
    const center = (rect.top + rect.bottom) / 2;
    const newLine = !cur || center > cur.flowCenter + lineTol ||
      (rect.left + 2 < cur.lastLeft && rect.top > cur.top + lineTol * .45);
    if (newLine){
      cur = { anchor:{ kind, node, offset }, top:rect.top, bottom:rect.bottom, flowCenter:center, lastLeft:rect.left };
      lines.push(cur);
    } else {
      cur.top = Math.min(cur.top, rect.top);
      cur.bottom = Math.max(cur.bottom, rect.bottom);
      cur.lastLeft = rect.left;
    }
  };
  (function walk(node){
    for (const c of node.childNodes){
      if (c.nodeType === 3){
        const len = c.data.length;
        for (let o = 0; o < len; o++){
          if (c.data.charCodeAt(o) === 10) continue;
          rng.setStart(c, o); rng.setEnd(c, o + 1);
          const rs = rng.getClientRects();
          for (const r of rs){
            if (!r.width && !r.height) continue;
            addToken('text', c, o, r);
            break;
          }
        }
      } else if (c.nodeType === 1){
        if (c.matches('[data-pstrut], br')) continue;
        if (paperIsAtomicInline(c)){
          const rs = c.getClientRects();
          for (const r of rs){
            if (!r.width && !r.height) continue;
            addToken('before', c, 0, r);
            break;
          }
          continue;
        }
        if (c.getClientRects().length) walk(c);
      }
    }
  })(host);
  return lines.length < 3 ? null : lines;            // 行數太少,無從切
}

/** 哪幾行之前要換頁、各要推多少。座標以第一頁版心頂端為 0。 */
export function planLineBreaks(lines: { top: number; bottom: number }[], USABLE: number, STRIDE: number): { line: number; h: number }[] {
  const inserts = [];
  let S = 0;
  let pageIdx = Math.floor((lines[0].top + 0.5) / STRIDE);
  let usableBottom = pageIdx * STRIDE + USABLE;
  for (let i = 0; i < lines.length; i++){
    const curTop = lines[i].top + S;
    const curBot = lines[i].bottom + S;
    if (curBot > usableBottom + 0.5){                // 整個視覺行放不下 → 行前換頁
      const nextPageTop = (pageIdx + 1) * STRIDE;
      const h = nextPageTop - curTop;
      /* i=0 仍須把整段移到次頁；CP158 會把這一筆改成最外層 .block 的
         可逆 padding，而不是插進文字宿主。否則 display:block 的 pstrut 會成為
         paragraph 的第一個格式化內容，吃掉 text-indent，真正文字到新頁後便貼左。 */
      if (h > 0.5){
        inserts.push({ line:i, h });
        S += h;
      }
      pageIdx += 1;
      usableBottom = pageIdx * STRIDE + USABLE;
    }
  }
  return inserts;
}

/** 在指定位置插入撐條。反序插入，避免前面的文字節點被 split 後使後方 offset 失效。
    atomic anchor 一律插在 .mjx/.math-error 外面，保證公式 DOM、點擊索引與 KaTeX 皆不受污染。 */
export function insertStruts(inserts: { anchor: LineAnchor; h: number }[]){
  for (let k = inserts.length - 1; k >= 0; k--){
    const { anchor, h } = inserts[k];
    const strut = document.createElement('span');
    strut.dataset.pstrut = '1';
    strut.style.cssText = 'display:block;height:' + h + 'px;line-height:0;margin:0;padding:0;border:0';
    if (anchor.kind === 'before'){
      if (anchor.node && anchor.node.parentNode) anchor.node.parentNode.insertBefore(strut, anchor.node);
    } else {
      const node = anchor.node as Text;
      if (!node || !node.parentNode) continue;
      const r = document.createRange();
      r.setStart(node, Math.min(anchor.offset, node.length || 0));
      r.collapse(true);
      r.insertNode(strut);
    }
  }
}

/* Record only artifacts created by the real synchronous paginator call.
   A matching source/foreign span is not sufficient provenance. */
export function splitTallBlock(host,...args){
    const before=new Set(host?.querySelectorAll?.('span[data-pstrut]')||[]);
    try{return (splitTallBlockBase as any)(host,...args);}
    finally{cp191RecordPaginationStruts(host,before);}
  }

/* CP122:「填滿每頁」的可切割邊界。
   圖片、表格與獨立區塊公式仍是不可拆的 block；行內公式／行內公式錯誤則只是
   一個不可從內部切開的 inline 原子，不能因此把整個普通段落誤判為不可跨頁。 */
export function paperLineSplitHost(el){
  if (!el) return null;
  /* CP157：HTML parser 會把 block-level <details> 從外層 p.md-p 自動提出，
     留下一個空 p。舊版先取這個空 p，splitTallBlock() 因 txtLen=0
     放棄分頁，details 的文字和外框便一起橫跨頁縫。現在依語意優先
     取程式碼、引言與 details，其餘候選也必須真的含文字；清單與
     一般原始 HTML 最後仍安全回退到整個 block。 */
  const selectors = [
    'pre.md-pre > code', 'blockquote.md-quote > p.md-p', 'details',
    'p.md-p', 'blockquote', 'pre', 'li'
  ];
  for (const selector of selectors){
    for (const host of el.querySelectorAll(selector))
      if ((host.textContent || '').length) return host;
  }
  return el;
}
export function paperHasHardUnsplitContent(el){
  return !!(el && el.querySelector('img, .md-math-block, table.md-table'));
}
export function paperIsAtomicInline(el){
  return !!(el && el.matches && el.matches('.mjx-bd, .mjx, .math-error'));
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

window.addEventListener('resize', schedulePaginate);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedulePaginate);
editor.addEventListener('load', e => {       // 圖片載入完成 → 高度變了,重新分頁
  if (e.target && (e.target as HTMLElement).tagName === 'IMG') schedulePaginate();
}, true);
}
