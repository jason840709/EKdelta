export default async function run() {
  const md = "甲乙";
  files.push({id:'image-switch',name:'image-switch.md',content:md});
  switchFile('image-switch');
  const check = want => { if (serialize() !== want) throw Error(JSON.stringify({want, got:serialize()})); };
  settings.imgMode='embed';
  const data='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9kAAAAASUVORK5CYII=';
  const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'圖.png',{type:'image/png'});
  files.push({id:'other',name:'另一份.md',content:'丙丁'});
  activate(0,1);
  const pending=handleImageFiles([file],'貼圖');
  switchFile('other');
  await pending;
  check('丙丁');
  switchFile('image-switch');
  activate(0,1);
  await handleImageFiles([file],'貼圖');
  check('甲![圖](data:image/png;base64,'+data+')乙');
  cmdUndo();check(md);
}
