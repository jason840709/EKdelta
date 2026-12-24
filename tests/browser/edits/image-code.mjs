/* 在程式碼或獨立公式中拖放，一律另起一段。圖片無法內嵌時連空段也不留。 */
export default async function run() {
  settings.imgMode = 'embed';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  for (const raw of ['```js\n甲乙\n```', '$$\nx\n$$']) for (const active of [true, false]) for (const large of [false, true]) {
    const md = raw + '\n\n尾', id = 'code-drop' + files.length;
    files.push({ id, name: 'code.md', content: md }); switchFile(id);
    if (active) activate(0, raw.indexOf('\n') + 1);
    const b = editor.children[0].getBoundingClientRect(), x = b.left + 25, y = b.top + b.height / 2;
    const data = new DataTransfer();
    data.items.add(new File([blob, new Uint8Array(large ? 1600000 : 0)], '圖.png', { type: 'image/png' }));
    document.elementFromPoint(x, y).dispatchEvent(new DragEvent('drop', { clientX: x, clientY: y, dataTransfer: data, bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 100));
    const got = serialize().replace(/!\[圖\]\(data:image[^)]*\)/g, '圖');
    if (got !== (large ? md : raw + '\n圖\n\n尾')) throw Error(JSON.stringify({ got, raw, active, large }));
    if (!large) { cmdUndo(); if (serialize() !== md) throw Error('拖放後復原留下空段'); }
  }
}
