# 架構說明

給要改 EKdelta 的人和 AI。先讀這一頁就能動手。

## 七層，只能用下面的

和 VS Code 的做法相同：畫面程式分層，上層可以用下層，下層不知道上層存在。桌面外殼是另一個程序，只負責視窗與檔案。

```text
desktop/      Electron 外殼：視窗、選單、關窗前存檔、LaTeX 引擎檔案
   │ 透過 ekdeta:// 供應畫面，並呼叫 window.__EKDETA_SHELL__（desktop/src/bridge.js）
   ▼
7 組裝        app  compat                      ← src/main.ts 從這裡啟動
6 主視窗      ui
5 功能        commands  math-input  input  export  pdf  journal  documents
4 編輯器      editor  tables  images  source  thesis
3 畫面底座    layout  widgets
2 引擎        markdown  document  storage
1 基礎        core
```

同一層裡的資料夾也有先後：左邊的不能用右邊的。`npm run check` 會檢查三件事，違反任何一件就失敗：

1. **不能往上依賴。**
2. **檔案之間不能互相繞圈。**
3. **不能從 `window.__某某__` 讀別的模組。** 要用就 `import`。

這三項目前都是 0，請保持是 0。

## 下層需要上層做事時

例如存檔失敗要讓狀態列變色，但 `storage` 不該認識 `ui`。做法是下層寫好「我需要什麼」，上層提供實作：

| 介面 | 誰會呼叫 | 內容 |
|---|---|---|
| `core/services/workbench.ts` | 主視窗以下各層 | 狀態列、選單、側邊欄、尋找、主題 |
| `core/services/editing.ts` | 編輯器內部 | 段落、公式、表格、論文頁面四種編輯方式互相收尾 |
| `core/services/journal.ts` | 存檔、切檔、主題 | 是不是國際論文模式、這份稿子的期刊設定 |
| `markdown/engine.ts` | Markdown 引擎內部 | 段落裡有行內文字、清單裡又有段落的遞迴 |

前兩個與最後一個由 `app/wiring.ts` 在啟動時接上，那是唯一同時認得兩邊的檔案。`journal.ts` 由 `journal/kernel.ts` 自己登記。

新增介面項目之前先想：能不能把要用的東西搬到較低的層？多數情況可以。

## 每個資料夾

| 層 | 資料夾 | 負責 | 從哪裡看起 |
|---|---|---|---|
| 1 | `core` | 共用狀態、設定規則、中英文字、介面 | `state.ts`、`edit-state.ts` |
| 2 | `markdown` | 解析並畫成 HTML；`containers/` 是清單與引言的巢狀結構，`revtex/` 是期刊專用區塊 | `block-render.ts`、`render.ts` |
| 2 | `document` | 文件原文：無損保存、交易紀錄 | `lossless-core.ts`、`current-text.ts` |
| 2 | `storage` | 存檔、讀檔 | `document-store.ts`、`workspace.ts` |
| 3 | `layout` | 論文紙張大小、縮放、何時重新分頁 | `geometry.ts`、`schedule.ts` |
| 3 | `widgets` | 對話視窗 | `modal.ts` |
| 4 | `editor` | 掛載文件、游標、段落編輯、復原、長文件加速 | `mount.ts`、`block-lifecycle.ts`、`offscreen.ts` |
| 4 | `tables`、`images`、`source` | 表格編輯、圖片、原始碼模式 | |
| 4 | `thesis` | 臺灣論文：分頁、目錄、頁碼、點頁面修改 | `paginate.ts`、`page-edit.ts` |
| 5 | `commands` | 選單與快捷鍵背後的動作 | `paragraph-commands.ts` |
| 5 | `input`、`math-input` | 鍵盤、貼上、拖放；公式面板 | `keyboard.ts`、`paste.ts` |
| 5 | `export`、`pdf` | 匯出 HTML、TeX；臺灣論文與一般文件的 PDF | `tex.ts`、`vector.ts` |
| 5 | `journal` | 國際論文：解析 → LaTeX → 編譯 → PDF，以及投稿打包 | `parser.ts`、`emit.ts`、`engine.ts` |
| 5 | `documents` | 開檔、切檔、關檔、內建文件、連結資料夾 | `files.ts` |
| 6 | `ui` | 選單列、側邊欄、工具列、偏好設定、主題 | `menus.ts`、`command-registry.ts` |
| 7 | `app` | 啟動流程、接上介面 | `startup.ts`、`wiring.ts` |
| 7 | `compat` | 1.3.2 的全域名稱，只給嵌入的網頁、桌面外殼和測試用 | |
| – | `vendor` | KaTeX、MathLive、PDF.js 原檔，不可修改（建置時核對指紋） | |

樣式在 `src/styles/`，字型在 `src/assets/fonts/`，建置時組進成品。

## 其他規則

1. **不能在執行時替換別人的函式。** 現在看到的 `inlineMDBase`、`inlineMDLayer1`…`inlineMD` 是同一件事由內到外的各層，每層直接呼叫前一層。要改行為就改對應那一層。
2. **改別的模組的變數，要呼叫它的 `setXxx()`。** 搜尋 `setBlocks(` 就知道誰會改 `blocks`。
3. **載入時要做的事放在 `init()`。** 新增 `init()` 要在 `src/main.ts` 排好順序。
4. **全部用 TypeScript。** 只用可以直接刪掉的型別寫法（`tsconfig.json` 會檢查）。
5. **原文不能被偷改。** 沒有編輯的地方，空白、換行形式、BOM 都要原樣保留。
6. **錯誤不能吞掉。** 存檔失敗一定要讓使用者看到。
7. **機器名稱不改**：`ekdeta`、`ekdetaDB`、`ekdeta-data.json`、`ekdeta://`。改了使用者會找不到舊文件。

## 存檔

`storage/document-store.ts` 是主要的一份：IndexedDB 資料庫 `ekdeta-workspace`，每份文件一筆，
一次存檔是一個交易，只寫有改動的文件。寫入確認後才顯示「已儲存」。

工作區總字數在 150 萬以內時，同時寫一份 1.3.2 的格式到 `localStorage['ekdeta']`，讓舊版和嵌入的網頁讀得到。
啟動時取較新的一份；1.3.2 存的資料沒有時間欄位，靠指紋判斷有沒有又被舊版改過。

## 論文為什麼到處都一樣

同一份論文，在每台電腦、每個瀏覽器都要排出同樣的行與頁，畫面看到的就是印出來的。會讓它不同的原因只有四個，各在一個地方處理：

| 原因 | 做法 | 位置 |
|---|---|---|
| 電腦裡的英文字型不同 | 論文的英文固定用內嵌字型，約 0.2 MB；字型到齊後重排，列印前確認已載入。中文用電腦裡的楷體，不內嵌：每個字都是一個字寬，不影響換行 | `layout/thesis-fonts.ts`、`tools/fonts/` |
| 瀏覽器把行高取整到螢幕像素 | 論文先用 CSS zoom 補到固定的精細度（兩倍），再縮回來。量到的數字寫進樣式或列印文件之前要經過 `exact()` | `layout/pixel-ratio.ts` |
| 分配表格欄寬的算法不同（Safari） | 用看不見的小表格量一次；和預期不同才由程式寫定欄寬 | `thesis/table-fit.ts` 的 `settleColumns` |
| 瀏覽器自己加粗中文時加寬（Safari 27 每字多 1/36） | 用現在的字型量一次，把多出來的扣掉 | `layout/even-lines.ts` 的 `narrowBold` |
| 會影響換行的 CSS 預設值，將來可能改變 | 全部寫明 | `styles/01-app.css`，搜尋 `text-autospace` |
| 列印時重新換行 | 列印文件的位置與大小全部寫死；長文件先移近再量，避免座標失真 | `pdf/page-clone.ts` |

**量一次、算一次、寫一次，不看結果回頭調。** 「看畫面、調一點、再看」會讓畫面抖動，停下來也不一定對（國際論文模式早期試過）。所以：
只量瀏覽器的行為（取整刻度、粗體寬度、欄寬算法），用看不見的固定樣本，不量使用者的文件；不用瀏覽器名稱判斷，下一版改了，量到的數字就跟著變。
`test:browser` 的 even-lines 會盯著排好的畫面一秒半，有任何變動就失敗，並模擬瀏覽器改掉換行的預設值。桌面版自帶固定版本的瀏覽器核心，不受影響。

臺灣論文的版型、字級、字型、縮排與跨頁寫在文件的 `twthesis-settings` 區塊：讀取與文字格式在 `core/thesis-settings.ts`，寫入在 `thesis/document-layout.ts`，畫面在分頁前由 `ui/theme.ts` 的 `syncThesisLayout` 換上。新增會影響換行或換頁的設定時，也要放進這個區塊，同一份檔案才會處處一樣。國際論文的對應區塊是 `revtex-settings`（`journal/document-settings.ts`）。兩邊同一條規則：打開、切換模式只讀不寫，使用者調整設定時才寫進文件。

中文行的鬆緊由 `layout/even-lines.ts` 處理，只動被撐開超過 0.045 個字的行；行數不變，所以不影響換頁。

標準是當年真正交給學校的 PDF（`test:golden`）。刻意和 1.3.2 不同的地方只有 `tests/parity/intended.mjs` 列的那幾項，對照測試會先把它們套到 1.3.2 上再比。

還不一致的：中文字的樣子（各電腦的楷體略有不同）；頁碼用 Georgia、中山封面的英文用 Times New Roman，Linux 沒有這兩種字型；Firefox 沒有驗證過。

## 效能的關鍵

快的原則只有一個：**沒變的不重做，看不到的晚點做。** 結果必須和整份重做相同，下表最後一欄是負責證明這件事的測試。

| 位置 | 做法 | 測試 |
|---|---|---|
| `editor/offscreen.ts` | 400 段以上的一般文件，只排畫面附近。遠處的段落記住自己的高度與前後間距，用 `content-visibility` 暫停，位置和全部排版時完全相同 | `test:view`、`test:browser`（offscreen-exact、long-document） |
| `editor/hollow.ts` | 4000 段（約二十萬字）以上：遠處段落的內容先拿掉，只留外框和 HTML 文字，捲到附近再原樣放回；尺寸也只量畫面前後 1000 段，更遠的用估計值。100 萬字的最高記憶體 744 → 371 MB，300 萬字 1574 → 662 MB | huge-document、`test:memory`；對照測試把門檻調低後照樣逐項比 |
| `editor/undo-text.ts` | 每一步復原只存改到的那一小塊，其餘和前一步共用。100 萬字改 120 次多用 5 MB（以前 235 MB） | `test:unit`（undo-text）、`test:operations` |
| `editor/block-height.ts` | 剛開檔、還沒排過的段落先估高度，空檔再量準。程式要跳到某一段一律用 `reveal()`，它會先量完再捲 | 同上 |
| `source/mirror.ts` | 原始碼模式的著色層與行號，只重做文字或狀態不同的行；4000 行以上只替畫面前後 150 行上色，捲到再補。100 萬字打一個字 1034 → 148 毫秒 | `test:source` |
| `document/lossless-core.ts` | 改一段只重新解析碰到的節點；節點記相對位置，其餘整個沿用 | `test:unit` |
| `document/block-list.ts` | 全文切段只重切改動附近，切點對上舊的就沿用後面 | `test:unit` |
| `markdown/reference-pass.ts` | 記住哪幾段有參照定義，改了只重看那幾段 | `test:unit` |
| `markdown/canonical-html.ts` | 認出「交給瀏覽器解析再寫回也不會變」的片段，跳過這一趟 | `test:parity` |
| `ui/word-count.ts` | 字數分組計算，記號沒有跨出那一組才各自相加 | `test:unit` |
| `thesis/flow-plan.ts` | 分頁先用量好的數字推算，一次寫入，再重新量測驗證；對不上就退回逐段重排（`flow.ts` 的 `liveFlow`） | `test:thesis` |
| `layout/layout-memo.ts` | 論文模式，確定不影響版面的編輯不重排 | `test:thesis` |
| `layout/ruler.ts` | 用瀏覽器排版的最小單位（1/64 像素）量段落，沒有捨入誤差 | `test:thesis`、offscreen-exact |
| `pdf/vector.ts` | 每頁只看落在該頁的段落，等真正的完成訊號，不逐頁等一格畫面 | `test:print` |

幾個容易踩到的地方：

- **樣式比程式慢。** 30 萬字的文件，一條寫錯的選擇器就會讓每次增刪一段都重算全文樣式。`::selection`、`::highlight` 只寫在最外層靠繼承；「相鄰的兩個 `.block`」這類選擇器放進只在需要時啟用的樣式表（`src/styles/14-thesis-caption-gap.css`）。
- **先全部讀，再全部寫。** 讀一次位置、改一次樣式、再讀一次，瀏覽器就要重排一次。
- **不要在馬上要丟掉的畫面上量東西。** 整份重新掛載時用 `deferViewZoomSync` 把量測延到最後。
- **複製編輯區的段落到別的文件之前，先呼叫 `resumeAll()`。** 遠處段落帶著固定高度，切到論文模式後還留在上面；複製出去就會生效，把文字裁掉（`test:print` 的長筆記）。
- **游標移動的通知比下一個按鍵晚到。** 頁面忙的時候，點一下馬上打字、按 Backspace 或開始組字，程式還以為在編輯原來的地方。`editor/activation.ts` 的 `routePendingCaret` 在每個按鍵之前先補上，新的按鍵處理不必自己再判斷（`test:browser` 的 quick-keys）。
- **每個快取都要寫明鍵和失效條件。** 寧可少快，不可錯一次。
- **換掉段落內容的程式，不必管它有沒有暫停。** `offscreen.ts` 監看得到，會當場恢復它。例外是同一個動作裡馬上要用到位置的：先呼叫 `wake()`、`wakeForCaret()` 或改用 `reveal()`。
- **會改變整份版面的設定（字級、主題、字型），包在 `reflow()` 裡改。** 改完停在哪裡由瀏覽器決定，它要看得到上方每一段改變前後的真實高度。

- **超大文件的遠處段落沒有內容。** 外框一直都在，`editor.children[i]` 永遠是第 i 段，但 `textContent`、`querySelector` 可能是空的。要讀某一段的內容，先呼叫 `wake(el)`（恢復排版）或 `content(el)`（只放回內容）；要統計、搜尋、複製，從 `blocks` 算，不要從畫面算。會逐段查看畫面的功能（論文、期刊、列印）進去之前會全部放回。
- **樣式不要看隔壁段落的內容。** `.block:has(+.block>…)` 這種規則，隔壁沒有內容時就變了。目前只有引言有，所以引言不拿掉；要新增就把那一種也加進 `hollow.ts` 的 `WHOLE`。
- **從長字串切出來的一小段會讓整份留在記憶體裡。** 要長期保存的（復原紀錄、快取），先用 `detached()`。

改完用 `npm run bench` 和改之前的成品交替量。只看單一數字會被電腦當下的負載騙。

## 選取與輸入

沒有在編輯的段落是排好的樣子，不能讓瀏覽器直接改：它改的是畫面，原稿不知道，下一次重畫就蓋掉。所以：

- **打字、刪除、Enter、組字、貼上、剪下都先經過 `input/selection-edit.ts`。** `replaceSelection()` 把選取範圍換算回原稿、從原稿改掉，再把編輯位置放好；換算在 `editor/selection-source.ts`，粗體等標記怎麼保持成對在 `markdown/format/cut.ts`。新增會改內容的動作時，接到這個入口，不要自己 `deleteContents()` 或 `execCommand`。
- **要插入一整串原稿（圖片）** 先呼叫 `rawAtCaret()` 或 `rawAtPoint(x, y)`，把那一段換成原始碼的樣子再插入。同一次拖放只能換算一次位置，段落變成原始碼之後字會移動。
- **編輯框的最前面，和前一個粗體的最後面，在瀏覽器眼中是同一個位置。** `guardStart()` 在輸入之前墊一個看不見的字把兩者分開，輸入完成就拿掉；`getRawText` 不會看到它。
- **畫面上的位置換算成原稿的位置，用 `paperPointToRaw()`。** 數看得到的字會被註腳、上下標、公式、語言標籤弄錯。
- **從一段的中間切開，用 `splitMarks()`；刪除標記旁邊的字，用 `shownNeighbour()`。** 都在 `markdown/format/cut.ts`，粗體等標記會保持成對。
- **編輯框裡的字還沒寫回 `blocks`，但已經是使用者的修改。** 每次輸入都要呼叫 `onEdited()`，狀態列、自動存檔、離開警告才會知道；存檔用 `serialize()` 讀得到編輯框。開另一個編輯框之前先 `commitMathEdit()`，表格先 `exitTableEdit()`：段落一增減，記著的段號就過期了。`tests/browser/no-lost-text.test.mjs` 把每種段落兩兩試過。
- **復原記的不只文字，還有游標在哪。** 打開編輯框之後呼叫 `markUndoPlace()` 補上位置。復原會讓清單、引言登記的位置過期，`applySnapshot` 最後用 `paragraphView.renew()` 更新。
- **關掉論文的浮動框可能把一段拆成好幾段。** 先算好的段號要經過 `leavePaperEdit(i)` 換算。
- **進入編輯就呼叫 `pushUndo()`，不必先知道會不會改。** 沒有改的那一步會在下一次記錄或復原時丟掉，重做也要等內容真的改了才失效（`editor/history.ts`）。新增會改內容的動作時，改完要呼叫 `onEdited()`。
- **縮排四格以上的「- 項目」，在清單裡是下一層，不在清單裡是程式碼。** 切段時由 `document` 傳進前面的清單狀態（`block-split.ts` 的 `listStateAt`）；只重切一部分時，接回舊段落之前要核對狀態相同。單看一段分不出來，要問 `markdownNestedItem()`。
- 對照的標準是「選到什麼就改什麼」，不是 1.3.2。`tests/browser/selection.test.mjs` 把每種段落 × 選取方式 × 動作都試過，`tests/browser/edits/` 是個別回報過的錯誤。

## 測試

| 指令 | 內容 |
|---|---|
| `npm run check` | 型別與分層，幾秒 |
| `npm run test:unit` | 引擎層不開瀏覽器單獨執行，不到一秒 |
| `npm run test:legacy` | 1.3.2 的 33 組測試。它們從編號腳本剪程式碼來跑，`run.mjs` 依名稱找到現在的程式、去掉型別後還原成那個樣子，測試本身沒有放寬 |
| `npm run test:parity` | 317 份合成文件，新版和基準逐字比對畫面、論文分頁、LaTeX、匯出檔 |
| `npm run test:operations` | 新版和基準做同一串隨機操作（打字、復原、貼上、表格、原始碼、換檔…），每一步比對原文、畫面、游標與位置，定期逐像素比畫面。失敗會印出種子，`-- --seed N` 可重現 |
| `npm run test:thesis` | 論文分頁：每一種內容、版型與操作逐步和基準比對座標、切開的位置、頁碼、目錄、續頁表頭與列印文件，定期清掉重排再比；一分鐘約一千個版面。平常的內容退回逐段重量也算失敗。`--full` 加上兩三百頁與各種螢幕倍率 |
| `npm run test:ratio` | 同一份合成論文在 1、1.1、1.25、1.5、1.8、3 倍螢幕上，每一段與列印文件的每個數字都要和 2 倍相同；最後故意關掉補償，確認真的抓得到差別 |
| `npm run test:safari` | 用 Safari 的核心排同一份論文，換行與換頁要和 Chrome 相同（只能在裝了 Xcode 工具的 Mac 上跑） |
| `npm run test:golden` | 用真正交出去的論文逐頁比對當年的 PDF。稿件是私人的，不在版本庫裡，找不到就跳過 |
| `npm run test:print` | 走真正的列印指令，把要印的整份文件攔下來和基準逐字比對（各種版型、縮放、圖片、長表格、公式），再真的印成 PDF 比一次；一併比對提示、診斷報告、列印結束與失敗後的畫面，以及匯出的 HTML／LaTeX／Markdown／備份 |
| `npm run test:view` | 長文件用真的滑鼠、鍵盤、滾輪做同樣的動作（縮放、改字級與寬度、圖片慢慢載入、在遠處的清單裡打字、跨畫面選取…），每一站的捲動位置、游標、段落位置與畫面都要和基準相同 |
| `npm run test:memory` | 打開 100 萬字用多少記憶體，超過上限就失敗（只能在 Mac 上量）；`node tests/bench/memory.mjs --chars 30,100,300` 量不同長度 |
| `npm run bench` | 全功能速度，`node tests/bench/run.mjs 舊=甲.html 新=乙.html` 交替量兩版 |
| `npm run test:source` | 原始碼模式做隨機修改，逐一比對每行文字、每個著色範圍、每格行號 |
| `npm run test:browser` | 真的 Chrome：存檔、大檔、遠處段落的位置、論文版面、點完馬上按鍵 |
| `npm run test:typing` | 隨機點擊、打字、選取、刪除、復原、換檔 45 秒，每一步核對：沒刪字的動作一個字都不能少，寫「已儲存」就真的存了，畫面和原稿相同，全部復原回到最初。失敗會印出種子，`node tests/browser/random-typing.mjs 1 --seed N` 重跑 |
| `npm run test:desktop` | 真的 Electron：啟動、關窗存檔、升級。設定 `EKDELTA_ENGINE` 會加測期刊編譯 |

搬動或改名檔案不必改 `tests/legacy/`；只有同名的私有函式搬家時，要更新 `original-order.json` 的 `home`。

刻意改變輸出時，對照測試會失敗。確認每一項差異都是要的，再執行
`npm run test:parity -- --accept` 把現在的成品存成新基準。

## 還沒還的舊帳

依影響排序，處理一項就更新這裡。

1. **段落很多時，瀏覽器每畫一格都要走過全部段落。** 100 萬字（約兩萬段）打一個字到畫面更新約 70 毫秒，其中大半是這個固定成本。要再快得把段落分組，會動到 `editor.children[i]` 就是第 i 段的約定，牽涉很廣。
2. **原始碼模式還是整份排版。** 輸入框和著色層各排一次，100 萬字多佔約 350 MB，300 萬字約 1 GB。著色層可以比照 `hollow.ts` 只留畫面附近的行，輸入框本身沒辦法。
3. **型別檢查還是寬鬆模式。** `tsconfig.json` 的 `strict` 是 `false`，另有約 70 處 `as any`。`core` 的共用狀態與介面已有正式型別，其餘改到哪裡補到哪裡。
4. **`document/` 仍會讀編輯區的畫面。** `current-text.ts`、`lossless-bridge.ts` 從 DOM 取回還沒提交的輸入。「是不是論文模式」也記在頁面的 class 上。
5. **國際論文內部用名稱找模組。** `journal/` 的檔案透過 `kernel.ts` 的 `need('emit')` 取用彼此，分層檢查看不到這種關係。
6. **`markdown/containers/` 的函式多半以 `cp162` 開頭。** 名稱來自舊檢查點編號，改到哪裡就順手改成看得懂的名字。
7. **臺灣論文的 PDF 走瀏覽器列印。** 桌面版可改用 Electron 的 `printToPDF`，不必分批。
8. **英文論文用瀏覽器的自動斷字。** 有沒有斷字字典會影響換行，換瀏覽器核心可能差一頁。
9. **國際論文需要另外安裝 236 MB 引擎。** 有裝 TeX Live 的電腦可以直接呼叫，快很多。
