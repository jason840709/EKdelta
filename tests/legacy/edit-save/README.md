# 普通 Markdown：跨格式選取和表格存回

## 最新驗證

`A**bc**B` 選取 Ab 打 xy，重開是 `xy**c**B`；普通表格在 C 後加反引號，重開仍分成兩格。正式修正：e50e5d9、733b68e、1bf0b61。以下為 Linux 本組實測，非獨立驗收。

| 副本 | 實跑內容 | 結果 |
|---|---|---|
| 本組起始 fb67d79 加上述正式修正 | 快慢直接切換／另加復原重做，含實際 .md 下載 | 46/46、46/46 |
| 同一副本 | 原快打 core／extra／probes | 10/10、6/6、6/6 |
| 合併其他組至 1bf0b61 的程式 | 表格讀寫／相鄰格窮舉／原 REVTeX 輸出 | 66/66、16,368/16,368、335/335 |
| 同一合併副本，外置模組的相容建置 | 原快打 core／extra／probes 及下列復原重做抽驗 | 10/10、6/6、6/6、14/14 |
| 同一合併副本，Electron 33.4.11 實際離屏載入出廠頁 | 跨粗體 xy 及表格反引號，原始碼、儲存、重載 | 2/2，三處測試替身見下節 |

合併副本以 bbe304e 套入此組最終 02、06，確認與 1bf0b61 的程式檔一致；抽驗 `edit --history --cases bold reverse tick next-code prev-code two-codes slash-tick`。本組起始副本加修正的 HTML SHA-256 `14693b9ab3867acdaa9a980fa045579cb2214e2307b54499b2dda82e3e7cd14a`；合併副本相容 HTML `988b29cc63ab3bd355bb8941c05deb34a81fc880b67d2388bcca0ddd84a2eb9f`、出廠 app.html `e852d5fd171a83222081aef1036f338c0ee100a8a5e86e944b0446193e5881a2`。這些是指定回歸，不代表整套 `tools/check.sh`、其他平台或正式桌面入口無替身啟動都已過。

## 重現

在倉庫根目錄，依 [行內掃描器](../../src/markdown/inline/README.md) 安裝鎖版工具並執行 `python3 build.py`。Linux 離線環境依 [快打回歸](../fast-input/README.md) 備妥瀏覽器、Playwright 和 libseccomp，設 `EKDELTA_CHROMIUM` 為已核對的 headless shell 絕對路徑。以下用獨立測試副本、全新 HOME 和 TMPDIR；不讀舊設定，不以假的 DOM input 代替打字。

```sh
set -eu
export HOME="$(mktemp -d)"
export TMPDIR="$HOME" XDG_RUNTIME_DIR="$HOME" XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/.cache"
H=EKdelta_v1.3.2.html
node tests/edit-save/tables.cjs
edit() { python3 -I tests/fast-input/offline.py python3 -I tests/edit-save/regression.py "$H" "$EKDELTA_CHROMIUM" "$@"; }
edit --cases bold tick  # 最小重現
edit
edit --history
for suite in core extra probes; do
    python3 -I tests/fast-input/run.py "$H" "$suite"
done
```

每案開新儲存區，從「檔案 → 開啟 Markdown」匯入合成稿，以實際滑鼠和鍵盤事件驗證。先核對選取方向，逐鍵觀察可信 input，再比對 Ctrl+/ 原始碼、Ctrl+S 存檔、Ctrl+Shift+S 匯出的 .md 位元組及重載內容。表格重進逐格編輯核對兩欄，再存、下載、重新匯入並檢查。`--history` 在切原始碼前另作 Ctrl+Z、Ctrl+Shift+Z（表格先 Esc 完成）。Linux：Python Playwright 1.62.0，Chromium 156.0.8078.79（shell SHA-256 `b1e32173f639e0eee91aae2fef4c370c623e3a26a7c9ba68a20349657ff41933`）。

### 原桌面入口補驗（非原生視窗驗收）

在桌面依賴另已備妥的隔離副本執行。Electron 33.4.11，Chromium 130.0.6723.191；本次共讀已核對官方 Linux x64 ZIP 解開的程式（ZIP SHA-256 `212d431c7c916292311c797cd91f84467c5abd6e6983cf24b162efff64cee8a9`）。`electron.cjs` 僅供此離線測試，不加入桌面發行檔。雲端原生視窗受限，因此測試主程序固定單例檢查成功、首次引導選擇先開始、原 BrowserWindow 開 offscreen。使用原 `npm start`、選單橋接與檔案挑選器，CDP 點擊、按鍵，核對可信事件、原始碼、存檔及 reload。未在真實視窗或實體鍵盤上測試。

```sh
set -eu
root="$PWD"
for c in bold table; do (
    export EKDELTA_EDIT_CASE="$c" HOME="$(mktemp -d)"
    export TMPDIR="$HOME" XDG_RUNTIME_DIR="$HOME" XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/.cache"
    export EKDELTA_USER_DATA="$HOME/user" NO_AT_BRIDGE=1 LANG=C.UTF-8 LANGUAGE=zh_TW
    export npm_config_offline=true npm_config_audit=false npm_config_update_notifier=false
    unset DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY
    export NODE_OPTIONS="--require=\"$root/tests/edit-save/electron.cjs\""
    cd desktop
    python3 -I "$root/tests/fast-input/offline.py" timeout -k 3 24 npm start -- \
        --lang=zh-TW --force-device-scale-factor=1 --disable-gpu --disable-background-networking \
        --disable-component-update --disable-sync --disable-extensions --ozone-platform=headless \
        --headless --ozone-override-screen-size=1680,1024 --disable-gtk-ime --disable-features=UseGtkSystemTheme
); done
```

## 修前

主幹 fb67d79（程式同 0add614），建置 SHA-256 `4d0699ca249485c710ad5c1eb9845a57c694b775c39855cb71a437a631a7c546`。既有 probes 0/6；新測試 `--speed fast` 3/14，僅 slash、pipe、empty 過；`--speed paced --cases bold reverse tail whole tick` 0/5，皆退出 1。

- 執03-01（舊錯 16）：對下表點 C、End、打一次反引號，輸入後模型原本正確，切原始碼、下載及重開末行卻變成 ``C`| D``。06.js 普通表格掃描誤把孤立反引號當行內碼開頭，重讀欄數不合而改整列。另有緊湊欄位尾反斜線、反斜線接直線、行內碼及連續空白失敗。

```text
| A | B |
| --- | --- |
| C | D |
```

- 執03-02（舊錯 19）：`A**bc**B` 在 A 前起選兩個可見字，打 xy，應為 `xy**c**B`。本次快打下載原稿未改，慢打下載 `A**byc**B`；同樣有選到 Ab。反向、斜體、粗斜體、後半與整個標記也未存對。

## 執03-02（舊錯 19）修後

02.js 於 beforeinput 記錄有效選區，沿用 03.js 的原文位置換算與格式範圍。等同一份稿、同一區塊的原生 input 才保留未選字的成對標記，接回原本段內輸入。沒有以假的 input 代替按鍵。補驗時另抓到兩個問題：

- 舊的 400 ms 計時器偶爾把同一串的第二鍵當新一步，首次復原留在 `xB`（初測 11/12）。新快照先取消前一個計時器。
- 選到詞邊後可能只剩 `** c**` 或 `**b **`（擴測 8/12）；現在讓空白留在標記外側，以免剩餘文字失去格式。

同一副本加本修正，建置 SHA-256 `8b585728a58d0b0f8610f608aa2268fd31411db4e6ea47162f953779b9c7afba`。修前原 14 案另加 5 案。新回歸以 `--cases between at-style cjk space-start space-end bold reverse italic both tail whole` 驗快慢兩速，直接切換 22/22，另加 `--history` 22/22。既有 core 10/10、extra 6/6、probes 4/6（跨格式全通過，兩個表格案例仍失敗）。驗的是同一普通單行段落、一側或兩側有格式的可見選字、插入英文字；不涵蓋跨段、任意組字法、公式／連結、貼上或臺灣論文。

## 執03-01（舊錯 16）欄位重讀

另執行 `node tests/edit-save/tables.cjs`。直接載入原讀寫函式，以有空白、無空白、無外框三種列型各測 22 組，含反斜線連打一到六次再打直線、孤立與成對反引號、數學、空值；核對第一次存回、第二次重存、欄界及兩個讀回值。e50e5d9 修表格前 28/66（退出 1），例如孤立反引號第一輪的列仍正確，讀取卻只有一欄，第二次寫入即變形。

## 執03-01（舊錯 16）第一組修後

- 02.js 以共用行內掃描器找**成對且等長**的行內碼區段，行內碼與數學區段內的直線可以免跳脫。共用 `scanTableRow` 同時計算值和欄界。06.js 普通表格改用同一組結果；輸出時分清數學、程式碼及文字，依下一個字元是否為分隔線來跳脫反斜線。
- 僅改 02.js 的初次試驗可保留單一反引號，連打行內碼仍變形，原 66 組只過 28。兩端共用後一度 65/66，剩下無外框列清空首格後，空白和唯一分隔線被當成外框。現保留第一個空格位；相對地，直接以直線起頭的短列仍照原規則處理。這是列函式的測試，不表示完整文件裡四格縮排一定會被判為表格。
- 執03-03（舊錯 16）：連空白原本被 Chromium 寫成 U+00A0，普通逐格編輯改以 pre-wrap 保存。Esc 或復原後瀏覽器延後報告空的區塊選區，會意外重開表格、清除重做；現在忽略這種非儲存格落點。另慢打行內碼一度只復原到一半（9/10），改由連續打字停頓 400 ms 分組，不再從開啟表格計時。
- 02、06 合測建置 SHA-256 `38f32e2fe426bc4eeffa75ba28d31997c58206228403f0bc16d12e6347a1ac33`。原 66/66；原入口 `--cases tick slash compact pipe slash-pipe code spaces empty` 快慢直接 16/16、另加 `--history` 16/16。此處的空白指內文連空白與清空儲存格，首尾空白仍是 Markdown 儲存格的排版間距。
- 接著擴測：鄰格本身有行內碼時，剛打第一個孤立反引號可能錯配到鄰格，不能只看兩個欄位數是否仍相同。

### 執03-04（舊錯 16）：相鄰格交互影響

再用 `--speed fast --cases next-code prev-code two-codes slash-tick tick spaces` 驗每鍵模型、重存、重載及把實際下載檔再從選單匯入。733b68e 的 02、06 配本組起始副本 2/6。相鄰兩欄的反引號會意外配成跨欄行內碼，有時欄數剛好仍為二，值已經串錯。另有的只是跳脫預期不同，不全是鄰格已毀損。加強的四組涵蓋右／左鄰格自有含直線的行內碼、兩格都有行內碼、反斜線接反引號，保留首尾段落、對齊、欄間距及下一列。

`tables.cjs` 原 66 組保留，另窮舉四字元（a、直線、反斜線、反引號）長度 1–5 字串、左右欄、兩種間距及三種鄰格，合計 16,368。初版保護後原 66/66，擴測 15,984/16,368；例如左欄既有孤立反引號，右欄新輸入成對反引號，仍可能與左欄誤配。

### 相鄰格修正

有同列其他反引號時，先保護不成對的反引號。若鄰格本來就有孤立字元，先前的配對仍可能吃到新輸入的行內碼；因此將新列重讀一次，與原先要存的各欄比較，若不符只對本次修改格的反引號及直線再跳脫。未編輯欄及其空白不重建。原 66/66、擴測 16,368/16,368；新原入口直接切換 46/46（含 11 種跨格式、12 種表格，各快、慢一次）。以上限於明確列型及上述字元，不推論任意殘缺表格、含任意數學語法、結構增刪與拒存後復原都通過。
