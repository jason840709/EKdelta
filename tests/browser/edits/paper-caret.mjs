export default async function run() {
  const md = "甲乙丙丁";
  files.push({id:'paper-caret',name:'paper-caret.md',content:md});
  switchFile('paper-caret');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  for (const mode of ['paper','twthesis']){
    __CP170B_THEME_MODE__.setMode(mode);
    await new Promise(requestAnimationFrame);
    openPaperEdit(0,1);
    openPaperEdit(0,3);
    await new Promise(requestAnimationFrame);
    const ta = document.querySelector('#pe-text');
    if (document.activeElement !== ta) throw Error('浮動編輯框沒有焦點');
    document.execCommand('insertText',false,'X');
    commitPaperEdit();
    check('甲乙丙X丁');
    cmdUndo();check(md);
  }
}
