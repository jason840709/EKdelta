// End-to-end from the desktop host through the real packaged TeX engine.
'use strict';
const {compile} = require('../../desktop/src/journal');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../../desktop/resources/journal/linux-x64');
const job = {
  mainTex: String.raw`\documentclass[aps,prl,reprint]{revtex4-2}
\usepackage{amsmath}
\usepackage{amssymb}
\usepackage{graphicx}
\begin{document}
\title{Ripples}
\author{Chen}
\affiliation{Lab}
\maketitle
An independent test of the ripple equation $E=mc^2$ \cite{water}.
\includegraphics[width=2cm]{ripple.png}
\bibliographystyle{apsrev4-2}
\bibliography{pond}
\end{document}
`,
  files: [
    {path:'ripple.png',bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAAE0lEQVR4nGNgYPhPBBpVNAgVAQDcoY9xnYBDRgAAAABJRU5ErkJggg==', 'base64')},
    {path:'pond.bib',bytes:Buffer.from('@article{water,author={Ira Pond},title={Still waters},journal={Lakes},year={2026},volume={1},pages={42}}')}
  ]
};
(async () => {
  const {signal} = new AbortController();
  for (const name of ['../escaped.png', '/root.png', 'main.pdf', 'x//f.bib', 'evil.cls', 'a/.hidden.png'])
    await assert.rejects(compile(root, { ...job, files:[{path:name,bytes:Buffer.from('x')}] }, signal), /附件路徑/);
  const {ok, pdf, log} = await compile(root,job,signal);
  assert(ok, log.slice(-2000));
  const read = (tool,...args) => execFileSync(tool,[...args,'-'],{input:pdf,encoding:'utf8'});
  const text = execFileSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});
  assert.match(text,/Ripples/);
  assert.match(text,/I\. Pond, Lakes 1, 42 \(2026\)/);
  assert.match(read('pdfimages','-list'),/image\s+12\s+12/);
  console.log('Custom REVTeX + PNG + BibTeX, invalid path refusals OK:',pdf.length,'bytes');
})().catch(e => { console.error(e); process.exitCode=1; });
