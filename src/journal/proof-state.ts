/* 校樣引擎（engine-pack.js）與自動編譯（compile-queue.js）會互相詢問狀態。
   兩邊都只認得這裡，啟動時各自登記。 */
export let texProof = null;
export let interactiveCompile = null;
export function setTexProof(value) { texProof = value; return value; }
export function setInteractiveCompile(value) { interactiveCompile = value; return value; }
