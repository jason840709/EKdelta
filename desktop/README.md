# EKdelta 桌面外殼

Electron 外殼，只管視窗、選單、關窗前存檔和 LaTeX 引擎。畫面程式在上層的 `src/`，建置到 `dist/desktop/`，打包時放進 App。

| 檔案 | 負責 |
|---|---|
| `src/main.js` | 視窗、關窗流程、各項指令 |
| `src/protocol.js` | `ekdeta://`：供應內附畫面與引擎檔案 |
| `src/bridge.js` | 注入頁面，讀出選單、執行指令、存檔 |
| `src/menu.js` | 把頁面的選單變成原生選單 |
| `src/store.js` | 使用者資料夾裡的設定與引擎 |
| `src/profile.js` | 決定使用者資料夾；沿用舊名稱的資料夾，不搬資料 |
| `src/journal.js`、`src/journal-preload.js` | Linux 內附的 Tectonic 編譯（其他平台用引擎包） |

## 使用者的資料在哪裡

macOS 是 `~/Library/Application Support/` 底下的 EKdelta、Ekdeta 或 Typora HTML（依序找已存在的那一個）。
文件存在其中的瀏覽器資料庫，更新或移除 App 都不會動到。

## 打包

```sh
npm --prefix .. ci && npm ci
npm run dist:mac:arm64     # macOS（Apple 晶片）
npm run dist -- --win      # Windows，請在 Windows 上執行
```

打包完用成品再測一次；開發時的 Electron 沒問題，不代表包好的 App 沒問題：

```sh
EKDELTA_APP="$PWD/dist/mac-arm64/EKdelta Desktop.app/Contents/MacOS/EKdelta Desktop" npm --prefix .. run test:desktop
```

不要用 `electronDist` 指到已解開的 Electron。electron-builder 複製時會漏掉空的 `*.lproj` 資料夾，
macOS 就當成 App 只有英文，選單和介面都變英文。

也可以雙擊 `release-tools/製作 macOS 安裝包.command`。目前沒有 Apple 開發者簽章，
在別人的 Mac 上第一次開啟會被擋，要到「系統設定 → 隱私權與安全性」允許。

## 測試用的環境變數

- `EKDELTA_USER_DATA`：改用指定的資料夾，不碰平常的資料
- `EKDELTA_HIDDEN=1`：不顯示視窗
