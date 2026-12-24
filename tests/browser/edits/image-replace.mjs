/* 圖片讀取失敗不能刪字，成功則用一次復原還原被換掉的字。 */
export default async function run() {
  const md = '甲乙丙', canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  settings.imgMode = 'embed';
  for (const kind of ['過大', '一般', '原稿']) {
    files.push({ id: kind, name: 'paste.md', content: md }); switchFile(kind); editor.focus();
    if (kind === '原稿') activate(0, 1);
    setCaretRange(editor.children[0], 1, 2);
    const data = new DataTransfer();
    data.items.add(new File([blob, new Uint8Array(kind === '過大' ? 1600000 : 0)], '圖.png', { type: 'image/png' }));
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 120));
    if (kind !== '過大') {
      if (!/^甲!\[圖\]\(data:image\/png;base64,[^)]+\)丙$/.test(serialize())) throw Error(kind + '貼圖錯位 ' + serialize());
      cmdUndo();
    }
    if (serialize() !== md) throw Error(kind + '遺失原文 ' + serialize());
  }
}
