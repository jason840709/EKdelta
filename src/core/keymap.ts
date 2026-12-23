/* 快捷鍵對照表。這裡只有表格與按鍵的寫法；指令由 ui/command-registry.js 填入。 */
/* ---------- §8 Command Registry 與快捷鍵(規格 §4.3、§30) ---------- */
/* 每個指令有穩定 ID;選單、快捷鍵、快捷鍵一覽視窗共用同一張表。
   sig 格式:[M meta][C ctrl(限 mac)][A alt][S shift] + '-' + e.code。
   Windows/Linux 的 Ctrl 視為 meta(effMeta),因此 Ctrl+B 等同 ⌘B。 */
export let isMac;
export const KEYMAP = {};

export function eventSig(e){
  const effMeta = e.metaKey || (!isMac && e.ctrlKey);
  const ctrl = isMac && e.ctrlKey && !e.metaKey;
  return (effMeta ? 'M' : '') + (ctrl ? 'C' : '') + (e.altKey ? 'A' : '') +
         (e.shiftKey ? 'S' : '') + '-' + e.code;
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setIsMac(value) { isMac = value; return value; }
