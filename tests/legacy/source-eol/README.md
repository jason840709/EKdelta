# 執09｜原始碼模式的混合換行與異檔復原

**兩個問題分開判定。** 原號 14 的同檔刪字，在實鍵測試能只刪一個 x 並逐位元組復原。另列甲級的異檔復原，8259762 只能保稿拒寫，a8c023f 能攔快捷鍵，但直接原生命令仍會把前一份的字帶到新文件。4bdaf83 加上換檔隔離後，下面兩組都未再出現異檔字元。原號 1、2 只驗下列組合。

## 重現

Linux 乾淨副本，使用 [快打測試指定的工具與沙盒](../fast-input/README.md)，Chromium Headless Shell 156.0.8078.79、Python Playwright 1.62.0。先建私有空白 HOME、TMPDIR，設定 EKDELTA_CHROMIUM 為已核對的二進位路徑，依根鎖檔備齊兩個建置工具。以下從倉庫根目錄執行，只用合成稿。測試不更動應用程式的事件處理器、檔案讀取或下載流程。

```bash
python3 build.py
python3 build.py --check
node tests/source-eol/guards.cjs
run() { python3 -I tests/fast-input/offline.py python3 -I "$1" EKdelta_v1.3.2.html "$EKDELTA_CHROMIUM" "${@:2}"; }
run tests/source-eol/keys.py --single
run tests/source-eol/keys.py
run tests/source-eol/keys.py --extra
run tests/source-eol/keys.py --cross-file
run crates/core/parity/source_keys.py
python3 -I tests/fast-input/run.py EKdelta_v1.3.2.html core
python3 -I tests/fast-input/run.py EKdelta_v1.3.2.html extra
node tests/lossless-prefix/regression.cjs
node tests/parser_boundary_checks.cjs
node tests/raw_preservation_checks.cjs
node tests/pending_source_checks.cjs
```

## 原號 14：先出錯的地方

在 62bdefa（產品同 118c167）建置單檔，執行 `--single` 退出 1。從「檔案 → 開啟 Markdown」匯入 UTF-8 的 BOM 加 `A\rx\nB🧭`（這裡的 \r、\n 是實際 CR、LF）。Ctrl+/、Ctrl+Home、右移兩次、Shift+右移選 x、Delete，按兩次 Ctrl+S 並用 Ctrl+Shift+S 下載。Ctrl+Z、Ctrl+Shift+Z 後各再存與下載，另開全新瀏覽器環境重匯每一份下載檔。

- 輸入事件後，文字框為 `A\n\nB🧭`，檔案模型仍有 x。第一次 Ctrl+S 內，原交易紀錄的 save 正確刪除原始 UTF-16 座標 [3,4) 的 x。剩下的 CR、LF 合成一個 CRLF，模型投影變為一個換行，但文字框仍有兩個。
- 同次 Ctrl+S 的 persistent 再讀文字框，在原始座標 4 補了一組 CRLF。此時標示已儲存，重按 Ctrl+S 沒有修正。記憶體、瀏覽器儲存與下載的中段都是 `41 0d 0a 0d 0a 42`。復原成 `41 0d 0a 78 0d 0a 42`，重做再多一組 CRLF。
- 既有 replay.cjs 的 cr-x-lf 使用 raw 範圍；source_keys.py 的選區是換行本身。兩者都沒有刪掉換行之間的 x，不足以驗此錯。

8259762 在 beforeinput 保留原始選區與版本。若兩側是單獨 CR 和 LF，文字框原生刪除範圍多涵蓋一個顯示用 LF，**原檔只刪選取的字**。同一次 input 核對文件、版本和全部顯示文字後才提交。原生歷史負責復原與重做，檔案層只依可核對的原始差異補回位元組，復原也還原原選區。不改寫文字框 value、不清歷史。整串同步若會把 CR、LF 接合卻無法確認選區，先拒絕，不走正規化退路。

## 異檔復原：保稿與畫面分列

同檔修正後、尚未防護異檔的副本（62bdefa 加未提交的同檔候選，單檔 SHA-256 `e0ac342eecb50525e98afeeb2d285744678779364270e66be316a4663999120c`）實測：依上述步驟刪除 A.md 的 x，Ctrl+S 後開 B.md，內容是無檔頭的 `A\nB🧭`，與 A 畫面相同但位元組不同。在 B 按 Ctrl+Z 會出現 `A\nx\nB🧭`，Ctrl+S 錯存進 B，Ctrl+Shift+S 也真的下載 B.md，負例退出 1。這不是聲稱匯入來源遭原地覆寫。

- 8259762 的輸入後防線：用文件身分與版次判斷。遇異檔或無法核對的換行歷史，保留兩份原稿與目前草稿，重複同步一律拋出 LL_SELECTION_REQUIRED，直到文字框回到可確認的內容。存檔、產生快照、下載前提交及退出原始碼均須檢查。
- 另提供 losslessSourceHistoryAllowed(op) 供 04.js 轉送快捷鍵前檢查。只在來源框有焦點、確有可用原生命令、相同投影且可辨識為其他文件的歷史時拒絕；草稿待復原時不攔。這個判斷不能取代 input 後的防錯。
- 8259762，含 016ee16 存檔修正、尚未接快捷鍵。兩種路徑：B 未編輯；或 B 在末尾打 q、等 150 ms 逐次存回、自主復原、重做、再復原。再按 Ctrl+Z 都會出現 A 的字，但手動和自動存檔、輸出副本均遭拒，仍為 dirty，兩份資料不變。下載前提交回報上述例外，沒有下載。Ctrl+Shift+Z 返回 B 後可存，第二組可再重做 q；重載與實際下載後換新設定冷開正確。這是兩次安全拒絕，不是異檔畫面通過。

## 測試範圍

- 預設：0、1、2 個起始 U+FEFF（只有首個當檔頭）各測立即存、等 150 ms、等 1500 ms 讓程式自動存。比對可信輸入事件、選區、游標、版本、來源框、語法顯示行、記憶體、瀏覽器儲存、第二次儲存、實際下載、空白環境重匯與重載。手動組以輸入到按鍵的實際間隔分別檢查小於及大於 90 ms。
- --extra：刪後不移動游標接打 y，逐步復原、重做兩次；切普通畫面再回來；直接 Delete 和 Backspace，含核01 的無檔頭退格及雙 FEFF 直接刪除。中途副本一次並行測試切模式後才按 Ctrl+S，超過 90 ms，該輪 5/6、退出 1；未見位元組或游標錯，不把該輪算過。
- guards.cjs：獨立於瀏覽器的 Node VM 夾具。x、非 BMP 字元、組合字、多行選區共 4 組可逆。缺前置事件、原生結果不同、事件種類不符、同內容過期版、異檔、換文件實例、復原結果不符、復原過期、只有整串文字的模型，以及 B 未編輯、B 自主編輯後再注入異檔復原，共 11 組預期拒絕，不算正常編輯成功。
- 不代表所有混合換行、IME 組字、瀏覽器任意合併歷史、無檔頭新插入首個 FEFF 後冷開的字元語義均已驗。沒有在此測具驗 Electron、作業系統原生存檔、連結資料夾、Rust 或跨平台輸出。

## 實測版本

- 8259762，含 016ee16。01.js SHA-256 `646e3f504def1d53692384b0fbd96dd7dfc938d9c24e634a253d80e68d6206fb`；建置單檔 `7949348427ba660b37c43cc258988ee5bb258131de58541be71af97a2c79dbcf`。預設 9/9，--extra 6/6。合計 47 次下載並在全新環境重開，刪除、復原、重做中段依序為 `41 0d 0a 42`、`41 0d 78 0a 42`、`41 0d 0a 42`。原有首字、解析、保留原文、待提交輸入分別 688、30、80、19 項通過。原 source_keys.py 10/10，快打 core 10/10、extra 6/6。
- a8c023f 接上快捷鍵檢查，單檔 `98ead055cbdab8dad3af0d36637300324d380d8ec6e7f0c7f994353a4e48c09a`。本次加強的 --cross-file 先按 Ctrl+Z，再另外從瀏覽器呼叫 `document.execCommand('undo')`（後者不是實鍵）。兩組快捷鍵均阻止異檔畫面，兩組直接命令仍顯示異檔草稿，均拒存無下載，恢復 B 後重開正確。**退出 1：畫面未隔離。** 本次 guards.cjs 的 4 組可逆及 11 組拒絕均符合預期；不以 VM 模擬取代瀏覽器。
- 4bdaf83，單檔 `df165d6e30ec37c9ee1778d6e38462a39b314a96898fc75625eaa5bfa4c41553`。保留上次紅例及同一測具，不改判斷。B 初開和 B 自主編輯再復原這兩種情形，前檔的原生 undo 都已不可用，快捷鍵檢查均回傳允許，Ctrl+Z 及直接呼叫 undo 都沒引發 input，畫面、原稿、已存狀態不變。B 的 q 可復原、重做，兩組均核過程式內儲存、重載、下載與新設定重匯。此次確實未走到異檔草稿防線，因此另以 VM 注入兩組異檔事件，重複儲存、快照、提交與退出均拒絕，還原後可存。這不是實機作業系統或其他瀏覽器的歷史隔離證明。
- 4bdaf83 同版再驗，build.py 與 --check 均退出 0；同檔預設 9/9、--extra 6/6（共 47 次下載冷開），--cross-file 2/2，原 source_keys.py 10/10，快打 core 10/10、extra 6/6。Node 前述 4 組可逆、11 組拒絕，以及 688、30、80、19 項均符合預期。其後其他模組變動未包含在這筆結果中。
