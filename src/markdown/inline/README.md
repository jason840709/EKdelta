# 行內語法掃描器

解析反引號、行內數學、HTML、跳脫、連結和圖片，供編輯器、表格與國際論文共用。只做計算，不碰畫面。
輸入字串與策略，輸出每個語法的位置（UTF-16，含頭不含尾）與巢狀關係。

- `scanner.ts`：演算法。`inlineSyntax.scan()` 工作量超過上限時會整段當成文字，不會卡住。
- `types.ts`：選項與結果的型別。
- `entities.ts`：HTML5 具名字元表。
- `legacy.mts`：安裝 1.3.2 的全域名稱 `EKInlineSyntax`。
