# 內嵌字型怎麼來的

平常不必重做，成品已經放在 `src/assets/fonts/`。要改字型時：

```sh
/opt/anaconda3/bin/python -B tools/fonts/build_latin.py src/assets/fonts    # 需要 macOS（參考它的 Palatino）
```

- 需要 `fonttools` 與 `brotli`。
- 中文字型不內嵌（2026-12-24 Jason 決定）：檔案會多 23 MB，而中文字一律一個字寬，換字型不影響換行。
- 做完跑 `npm run test:golden`、`test:ratio`、`test:safari`。字寬或字距只要差一點，換行就會變。
