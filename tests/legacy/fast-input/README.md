# 快打掉字：從開檔驗到重新載入

`bash tools/check.sh` 會跑 `core` 和 `extra`。這是 Chromium 直接開啟建置好的單檔，用 Playwright 走選單、滑鼠和鍵盤；不是 Electron、實體輸入法或作業系統寫檔驗收。每例都用新的儲存環境；檢查來源文字、可信輸入事件、編輯模型、切換原始碼、儲存內容及重載結果。`Ctrl+S` 在這條路徑存入瀏覽器儲存區。

## 執行

準備以下固定的 Linux 環境後，在倉庫根目錄執行：

```sh
# 若裝在預設 /usr/lib/chromium/chromium-headless-shell，可以不設此變數。
export EKDELTA_CHROMIUM="$TOOLS/usr/lib/chromium/chromium-headless-shell"
bash tools/check.sh

# 或在 python3 build.py 後單跑。probes 保留非零退出，不能算進上面的兩組。
python3 -I tests/fast-input/run.py EKdelta_v1.3.2.html core
python3 -I tests/fast-input/run.py EKdelta_v1.3.2.html extra
python3 -I tests/fast-input/run.py EKdelta_v1.3.2.html probes
```

`run.py` 先核對 Python 套件版本與瀏覽器本體 SHA-256，再為每組開私有 HOME、TMPDIR 及 XDG 目錄。`offline.py` 用 libseccomp 禁止建立非 UNIX 的 socket／socketpair，只能縮小權限；不是完整系統沙盒。只測可信的本機建置。原 `regression.py` 未修改，仍會拒絕可建立 IPv4 / IPv6 socket 的環境，使用 `chromium_sandbox=True`、`offline=True`、禁止 service workers、只放行目標檔案的主頁導覽。少跑、版本不符、瀏覽器或斷網條件缺件皆失敗，不自動下載、不降級。要讀原始事件時，在私有 HOME、TMPDIR 內執行：

```sh
python3 -I tests/fast-input/offline.py python3 -I tests/fast-input/regression.py \
  EKdelta_v1.3.2.html "$EKDELTA_CHROMIUM" core > "$TMPDIR/core.jsonl"
```

## 環境與來源

- 基準為 Debian 13 amd64、一般使用者、CPython 3.12.16、libseccomp.so.2（2.6.0）、Noto CJK、可啟用 Chromium 沙盒的核心。雲端沿用已裝的 Playwright 1.62.0、pyee 13.0.1、greenlet 3.5.5、typing_extensions 4.16.0；另一台機器可在獨立 CPython 3.12 虛擬環境先用 `python3 -m pip install --only-binary=:all: --require-hashes -r tests/fast-input/requirements-linux-x64.txt` 從 PyPI 安裝。鎖檔為 PyPI 對應平台 wheel 的 SHA-256；未在此重裝。不要用 `playwright install` 自動換瀏覽器。
- Chromium Headless Shell **156.0.8078.79**，Debian 版本 `156.0.8078.79-1~deb13u1`。取 [headless-shell](https://deb.debian.org/debian/pool/main/c/chromium/chromium-headless-shell_156.0.8078.79-1~deb13u1_amd64.deb) 和 [common](https://deb.debian.org/debian/pool/main/c/chromium/chromium-common_156.0.8078.79-1~deb13u1_amd64.deb) 的同版套件，若鏡站換版，從 Debian 官方快照取同檔。依 Debian 已簽章套件索引核對版本、依賴、腳本及下列 SHA-256。可各以 `dpkg-deb -x 套件.deb "$TOOLS"` 解到同一個個人測試目錄，不執行維護腳本；依賴須已備妥。指定真正的二進位檔，不是 `/usr/bin` 的 wrapper。實測沿用已核的兩份套件與解開的執行檔，另驗 SHA-256，未另裝系統套件。

| 檔案 | SHA-256 |
|---|---|
| chromium-headless-shell 套件 | `3effad373d85df1bb998bb88a5768aa3b8cf715a2e0e7a4723d384240169aa80` |
| chromium-common 套件 | `29d9a33123bcc5aba47746eb89a72d973bf7a737e3820425c7496904f7235fbd` |
| usr/lib/chromium/chromium-headless-shell | `b1e32173f639e0eee91aae2fef4c370c623e3a26a7c9ba68a20349657ff41933` |

## 實測紀錄：2026-12-17 臺北，拆模組前

**執04-05｜舊錯 18。** 用 `0add614` 的乾淨副本，加上本次的執行器與檢查腳本，建置 HTML SHA-256 `4d0699ca249485c710ad5c1eb9845a57c694b775c39855cb71a437a631a7c546`。原測具 SHA-256 `9c8af39201b236147446934efaa4e37baf66ed2b2173610cb080703656d2bfe7`。Node 24.24.0、Rust/Cargo 1.93.1，Cargo 離線與獨立建置目錄；副本的 `desktop/verify/results/static.json` 可寫。`bash tools/check.sh` 退出 0，原 38 項（含桌面靜態 83/83 和 Rust 三項）及兩組快打共 40 項通過。未列入者仍有 1.3.1 舊目錄和兩項本機 TeX 檢查。把瀏覽器指向錯誤檔或缺檔，執行器均退出 1。

| 組別 | 操作 | 結果 |
|---|---|---|
| core | 1200 和 1440 寬點段落、End、UV、切原始碼、追加 XX；1280 寬測粗體、斜體、公式。各無刻意停頓及每鍵等 140 ms 兩種 | 10/10 |
| extra | 復原重做、混用換行、以 x 取代普通選區，同樣分快慢 | 6/6 |

對照 `git show v1.3.2-legacy:legacy-1.3.2/desktop/resources/default/app.html`（SHA-256 `22ef95a35c7ef2e2f9bf6162e58f38c7298a2af34b2c641010a90f28b13afefe`），同工具 `core` 本次 7/10，退出 1。快打的粗體、斜體與公式都沒存到 z，兩個 UV 此次保留。不是重現先前每次都掉 UV 的證明；快打結果會受排程影響。

**執04-06｜舊錯 19、16 獨立追蹤。** 拆分前 `probes` 0/6，退出 1，已交執03。以下是 **0add614 當時** 的重載內容，不能替後續修正判定成敗：

- `A**bc**B` 選前兩個可見字，輸入 x 預期 `x**c**B`，快慢都仍是 `A**bc**B`。輸入 xy 預期 `xy**c**B`，快打仍是 `A**bc**B`，慢組為 `A**byc**B`（原測具只在 y 前加等待）。
- 表格 C 後輸入反引號，快慢都從預期第三行 ``| C` | D |`` 變為 ``C`| D``。兩例切換、儲存、重載均錯。

## 整合途中另驗（不含後續提交）

**執04-07｜4dd4b75，舊錯 1、2 相關，原因尚未確定。** 改用含其他人變更的這個提交，兩輪 `bash tools/check.sh` 的快打仍是 10/10、6/6，整體都是 **39/40，退出 1**。第一輪沿用本人建置目錄，第二輪改全新 `CARGO_TARGET_DIR`、`TMPDIR` 和 `EKDELTA_TEST_DIR`。兩次皆為 Rust 文件核心 `file::tests::no_op_and_repeated_bom_mixed_line_endings`，結果 `FAILED. 18 passed; 1 failed`。在同一副本的 `crates/core` 單跑 `cargo test --locked` 以及 `cargo test --locked -q --lib`，各自的 lib 都是 19/19。單跑通過不代表整體已過，更不能推論是哪一種檔案操作出錯或已修正。

當時完整檢查只報最後五行，沒有保留失敗的斷言或 I/O 錯誤。現補印 `panicked at` 起六行（每行至多 1024 字元），原末五行、指令和判斷不變。已用 `bash -n tools/check.sh` 與隔離的成功、模擬 panic、再成功三步檢查：能看到診斷行和原末五行，失敗狀態不被後一道成功蓋掉。這只是補診斷，不是第三次完整測試。下次驗收請留存新腳本的實際錯誤。
