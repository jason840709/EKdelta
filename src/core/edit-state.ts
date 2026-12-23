/* 目前開著哪一種局部編輯：表格、行內公式或文字、論文頁面的編輯框。這裡只有狀態，動作在各自的模組。 */
import { activeId, editor } from './state.ts';

/* ============================================================
   Checkpoint 5 — §5a 行內公式逐一編輯 + 浮動即時預覽(規格 §9.4)
   點擊單一公式 → 只有它變原始碼(其餘維持渲染),下方浮動框
   即時顯示渲染結果;Enter/點他處提交、Esc 取消。
   ============================================================ */
export let mathEditEl = null, mathEditInfo = null;   // {i, mi, start, end, raw, blockEl, ctx}
export let editContextEpoch = 1;
export function editContextBump(reason){editContextEpoch++;return {epoch:editContextEpoch,reason:String(reason||'')};}
export function editContextStamp(i){return {epoch:editContextEpoch,fileId:String(typeof activeId==='undefined'?'':activeId),block:Number(i)};}
export function editContextValid(info,i){
  const c=info&&info.ctx;
  return !!(c&&c.epoch===editContextEpoch&&c.fileId===String(typeof activeId==='undefined'?'':activeId)&&c.block===Number(i));
}

/* ============================================================
   Checkpoint 5 — §5b 表格所見即所得(規格 §7)
   點擊表格 → 逐格編輯模式:儲存格 contenteditable、
   浮動工具列插入/刪除行列與對齊;Tab/Enter/↑↓ 導航;Esc 完成。
   ============================================================ */
export let tableEdit = null;   // {i, el, model:{align[], rows[][]}, cell:{r,c}}

/* ---------- §8c 論文模式:覆蓋式段落編輯(CP10) ----------
   論文模式的鐵律:**版面永遠保持渲染態**。點擊段落不在原位展開原始碼
   (那必然改變高度、擠動整份分頁),而是彈出浮動編輯框:
   在框內改原始碼 → 逐字即時回寫 → 頁面上該段落以「渲染結果」即時更新,
   分頁只隨真實內容變化而動。表格仍為原位逐格編輯(本就不改版面)。 */
export let peIndex = -1;
export let peOriginal = null;
export let peContext = null;
export function paperEditContextValid(){
  return peIndex>=0&&editContextValid({ctx:peContext},peIndex)&&editor.children[peIndex]&&editor.children[peIndex].isConnected;
}

/* 定義與 HTML 區塊正在用的編輯欄位 */
export let cp162DEdit=null;

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setMathEditEl(value) { mathEditEl = value; return value; }
export function setMathEditInfo(value) { mathEditInfo = value; return value; }
export function setPeContext(value) { peContext = value; return value; }
export function setPeIndex(value) { peIndex = value; return value; }
export function setPeOriginal(value) { peOriginal = value; return value; }
export function setTableEdit(value) { tableEdit = value; return value; }
export function setCp162DEdit(value) { cp162DEdit = value; return value; }
