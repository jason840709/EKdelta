# 國際期刊離線編譯（Linux x86-64）

### 桌面用法

在有顯示環境的 Linux x86-64，依下節備好資源和鎖版 Electron 33.4.11，先按[行內掃描器說明](../../src/markdown/inline/README.md)安裝根目錄的兩項鎖版建置工具，再從倉庫根目錄 `python3 build.py && (cd desktop && npm start)`。新設定下開啟自己的 Markdown，選「模式 → 國際期刊 REVTeX 4.2」。用原「選擇 PDF 圖片資料夾…」一次匯入圖和 .bib（或直接用內嵌圖及手寫書目）。**這是固定匯入版，不會追蹤磁碟更新。外部改檔或改連其他資料夾後，請重新匯入。**按右邊「編譯」，完成前同一顆按鈕可取消。編譯後右側真 PDF 的箭頭和「下載 PDF」都能存下該份 PDF；稿件或已匯入清單變更時會先擋下載，請重編。不用手動匯入 BusyTeX。

程式樹：原 `18.js` 發射 REVTeX，`19.js` 取同稿內嵌圖或固定匯入的本機圖片和書目，`21.js` 管編譯版本，`22.js` 保留原 PDF.js 畫面與下載。原 `desktop/src/main.js` 啟用 sandbox 與 contextIsolation，`journal-preload.js` 只交付 compile、cancel。主程序檢查原視窗、主框架、協定與網址，`journal.js` 驗證資源、暫存、限制與 PDF。引擎不讀主機稿件路徑；預覽也不再以舊 blob、URL 或畫面快取代替找不到的附件。一般瀏覽器及未支援平台保留既有引擎路徑。

### 執06-01：非範本試排與資源準備（舊錯 13）

產品路徑用 `desktop/src/journal.js`，不走下方兩份固定範本的轉換器。沒有對文章內容或摘要設白名單。先在沒有稿件的發行準備環境，從倉庫根目錄執行：

```sh
# CACHE 為官方原件目錄，目的地必須尚未建立。快取完整可不加 --fetch。
python3 -IB crates/journal/tools/stage.py "$CACHE" desktop/resources/journal/linux-x64 --fetch
node tests/journal/host.cjs
```

- 大資源留在包外測試副本。發行時需把這個樹放在 ASAR 外的 `resources/journal/linux-x64`。Tectonic 來源、可用的 `--engine` 與散布限制見下方。另加入同版 TeX Live 的 tools r76708，依下方官方索引核過 SHA-512；其他字型與各學會 .rtx、.bst 補自原本就有的鎖定檔。逐檔清單 SHA-256 `502df548a60828ce3b74543be525357049540fe6c363a8bccd4297fd2422fe93`；含 SHA256SUM 共 557 檔、18,123,380 B。這並非整套 TeX Live，未內附 xeCJK、CJK 字型及 hyperref 等選件。
- 另需 Linux 使用者命名空間、seccomp user notification、close_range，與系統 `/usr/bin/bwrap`（本次 Bubblewrap 0.12.0，SHA-256 `573236e5328ac2ebb08f59ae3a9805b4f8d12bdef14be8af4450d5463294985f`）。靜態限制程式在準備端用 Debian GCC 14.2.0-19 及系統靜態 libc 編譯；其二進位與引擎、資源清單及字型設定的固定摘要見 `journal.js`。換工具鏈應獨立檢閱並重新鎖定，不能略過驗證。
- 每次全新 0700 目錄、空白環境。bubblewrap 只掛當次輸入、引擎、限制程式、字型設定與套件（皆唯讀）；不掛主機 /proc、/dev 或家目錄，只有三個預建輸出檔與 128 MiB 暫存可寫。靜態限制程式再鎖權限、檢查唯讀掛載、只放行必要系統呼叫，禁止 socket、子程序與額外執行。首次 execve 由同程序的單次執行緒放行，啟動引擎即關閉監聽描述元。這裡用 seccomp 封網，**非**網路 namespace（此環境 bwrap --unshare-net 在建立 NETLINK_ROUTE 時即 EPERM）。隔離失敗不直接執行 TeX。上限 768 MiB 位址空間、30 秒 CPU、45 秒牆鐘、每檔 32 MiB；輸入 TeX 8 MiB、附件 128 件共 32 MiB。信任安裝樹、作業系統和使用者本人，不防同帳號其他程序竄改安裝檔。
- 雲端實測：先排獨立合成 TeX 稿 Ripples，再經主程序的實際編譯函式重跑；兩次 PDF 各 15,261 B，Poppler 擷取 12×12 圖及書目 I. Pond, Lakes 1, 42 (2026)；6 個非法路徑均拒收。最初只以 EROFS 判唯讀，碰到 0400 套件也可能回 EACCES 造成誤拒；改用 statvfs 檢查唯讀掛載並確認不可寫後通過。

### 執06-02：內附唯讀 LaTeX 格式，減少停筆後等待

`stage.py` 會再用 Node 執行同一個隔離入口的 `--prepare-format`。只有在這個準備步驟，才以寫死的空白範例寫入新建的格式快取目錄。兩個全新位置生成相同 `latex.fmt`（22,040,010 B，SHA-256 `965b06e5a8510656f16f35eb618875a6e13c21afa6b52ff584d7d0072e88e1a7`）；重新執行 stage、逐檔比對兩份資源樹相同。正式編譯只讀這一個格式檔，不留作者快取。試排同一份藍圖稿的桌面編譯計時 10,427 → 1,192 ms，PDF 位元組相同；這是本次 Linux 各一筆，不是速度保證。另執行 `python3 -IB tests/journal/deny.py` 禁止建立 namespace，實測拒絕編譯，沒有降級執行。

### 執06-03：真實桌面試驗（舊錯 6、13）

僅在另建的乾淨測試副本執行，**不要在作者安裝目錄執行**。測試會暫時改名副本內的 `revtex4-2.cls`，在 finally 還原。冷啟用全新 HOME/設定檔、只准 UNIX socket 的測試外層，編譯端另用上面的全斷網隔離。Electron 33.4.11 Linux x64 官方 ZIP SHA-256 `212d431c7c916292311c797cd91f84467c5abd6e6983cf24b162efff64cee8a9`；本次沿用已核 CLI（設 PATH 及 ELECTRON_OVERRIDE_DIST_PATH）。測試另需 Python 3.12、Node、Poppler、libseccomp.so.2 與 timeout。

```sh
python3 build.py
node tests/journal/papers.cjs
node tests/journal/races.cjs
python3 -IB tests/journal/desktop.py              # 有畫面及正常 AF_UNIX 的環境
python3 -IB tests/journal/desktop.py --offscreen  # 此雲端用的有限替身
```

- 原 `npm start` 兩次皆在單例鎖出現 `FATAL:process_singleton_posix.cc(294) ... socket() failed: Operation not permitted (1)`、SIGTRAP，含獲准重測。**不算原生桌面冷啟通過。** 第二種方法透過測試專用 NODE_OPTIONS 把單例鎖固定成功，BrowserWindow 加 offscreen:true；不修改產品、不停用 sandbox、不代替 IPC、TeX、PDF.js 或下載。原主程序和實際 Chromium 視窗從新設定啟動；測試用 File/DataTransfer 模擬拖放 Markdown 和選取附件，呼叫原進入模式與按鈕事件，非實體滑鼠或系統選檔器。
- 藍圖與紅圖 PNG 同名、各 512 B、同修改時間；一次選夾、一次直接替換已授權清單裡的 File 且不發 change，並把同長 .bib 期刊名 Lakes 改成 River。測到舊下載被拒，重編後兩次 PDF.js 畫布各有對應顏色 37,249 像素、另一色 0。真正下載各與原預覽 PDF 位元組相同；Poppler 驗標題、書目與引用。藍 19,705 B SHA-256 `c981ad08607c7e22b9613524ab215e442cb02cfddeeeed72b2a2db5245717f4b`；紅 19,754 B `f8bdb650db101c6d1e4d94d03cfda18b9d8cfb6c07ed8279113edbb699a0dba2`。
- 同次再驗：缺圖、缺 .bib、缺 class 均 ERROR，按取消後無可取用的舊稿，勾停筆自動編譯後恢復。有意延後回覆的獨立 Node 測具另驗：取消後舊完成不可清掉新工作、同文換檔、編譯途中改字／改設定、關閉面板均不得交付過期結果；此項用假 IPC 與顯示端，不算真視窗實測。
- `papers.cjs` 以實際 Markdown 解析、發射與內附引擎跑：原內建 APS/PRL 範本 64,838 B；非範本公式與手寫書目 APS/PRB preprint、AIP/JCP、AAPM/MPH、SOR/JOR author-year 均成功。**另有不支援案例**：SOR/JOR numerical 官方 .rtx 參照的 `sornum4-2.bst` 不在原件中，即使是手寫書目，Notes 也會查找；Tectonic 此時仍寫 PDF 且主程式回 0，已驗證產品檢查 BibTeX 錯誤後拒交，不冒用別刊樣式。hyperref 不在套件時保留原編輯器明示的無連結預覽。
- `0add614` 副本加本項變更，`bash tools/check.sh` 38/38（Rust 1.93.1 離線、外置快取與 target，含靜態 83/83 及發射器 335/335）。原檢查列為略過的 1.3.1、快打與兩項本機 TeX 不算；未代驗同期其他人的完整檢查。
- 執06-04：另取 `733b68e` 乾淨副本，含外置行內掃描器。根目錄 `npm ci --include=dev --ignore-scripts --no-audit --no-fund --offline` 用已備妥的鎖版 npm 快取。誤用 `python3 -IB build.py` 會找不到本庫 tools，改用 `python3 -B build.py` 後成功。上列 papers、races 和 desktop --offscreen 再驗通過；藍紅 PDF 的 SHA-256 和畫布像素計數均未變。
- 限制：目前真內附引擎只支援 Linux x86-64；本地檔接受 PNG、JPEG、PDF 和 .bib，未測所有圖種、字型、工具列及所有期刊選項；任意稿指不限定範本，不是所有 LaTeX 巨集、字型與套件都具備。按當次取得的附件內容編譯，重讀比對不能證明外部檔案曾同一瞬間共存；未重做左側圖片快取、31.js 或 04.js 的 ZIP 投稿流程，不將舊錯 6 整條算作修好。未驗舊設定升級、Mac、Windows、安裝包、三平台像素或期刊正式收件。

### 執11：固定匯入的期刊 PDF（原號 6，2026-12-17 臺北）

**保障的是這次匯入，不是磁碟此刻同時存在的版本。** 19.js 只接受內嵌內容與原 `#pdf-imgdir` 單次選取的 File 清單。保留該清單、兩種目錄控制代碼的身分和原件數；每次編譯在第一次非同步讀取前，固定所有相對路徑與 File 身分、解析所有引用，再複製稿件實際用到的附件位元組。不讀無關檔案的內容。相對路徑可含匯入根目錄前綴；若比對出多個同名檔，請補足路徑。清單被換掉、切換目錄、路徑衝突、缺檔或讀取失敗都拒交，不去其他來源補件。手動重編取當下的整組 File，不沿用前一份 PDF。磁碟內容如果換過，即使畫面沒變，也要重新匯入。

21.js 以工作版次、取消世代、文件物件與 ID、全文和期刊設定核對結果，並在預覽完成後、發布前及兩個按鈕下載前檢查整組歸屬。讀回 File 比位元組只是額外檢查能否讀取和內容是否一致。真正放行是最後一次同步核對到 22.js 觸發下載之間不再等待；預覽與下載各取同一份私有 PDF 的副本。直接讀取可變資料夾（含 OPFS）沒有可信的整組版本，**拒交是安全限縮，不算支援該來源**。不改左側編輯區圖片解析、投稿包或其他引擎；若其他功能要求這個共用引擎現編 PDF，也會遇到相同限制。

#### 離線複驗

沿用執06-03 的隔離副本與工具。已備妥的內附資源複製前後，核 556 個 TeX 檔名、大小、SHA-256 與 SHA256SUM，另對照 journal.js 鎖定的清單、引擎、限制程式、字型設定及格式檔；兩份樹的 563 檔摘要相同。測具只移動副本的 class。根建置工具使用指定的兩項鎖版套件與私有快取；設好 HOME、TMPDIR、PATH、LD_LIBRARY_PATH、ELECTRON_OVERRIDE_DIST_PATH。

```sh
off() { python3 -IB tests/fast-input/offline.py "$@"; }
off npm ci --offline --include=dev --ignore-scripts --no-audit --no-fund --cache "$CACHE_NPM"
off python3 build.py
off python3 build.py --check
for t in cancel_snapshot_checks revtex_emit_checks revtex_table_boundary_checks; do
  off node "tests/$t.cjs" src/scripts
done
off node tests/journal/races.cjs
off node tests/journal/papers.cjs
off python3 -IB tests/journal/desktop.py --offscreen
```

- **修前**：`62bdefa` 加 `a0330e8` 的回歸。原兩個正例完成後，暫停排程輪詢，對 File 及 OPFS 各用原「下載 PDF」和箭頭測兩種交錯。A：讀紅圖後換藍；B：按前已換 River，讀紅圖後換藍，再換回 Lakes，全程沒有紅圖／Lakes 這組。8 次全都下載舊紅圖／Lakes，SHA-256 `e3d86cc80eff6227339305b50fa7c737018430a5318e8abdedb73d7a75de5ca4`。共 10 ≠ 2，Electron rc 2、Python rc 1。
- **修後**：產品 `9941f23`，另以 `a8c023f` 加本節擴測整合驗證。File 的 A 兩次在讀取途中換圖後轉 DIRTY，B 兩次在第一讀之前已失效。OPFS 四次先轉 ERROR，要求「選擇 PDF 圖片資料夾」，不再讀取或觸發交錯。八次均無新增 `will-download`。另在匯入讀圖、讀書目後更換 File，均未啟動編譯；模擬讀取失敗、最後比對後換清單、發布前替換同位元組 File，均未交付。
- **正例與恢復**：目錄仍連接時重新明選 File，單換同名同長圖、單換書目、兩者反向換回，不發 change；先擋下載，再重編為對應內容。另暫扣真正成功的 19,705 B 藍稿，取消後重編紅稿，在放行藍稿前後均下載 19,754 B 紅稿，只發布一次成功。含原兩次正常下載和內嵌稿雙鈕，共 10 次 completed；每次讀回磁碟 PDF，與 PDF.js 實際文件逐位元組相等，與成功結果 SHA-256 一致。畫布主色各 37,249 像素，另一色 0；pdftotext 核標題、引用與 Lakes／River／Inland Waters。內嵌稿兩次各 19,508 B，SHA-256 `7bff8a4e52fd47a93d68c8bb44eba2bcf16f515234c2a2c6513800e468b99a07`。
- **另查解除連接**：`b0c193d` 用模擬選夾、目錄與 IPC，在排程各看到一次連接與解除後，不重選即重編。修前 FRESH ≠ ERROR、rc 1，舊清單被重新使用。修正 `e95232f` 改為觀察來源時即淘汰不符的匯入，修後 ERROR 且未再啟動編譯，重新選取後正常。原 races 斷言保留。以 `a8c023f` 加本項全部變更再跑建置、races、papers 和 desktop --offscreen，均 rc 0。另跑取消快照 60/60、發射器 335/335、期刊表格邊界 20/20，不當作整套測試。
- **界線**：單例鎖與離屏視窗、DataTransfer 選檔及回傳 OPFS 的選夾器屬測試替身；OPFS 讀寫、主程序編譯、PDF.js、雙按鈕與下載是真路徑。測試指定另存位置並控制交錯時間，不代表原生選檔、實體目錄或自然競態頻率。races 用假 IPC／顯示端；papers 的五種成功與 SOR numerical 拒交是編譯層結果。核02-04 曾遇新設定首次「PDF 預覽未完成」而停用雙鈕，本項未定位或修復，不能宣稱冷啟可靠。未驗未修改的原生啟動、Mac、Windows、三平台一致性、安裝包、左側圖片快取或投稿 ZIP。

## 舊版兩份固定範本試排（只留作回歸，不用來編輯或隔離）

這個試作直接讀取舊版內建的英語範本，產生可編輯的 REVTeX 4.2f 原稿。已備好離線資源時，不需要匯入 BusyTeX，也不會把文章送到外面編譯。先打開 `preview.pdf` 看版面，再看 `project/main.tex`。`source.zip` 只有本次的 Markdown、TeX 和實際用到的圖片，沒有引擎或預覽檔。

**現階段只接受兩份已核對的範本。** 原樣保留舊版的插圖語法示例與規劃文字，沒有冒充真圖。加 `--figure` 則將那段示例改成另附的合成彩圖。不讀作者文章，不是已完成的編輯器、通用 Markdown 轉換器或期刊投稿服務。

## 開發端重現

從倉庫 `crates/journal` 進入。以獨立空白路徑分別設定 `D`（輸出目錄）與 `T`（無稿工具、建置快取目錄），以及 `POPPLER`（可信的 Poppler 命令目錄）。使用 Rust 1.93.1、Python 3.13、libseccomp.so.2、Poppler 25.03.0。本 crate 沒有第三方 Rust 依賴，Python 只用標準庫和本目錄的模組。需保留同倉庫的 `templates/international-paper.md`，Rust 在建置時讀取，原始碼不重複存範本。

```sh
set -eu
: "$D" "$T" "$POPPLER"
mkdir -p "$D" "$T"
export CARGO_HOME="$T/home" CARGO_TARGET_DIR="$T/build" TMPDIR="$T"
export CARGO_BUILD_JOBS=1 CARGO_INCREMENTAL=0
cargo test --release --locked --offline
cargo build --release --locked --offline
BIN="$T/build/release/ekdelta-journal"
"$BIN" "$D/tex-only"
```

`tex-only/main.tex` 不需 Tectonic 也可產生。輸出目錄已存在時不覆寫。若前面已做過建置，直接使用同一個 `BIN`。

### 一次性準備（封裝端，不是作者匯入）

若已有匹配的資源，設定 `PKG` 為含 `tectonic`、`tex/` 的目錄，略過下面兩行。否則在無稿工作區執行：

```sh
PKG="$D/linux-x86_64"
python3 -IB tools/bundle.py "$T/dist" "$PKG" --fetch
```

- `--fetch` 只補齊 `tools/sources.lock.tsv` 的 23 個官方壓縮檔，合計 19,063,848 B；完整快取可省略該參數離線重建。禁轉址；遇到網路錯誤保留已驗的原件，換新空目的地再補缺。不要從浮動的最新版替代。清單記錄網址、版本、大小、授權分類及 SHA-256。只取固定成員，不執行安裝程式。解包後依 `tools/files.lock.tsv` 重新逐檔檢查；`tex/SHA256SUM` 是這份清單本身的 SHA-256，不是 TeX Live 全庫的摘要。
- 雲端已提供靜態 Tectonic 0.17.0 Linux x86-64，26,401,904 B，SHA-256 `a98aa59ad5c1df39a6c9e56cbfc5088f2b11d6c179c0130b97998e4bd46a46da`。腳本辨識已核對的入口，直接複製其 ELF，不執行包裝腳本。外部機器可用 `--engine 檔案` 指向同摘要 ELF。若沒有這個檔案，準備會停止。**未取得可獨立驗證此二進位的發行簽章或非 GitHub 官方下載網址。** 下載的是 [官方同版原始碼](https://static.crates.io/crates/tectonic/tectonic-0.17.0.crate) 及其格式入口，不由未審核的建置腳本自動編譯；原始碼不證明預裝二進位與上游完全相同。
- 官方原始碼採 MIT，`Cargo.lock` 的 SHA-256 為 `4e288e63e5beef6547400118f7a0d0f4b9f2e88898173c9e228d3bd171a6d682`；XeTeX、xdvipdfmx、字型與底層元件各有授權。TeX Live 2025 歷史發行的 [套件目錄](https://ftp.math.utah.edu/pub/tex/historic/systems/texlive/2025/tlnet-final/tlpkg/texlive.tlpdb.xz) SHA-256 `56df038e9070a3d587eeceb5def3f154b2cacccef36d4295bb49e0618977c34a`，取件時另對照其中 SHA-512。REVTeX 4.2f 為 r67271，LPPL 1.3c。AMS 與 Latin Modern 字型分別為 OFL、GFL；未更動字型。原樣保留 hyphen.tex；組合四個字型映射檔為 pdftex.map；英語試作明列無 CJK 映射。Adobe Glyph List 依 Apache 2.0 加註兩個 AMS 字形對照以便複製 ℏ。這是自用實驗目錄，**不直接對外散布**；整合安裝檔前仍要補齊底層授權通知、字型附文、Unicode 資料條款及 LPPL 完整散布要求。

### 斷網試排與驗證

```sh
python3 -IB tools/offline.py "$PKG" "$BIN" "$D/original" --cache "$T/cold-1"
python3 -IB tools/offline.py "$PKG" "$BIN" "$D/illustrated" --cache "$T/cold-2" --figure
python3 -IB tools/check.py "$PKG" "$D/original" "$D/illustrated" "$POPPLER" "$D"
```

- 快取與輸出必須是新位置；沒有舊稿、舊字型快取或「出錯卻交出上次 PDF」的回退。測量從呼叫 Tectonic 到程序結束，含重建 LaTeX 格式，不含站外下載、前置校驗、轉換、解壓或繪製頁面。`SOURCE_DATE_EPOCH=1797465600` 固定試排日期，不是作者日期。
- `tools/guard.py` 在同程序載入 Linux seccomp 禁止新 socket 等網路呼叫，先確認建立 IPv4 socket 得到 EPERM，再傳給子程序；不是關掉整台雲端機器的網路。`-C --untrusted -b` 只指定本機目錄，無 shell escape，空 PATH，Fontconfig 只指向空白目錄。`opened.txt` 是 inotify 實測套件開檔；不是全機檔案存取證明。不能當成任意 TeX 執行沙箱。
- 依 `work/main.log` 的最後一次排版驗引用、缺字與溢出。`work/main.blg` 記下 REVTeX 另查 Notes 資料庫時，查不到四筆手寫書目及一則 jnrlst 警告。這五則有固定內容檢查，沒有壓掉錯誤；再次核對 PDF 內文與各筆引文。`check.py` 同時檢驗原稿包、缺少 class、缺圖及等長替圖。若要目視，執行 `"$POPPLER/pdftoppm" -r 108 -png "$D/illustrated/preview.pdf" "$D/page"`。
- 這一版只對應手冊第 14 節的內建範本。固定 APS PRL 雙欄 Letter reprint；超寬公式依此範本明確跨欄，尚無通用量寬。沒有其他期刊與模式、完整語法工具列、真稿輸入、編輯時自動更新、其他作業系統一致性或期刊端收件保證。下一步應先把完整語法與資源快照接入 Rust，再做桌面預覽、下載與送審流程；不要把固定範本的雜湊檢查當成通用安全解析。
