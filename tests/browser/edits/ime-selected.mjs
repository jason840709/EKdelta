export default async function run() {
  const md = "前**甲乙丙**後";
  files.push({id:'ime-selected',name:'ime-selected.md',content:md});
  switchFile('ime-selected');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  editor.focus();
  setCaretRange(editor.children[0].querySelector('[data-si]'),1,2);
  editor.dispatchEvent(new CompositionEvent('compositionstart',{data:'乙',bubbles:true}));
  document.execCommand('insertText',false,'注');
  editor.dispatchEvent(new CompositionEvent('compositionend',{data:'注',bubbles:true}));
  check('前**甲注丙**後');
  cmdUndo();check(md);
  cmdRedo();check('前**甲注丙**後');
}
