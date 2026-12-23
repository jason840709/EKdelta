/* 已選的圖片資料夾與圖片網址快取。 */
/* ----- 圖片貼上 / 拖放(Checkpoint 6) -----
   沿用一般編輯器操作:貼上剪貼簿圖片或拖入圖片檔 → 自動存檔並插入 Markdown 連結。
   儲存位置依偏好設定:獨立圖片資料夾 → 儲存資料夾的子資料夾(預設 image/)
   → 內嵌 base64(未連結任何資料夾時的備援)。 */
export let imgDirHandle = null;   // 偏好設定中「另外指定的圖片資料夾」

/* ----- 圖片解析:相對路徑 → 已連結資料夾(§6) -----
   瀏覽器安全模型不允許網頁任意讀本機檔;若已「連結儲存資料夾」,
   圖片載入失敗時自動在該資料夾內依相對路徑尋找並以 ObjectURL 顯示。 */
export const imgURLCache = new Map();

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setImgDirHandle(value) { imgDirHandle = value; return value; }
