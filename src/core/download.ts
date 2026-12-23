/* 把內容存成下載檔。content 可以是一整串，也可以是依序接起來的好幾段。 */
export function download(name, mime, content){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(Array.isArray(content) ? content : [content], { type: mime }));
  a.download = name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
