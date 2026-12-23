# 參與開發

先讀[架構說明](docs/架構/README.md)：每個資料夾負責什麼、分層規則、資料怎麼存。

需要 Node.js 22.18 以上。第一次先安裝依賴：

```sh
npm ci && npm --prefix desktop ci
```

| 指令 | 做什麼 |
|---|---|
| `npm start` | 建置並開啟桌面版 |
| `npm run build` | 產出 `dist/EKdelta.html` 與 `dist/desktop/` |
| `npm run check` | 幾秒鐘的快速檢查：型別、分層 |
| `npm test` | 全部測試 |
| `npm --prefix desktop run dist:mac:arm64` | 製作 macOS 安裝檔，放在 `desktop/dist/` |

瀏覽器與桌面測試需要 Playwright 和本機 Chrome；套件不在專案裡時，用環境變數 `EKDELTA_PLAYWRIGHT` 指定位置。

## 規則

1. 只改原始碼，不直接改根目錄的 `EKdelta.html`；它是 `npm run build` 的產物，發布時才更新。
2. 測試失敗就修程式，不改測試或基準來過關。
3. 不放私人論文、本機路徑、瀏覽器設定檔、產生的 PDF 或金鑰。測試資料只用合成內容。
4. 第三方檔案的指紋記在 `src/vendor-hashes.json`，不為了通過檢查而重算；更換時一併更新 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 版本號

第一位是大改版，第二位是定稿，第三位是平常的迭代。
