import { tableEdit } from '../core/edit-state.ts';
import { blocks, editor, inPaperMode, settings } from '../core/state.ts';
import { onEdited } from '../editor/block-lifecycle.ts';
import { paragraphBindingCall, paragraphBindingMessage } from '../editor/paragraph-binding.ts';
import {
  blockElOf,
  blockIndexOf,
  paperClientPoint,
  paperPointToRaw,
  visibleToRaw,
} from '../editor/rendered-mapping.ts';
import { renderBlockHTML } from '../markdown/render.ts';
import { blockType } from '../markdown/smart-typography.ts';
import { enterTableEdit, exitTableEdit } from '../tables/exact-table.ts';
import { commitPaperEdit, leavePaperEdit, openPaperEdit } from './page-edit.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {

/* 論文模式的點擊路由:任何區塊 → 浮動編輯框;表格 → 原位逐格;空白處 → 文末新段 */
editor.addEventListener('click', e => {
  if (!inPaperMode() || settings.srcmode) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;               // 拖曳選取:只選取複製,不進編輯
  if ((e.target as HTMLElement).closest && (e.target as HTMLElement).closest('img[data-si]')) return;   // 圖片走工具列
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a.md-a');
  if (a && (e.metaKey || e.ctrlKey)) return;         // ⌘+點連結:開網址
  const point=paperClientPoint(e.clientX,e.clientY);
  const bound=point&&typeof paragraphBindingCall==='function'?paragraphBindingCall('pointToSource',point.node,point.off):null;
  if(bound&&bound.handled){
    if(bound.stale||!bound.point){paragraphBindingMessage();return;}
    exitTableEdit();openPaperEdit(bound.point.i,bound.point.off);return;
  }
  const el = blockElOf(e.target);
  if (!el){
    if (e.target === editor){                        // 版心空白 → 文末新增
      commitPaperEdit();
      blocks.push('');
      const nb = document.createElement('div');
      nb.className = 'block';
      nb.innerHTML = renderBlockHTML('');
      editor.appendChild(nb);
      onEdited();
      openPaperEdit(blocks.length - 1, 0);
    }
    return;
  }
  const i = blockIndexOf(el);
  if (blockType(blocks[i] ?? '') === 'table'){       // 表格維持原位所見即所得
    if (!(tableEdit && tableEdit.el === el)){
      const cell = (e.target as HTMLElement).closest('th,td'), row = cell?.parentElement as HTMLTableRowElement | undefined;
      const focus = row ? { r: Math.max(0, [...el.querySelectorAll('tr')].indexOf(row)), c: (cell as HTMLTableCellElement).cellIndex } : null;
      enterTableEdit(leavePaperEdit(i), focus);
    }
    return;
  }
  exitTableEdit();
  let off = null;
  const cp = point;
  if (cp && el.contains(cp.node)){
    off = paperPointToRaw(el, blocks[i] ?? '', cp.node, cp.off, e.clientX, e.clientY);
    if (off == null){
      const rr = document.createRange(); rr.selectNodeContents(el);
      try { rr.setEnd(cp.node, cp.off); off = visibleToRaw(blocks[i] ?? '', rr.toString().length); } catch(_){}
    }
  }
  openPaperEdit(i, off);
});
}
