# 第三方元件

EKdelta 的第一方程式碼與文件採 MIT License。下列第三方元件維持各自的授權，全文在 `licenses/`。

| 元件 | 用途 | 授權 |
|---|---|---|
| KaTeX 0.16.11 | 數學公式顯示 | MIT，[全文](licenses/KaTeX/LICENSE) |
| MathLive 0.110.0 | 視覺公式輸入 | MIT，[全文](licenses/MathLive/LICENSE)、[來源](licenses/MathLive/SOURCE_NOTICE.md) |
| PDF.js 5.6.205 | 國際論文右半邊的 PDF 顯示 | Apache-2.0，[全文](licenses/pdfjs/LICENSE) |
| TeX Gyre Pagella | 論文英文字型 | GUST Font License，[全文](licenses/fonts/GUST-FONT-LICENSE.txt) |
| Euler Math | 論文章節數字 | SIL OFL 1.1，[全文](licenses/fonts/OFL-1.1.txt)、[來源](licenses/fonts/EULER_SOURCE_NOTICE.md) |
| REVTeX 4.2f | 國際論文輸出 | LPPL 1.3c 以後，[上游說明](licenses/REVTeX/README-REVTEX-4.2f.txt)；全文見 <https://www.latex-project.org/lppl/> |
| Electron、electron-builder | 桌面外殼與打包 | MIT 與各自相依套件的授權；版本記在 `desktop/package-lock.json` |

MathLive 與 PDF.js 的檔案指紋記在 `src/vendor-hashes.json`。PDF.js 原樣內嵌，來源是 npm 套件 `pdfjs-dist@5.6.205`。

## EKdelta Book（改自 TeX Gyre Pagella 2.004）

`src/assets/fonts/EKdelta-Book*.woff2` 是由 TeX Gyre Pagella 改製的四個字型，適用同一份 GUST Font License。改動：外框轉成 TrueType；行的上下緣、字距與部分符號的寬度調整成和 macOS 的 Palatino 相同；重做小型大寫與下標數字；移除 ff 類連字。不含 Palatino 的任何字形。改製步驟見 `tools/fonts/build_latin.py`，未改動的原版可從 <https://www.gust.org.pl/projects/e-foundry/tex-gyre/pagella> 取得。

## 不隨軟體散布的元件

REVTeX 真實編譯用的 TeXlyre BusyTeX 引擎包不在這個 repository 或安裝檔裡，使用者依 [docs/REVTeX-ENGINE.zh-TW.md](docs/REVTeX-ENGINE.zh-TW.md) 從上游取得，授權由上游決定。

## 臺灣論文模板與機構欄位

內建的學校、系所、封面標誌與格式是可以修改的範例，標誌的權利屬於該校。正式提交前請對照學校當年度的規範。
