import { caMdToTex } from '../commands/copy-as.ts';
import { download } from '../core/download.ts';
import { TT, activeFile, toast } from '../core/i18n.ts';
import { Journal } from '../core/services/journal.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { settings } from '../core/state.ts';
import { losslessActiveNormalized } from '../document/lossless-bridge.ts';
import { containerAst } from '../editor/containers/setup.ts';
import { isRevtexTheme, normalizeRevtexSettings } from '../markdown/revtex/options.ts';
import { commitCurrent } from '../storage/workspace.ts';

/* ===== CP58:匯出 LaTeX(.tex) =====
   站在 CP55 已驗證的 caMdToTex 上:serialize 後全文 → TeX 本體 → caTexDoc 包
   documentclass+套件前導 → download 下載 .tex。
   caUsedPkgs 掃 TeX 本體按需開套件(固定順序,xcolor 先於 soul、hyperref 殿後):
   amsmath/amssymb 常備;\\includegraphics→graphicx;\\hl→xcolor+soul(附 \\sethlcolor);
   \\sout→ulem([normalem] 免 \\emph 被改成底線);CJK 字元→xeCJK(首行註解提醒 XeLaTeX 編譯);
   \\href→hyperref。純函式 caUsedPkgs/caTexDoc 行式抽取供 t19 離線測。 */
export function caUsedPkgs(body){
  const b = String(body == null ? '' : body);
  const out = ['amsmath', 'amssymb'];
  if (b.indexOf('\\includegraphics') >= 0) out.push('graphicx');
  if (b.indexOf('\\hl{') >= 0){ out.push('xcolor'); out.push('soul'); }
  if (b.indexOf('\\sout{') >= 0) out.push('ulem');
  if (b.indexOf('\\toprule') >= 0) out.push('booktabs');   // CP62
  if (b.indexOf('\\begin{lstlisting}') >= 0) out.push('listings');   // CP64
  if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(b)) out.push('xeCJK');
  if (b.indexOf('\\href{') >= 0) out.push('hyperref');
  return out;
}
export function caTexDoc(body){
  const pk = caUsedPkgs(body);
  const L = [];
  L.push('% 由 EKdelta 匯出' + (pk.indexOf('xeCJK') >= 0 ? ';內含 CJK,請以 XeLaTeX 編譯' : ''));
  L.push('\\documentclass[12pt]{article}');
  pk.forEach(function(p){
    L.push(p === 'ulem' ? '\\usepackage[normalem]{ulem}' : '\\usepackage{' + p + '}');
  });
  if (pk.indexOf('soul') >= 0) L.push('\\sethlcolor{yellow}');
  L.push('');
  L.push('\\begin{document}');
  L.push('');
  L.push(String(body == null ? '' : body));
  L.push('');
  L.push('\\end{document}');
  return L.join(String.fromCharCode(10));
}
export function exportTexBase(){
  commitCurrent();
  const f = activeFile();
  const doc = caTexDoc(caMdToTex(losslessActiveNormalized(), { booktabs: !!settings.texBooktabs, listings: !!settings.texListings }));
  download(f.name.replace(/\.(md|markdown|txt)$/i, '') + '.tex', 'application/x-tex', doc);
  toast(TT('已匯出 LaTeX(.tex)','Exported LaTeX (.tex)'));
}
export function exportMD(){
  commitCurrent();
  const f = activeFile();
  download(f.name, 'text/markdown', f.content);
  toast('已匯出 Markdown');
}
export const MD_EXPORT_CSS = `body{max-width:820px;margin:40px auto;padding:0 24px;font-family:-apple-system,"PingFang TC","Segoe UI",sans-serif;font-size:16px;line-height:1.65;color:#333}
h1,h2,h3,h4,h5,h6{color:#1f2328;line-height:1.3;margin:1.1em 0 .5em}h1{font-size:2em;border-bottom:1px solid #eee;padding-bottom:.3em}h2{font-size:1.6em;border-bottom:1px solid #eee;padding-bottom:.25em}h3{font-size:1.3em}
blockquote{border-left:4px solid #dfe2e5;color:#6a737d;margin:.4em 0;padding:.15em 1em}
code{font-family:"SF Mono",Menlo,monospace;font-size:.86em;background:rgba(27,31,35,.05);border-radius:3px;padding:.18em .4em}
pre{background:#f6f8fa;border:1px solid #e2e1df;border-radius:5px;padding:12px 15px;overflow-x:auto}pre code{background:none;padding:0;font-size:13.5px}
table{border-collapse:collapse}th,td{border:1px solid #d0d0ce;padding:6px 13px}th{background:#f6f8fa}tr:nth-child(2n) td{background:#f6f8fa}
a{color:#4183c4;text-decoration:none}a:hover{text-decoration:underline}
hr{border:none;height:3px;background:#e2e1df;border-radius:2px;margin:1.5em 0}
mark{background:#fff3a3;padding:0 .15em;border-radius:2px}img{max-width:100%}
ul,ol{padding-left:1.9em}li.task{list-style:none;margin-left:-1.35em}li.task.done .task-text{color:#9b9b9b;text-decoration:line-through}
kbd{font-family:"SF Mono",Menlo,monospace;font-size:.82em;background:#f6f8fa;border:1px solid #d0d0ce;border-bottom-width:2px;border-radius:4px;padding:.08em .42em}
details{margin:.4em 0;padding:.3em .8em;border:1px solid #e2e1df;border-radius:6px;background:#f6f8fa}details summary{cursor:pointer;font-weight:600}
.tok-kw{color:#cf222e}.tok-str{color:#0a3069}.tok-com{color:#6e7781;font-style:italic}.tok-num{color:#0550ae}.tok-fn{color:#8250df}.tok-tag{color:#116329}.tok-attr{color:#0550ae}.tok-var{color:#953800}.tok-prop{color:#0550ae}
.mjx{font-family:"STIX Two Math","Latin Modern Math","Cambria Math","Times New Roman",Georgia,serif;font-size:1.06em;line-height:1.45;display:inline-block;vertical-align:middle;white-space:nowrap;max-width:100%}
.md-math-block{text-align:center;margin:.85em 0;overflow-x:auto;padding:3px 2px}.md-math-block .mjx{font-size:1.24em}
.mi{font-style:italic;padding:0 .015em}.mn,.mo,.mfn,.mtext,.mup{font-style:normal}
.mo.bin{padding:0 .2em}.mo.rel{padding:0 .27em}.mo.pun{padding-right:.18em}.mfn{padding:0 .12em 0 .06em}
.mrow{display:inline-block}.msp{display:inline-block}.mparen{padding:0 .02em}
.mfrac{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;padding:0 .12em;font-size:.94em;line-height:1.25}
.mfr-n{padding:.02em .25em .1em;border-bottom:1.5px solid currentColor}.mfr-d{padding:.1em .25em .02em}
.mfrac.nobar .mfr-n{border-bottom:none;padding-bottom:.02em}.mfrac.msmall{font-size:.8em}
.msqrt{display:inline-flex;align-items:stretch;vertical-align:middle;margin:0 .06em}
.mrad{align-self:stretch;flex:none;width:.6em;min-height:.95em;fill:currentColor;margin-right:-.5px;display:block}
.mrix{font-size:.62em;align-self:flex-start;margin-right:-.45em;transform:translateY(-.15em)}
.mrbody{border-top:1.5px solid currentColor;padding:.1em .2em .02em .18em}
sup.msup{font-size:.7em;vertical-align:.6em;line-height:1;margin-left:.03em}sub.msub{font-size:.7em;vertical-align:-.3em;line-height:1;margin-left:.03em}
.mss{display:inline-flex;align-items:center;vertical-align:middle}
.mssv{display:inline-flex;flex-direction:column;justify-content:center;font-size:.68em;line-height:1.25;margin-left:.06em}
.mbig{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1.05;margin:0 .14em}
.mbig .mbs,.mbig .mbb{font-size:.66em;line-height:1.2}.mbo{font-size:1.18em}.mbo.disp{font-size:1.55em;line-height:1.1}.mbo.mtxt{font-size:1em}
.mtab{display:inline-flex;flex-direction:column;vertical-align:middle;margin:0 .12em;line-height:1.35}
.mtr{display:flex;align-items:baseline}.mtd{padding:.1em .42em;display:flex;justify-content:center;min-width:.5em}
.mtd.al-l{justify-content:flex-start}.mtd.al-r{justify-content:flex-end}
.mlr{display:inline-flex;align-items:center;vertical-align:middle}
.mdel{display:inline-block;transform:scaleY(calc(var(--dh,1)*.58 + .48));transform-origin:center;font-weight:300;padding:0 .1em}
.macc{display:inline-flex;flex-direction:column;align-items:center;line-height:1.1}
.mam{font-size:.8em;height:.52em;display:flex;align-items:flex-end;transform:translateY(.1em)}.mam.mvec{font-size:.55em;transform:translateY(-.05em)}
.ovl{border-top:1.5px solid currentColor;padding-top:.1em}.unl{border-bottom:1.5px solid currentColor;padding-bottom:.08em}
.mboxed{border:1px solid currentColor;border-radius:2px;padding:.15em .35em;margin:0 .1em}
.mtext{font-family:inherit;font-size:.94em}.mup .mi{font-style:normal}.mbf,.mbf .mi{font-weight:700}
.mnotwrap{position:relative;display:inline-block}.mnotwrap::after{content:'∕';position:absolute;left:50%;top:50%;transform:translate(-50%,-54%) scale(1.15)}
.mlines{display:inline-flex;flex-direction:column;gap:.3em;align-items:center}
.merr{color:#e0443e;font-family:Menlo,monospace;font-size:.85em;background:rgba(224,68,62,.09);border-radius:3px;padding:0 .22em}
.math-error{display:inline-block;color:#e0443e;font-family:Menlo,monospace;font-size:.86em;background:rgba(224,68,62,.07);border:1px dashed rgba(224,68,62,.4);border-radius:4px;padding:.1em .4em;white-space:pre-wrap}`;
export function exportHTML(){
  commitCurrent();
  const f = activeFile();
  const body = containerAst.exportHTMLBody(losslessActiveNormalized());
  const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><title>${escapeHtml(f.name)}</title><style>${MD_EXPORT_CSS}</style></head><body>\n${body}\n</body></html>`;
  download(f.name.replace(/\.(md|markdown|txt)$/i,'') + '.html', 'text/html', html);
  toast('已匯出 HTML');
}

/* 1.2.6：舊發射器退役。
   以前這裡是第二套 Markdown → REVTeX 轉換（以 caMdToTex 為底），與國際論文發射器
   （18.js）規則不同；「匯出 LaTeX」「.zip 專案的底稿」「TeX 校樣面板」走這裡，
   右側預覽走 18.js，同一份稿子因此有好幾種不同的 main.tex（1.2.6 徹查 C 報告 1.1）。
   現在所有流程都呼叫唯一入口 __CP171__.need('emit').mainTex()。這兩個名稱保留，
   因為 __CP163_REVTEX__.exportTex、__CP164_REVTEX__.exportTex 等外部 API 還在用。 */
export function cp171MainTexOut(md,opts){
  const K=Journal,E=K&&typeof K.need==='function'?K.need('emit'):null;
  if(!E||typeof E.mainTex!=='function')throw new Error(TT('國際論文發射器未載入，無法產生 main.tex。','The international-paper emitter is not loaded; main.tex cannot be produced.'));
  return E.mainTex(String(md||''),Object.assign({settings},opts||{}));
}
export function revtexTexDocument(md,purpose?){
  normalizeRevtexSettings();
  return cp171MainTexOut(md,{purpose:purpose==='preview'?'preview':'submission'}).tex;
}

export function exportTex(){
  /* 1.2.6：國際論文模式（右側 PDF 面板開著，主題是一般 Markdown）以前會走一般 article 的
     LaTeX 匯出，拿到的根本不是 REVTeX。現在 REVTeX 主題或國際論文模式都用唯一入口。 */
  const intl=!!(Journal&&typeof Journal.isIntlMode==='function'&&Journal.isIntlMode());
  if(!isRevtexTheme()&&!intl)return exportTexBase();
  commitCurrent();normalizeRevtexSettings();
  const f=activeFile(),out=cp171MainTexOut(losslessActiveNormalized(),{purpose:'submission'});
  download(f.name.replace(/\.(md|markdown|txt)$/i,'')+'.tex','application/x-tex',out.tex);
  toast(TT('已匯出 REVTeX 4.2 LaTeX (.tex)','Exported REVTeX 4.2 LaTeX (.tex)')+(out.warnings&&out.warnings.length?TT('（有 '+out.warnings.length+' 則提醒，見右側狀態列）',' ('+out.warnings.length+' note(s); see the right-hand status line)'):''));
}
