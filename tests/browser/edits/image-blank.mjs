/* 編輯中拖到稿件下方，不能沿用剛才的游標。 */
export default async function run() {
  const md = '甲乙\n\n尾';
  files.push({ id: 'blank-drop', name: 'blank.md', content: md }); switchFile('blank-drop');
  activate(0, 1);
  const rect = scroller.getBoundingClientRect(), x = rect.left + 20, y = rect.bottom - 30;
  const t = new DataTransfer(), canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  t.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], '圖.png', { type: 'image/png' }));
  settings.imgMode = 'embed';
  document.elementFromPoint(x, y).dispatchEvent(new DragEvent('drop', { clientX: x, clientY: y, dataTransfer: t, bubbles: true, cancelable: true }));
  await new Promise(resolve => setTimeout(resolve, 120));
  const got = serialize().replace(/!\[圖\]\(data:image[^)]*\)/g, '圖');
  if (got !== md + '\n圖') throw Error(got);
  cmdUndo();
  if (serialize() !== md) throw Error('拖放後復原不符');
}
