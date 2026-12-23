/* 把選取範圍組回原始 Markdown。 */
import { blocks } from '../core/state.ts';

/* CP47(T12):渲染態複製的 Markdown 保真。原況:GitHub/論文模式選取渲染文字複製,
   剪貼簿只有「可見文字」— 粗體星號/引註/連結/中段的程式碼圍欄全數遺失。
   新法:copy 攔截,端點經 renderedPointToRaw 換算 raw 位移(端點落在 token 上
   → 擴至整個 token,與 ⌘B 選取語意一致),中段區塊取整段 raw,以換行拼裝寫入
   剪貼簿 text/plain。守門(交回原生行為):原始碼模式/編輯宿主(顯示即 raw)/
   pe-text/端點落在多行區塊(code/math 的可見↔raw 非線性)/任何換算失敗。 */
export function assembleRawCopy(iS, offS, iE, offE){
  if (iS === iE) return offS <= offE ? (blocks[iS] ?? '').slice(offS, offE) : null;
  const parts = [(blocks[iS] ?? '').slice(offS)];
  for (let k = iS + 1; k < iE; k++) parts.push(blocks[k] ?? '');
  parts.push((blocks[iE] ?? '').slice(0, offE));
  return parts.join('\n');
}
