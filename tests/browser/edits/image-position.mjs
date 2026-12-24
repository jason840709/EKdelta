/* 圖片還在讀取時繼續打字、移到別段、刪掉前面的段落：圖仍在貼上那一刻的地方，期間打的字和游標都照舊。 */
export default async function run() {
  settings.imgMode = 'embed';
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
  const file = new File([await new Promise((r) => canvas.toBlob(r))], '圖.png', { type: 'image/png' }), wait = (n) => new Promise((r) => setTimeout(r, n)), arrived = async () => { for (let n = 0; n < 100 && !serialize().includes('](data:image'); n++) await wait(30); await wait(30); };
  const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function (f) { setTimeout(() => read.call(this, f), 120); };   // 讀圖慢一點
  const type = (text) => { if (document.activeElement.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, text); };
  const shown = () => serialize().replace(/!\[圖\]\(data:image[^)]*\)/g, '〔圖〕'), md = '甲乙\n\n丙丁\n\n戊己', wrong = [];
  const cases = {
    移到別段: [() => { deactivate(true); activate(2, 1); }, '甲〔圖〕乙\n\n丙丁\n\n戊己', '丙Ｚ丁'],
    繼續打字: [() => type('字'), '甲〔圖〕字乙\n\n丙丁\n\n戊己', '〔圖〕字Ｚ乙'],
    移到別段打字: [() => { deactivate(true); activate(4, 1); type('字'); }, '甲〔圖〕乙\n\n丙丁\n\n戊字己', '戊字Ｚ己'],
    前面加一段: [() => { deactivate(true); insertBlockAfter(0, '新'); onEdited(); }, '甲〔圖〕乙\n新\n\n丙丁\n\n戊己', null],
  };
  for (const [name, [meanwhile, want, typed]] of Object.entries(cases)) {
    const id = 'position' + files.length; files.push({ id, name: 'image.md', content: md }); switchFile(id); editor.focus(); activate(0, 1);
    const data = new DataTransfer(); data.items.add(file); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await wait(20); meanwhile(); await arrived();
    if (shown() !== want) wrong.push({ name, want, got: shown() });
    else if (typed) { type('Ｚ'); if (!shown().includes(typed)) wrong.push({ name: name + '：接著打字', want: typed, got: shown() }); }
  }
  /* 選到的字這期間被改過：不刪，圖放在它前面 */
  const id = 'picked'; files.push({ id, name: 'image.md', content: md }); switchFile(id); editor.focus(); activate(2, 0); setCaretRange(editor.children[2], 0, 2);
  const data = new DataTransfer(); data.items.add(file); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  await wait(20); setCaret(editor.children[2], 1); type('改'); await arrived();
  if (shown() !== '甲乙\n\n〔圖〕丙改丁\n\n戊己') wrong.push({ name: '選到的字被改過', got: shown() });
  /* 注音打到一半時圖讀好了：等這個字選完才放，組字不會被打斷 */
  { const id = 'compose'; files.push({ id, name: 'image.md', content: md }); switchFile(id); editor.focus(); activate(0, 1);
    const data = new DataTransfer(); data.items.add(file); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await wait(20); editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' })); await wait(400);
    if (shown() !== md) wrong.push({ name: '組字中就放了圖', got: shown() });
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' })); await arrived();
    if (shown() !== '甲〔圖〕乙\n\n丙丁\n\n戊己') wrong.push({ name: '選完字之後', got: shown() }); }
  FileReader.prototype.readAsDataURL = read;
  if (wrong.length) throw Error(JSON.stringify(wrong));
}
