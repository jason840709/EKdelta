/* 速度測試用的合成稿件。內容固定，兩個版本拿到的完全一樣。 */
const sentence = (i) => ['量測**局部電子態密度**時，樣品表面必須先退火。', '取 $dI/dV$ 對偏壓作圖，可以看到能隙邊緣 $\\Delta_{' + (i % 9) + '}$。', '設定值寫在 `config.ini`，詳見[說明](https://example.com/' + i + ')。',
  'The tip was held at 4.2 K during the scan.', '背景以二次多項式扣除後，殘差小於 *百分之三*。', '這一段沒有任何格式，只是一般的中文敘述，用來模擬最常見的內文。'][i % 6];
const paragraph = (i) => Array.from({ length: 2 + (i % 4) }, (_, k) => sentence(i * 7 + k)).join('');
export function notes(length) {
  const out = [];
  for (let i = 0, n = 0; n < length; i++) {
    const kind = i % 25;
    const block = kind === 0 ? `## 第 ${i / 25 + 1} 節 量測紀錄` : kind === 7 ? `- 第一項 ${i}\n- 第二項 **重點**\n  - 子項目 $x_${i % 9}$` : kind === 11 ? `| 樣品 | 溫度 | 能隙 |\n| --- | :-: | --: |\n| A${i} | 4.2 | 1.${i % 9} |\n| B${i} | 77 | 0.${i % 9} |`
      : kind === 15 ? '```python\nfor k in range(' + i + '):\n    print(k)\n```' : kind === 19 ? `$$\nE_{${i}} = \\sum_{k} \\frac{\\hbar^2 k^2}{2m}\n$$` : kind === 22 ? `> 引言第 ${i} 句\n> ${sentence(i)}` : paragraph(i);
    out.push(block); n += block.length + 2;
  }
  return out.join('\n\n') + '\n';
}
/** 臺灣論文：在內建模板的結論前插入正文，約 200 頁。 */
export function thesisBody(chapters = 10) {
  const out = [];
  for (let c = 1, i = 0; c <= chapters; c++) {
    out.push(`# 第 ${c} 部分的研究方法`);
    for (let s = 1; s <= 6; s++) {
      out.push(`## 實驗步驟 ${c}.${s}`);
      for (let k = 0; k < 12; k++, i++) out.push(k === 5 ? `$$\nG_{${i}}(V) = \\int \\rho(E) f(E) \\, dE\n$$` : k === 9 ? `| 參數 | 數值 |\n| --- | --- |\n| 偏壓 | ${i} mV |\n| 電流 | ${i % 7} nA |` : paragraph(i) + paragraph(i + 3));
    }
  }
  return out.join('\n\n');
}
/** 國際論文：內建模板的正文重複，圖表與公式編號各自不同。 */
export function journalBody(sections = 60) {
  return Array.from({ length: sections }, (_, i) => `## Transport regime ${i}\n\n` + Array.from({ length: 6 }, (_, k) => `The conductance **scales** as $G \\propto T^{${k}}$ below ${i + 1} K [@ref${i % 5}], consistent with \`model-${k}\` and with Eq. (${i}). We attribute the residual to *thermal drift* of the tip.`).join('\n\n') + `\n\n$$\nI_{${i}} = \\frac{e}{h} \\int T(E) dE\n$$`).join('\n\n');
}
