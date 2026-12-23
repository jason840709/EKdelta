/* 辨認程式碼圍欄的開頭。 */
export function rawIntegrityFenceInfo(line){
  const m=String(line).match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  return m ? {ch:m[1][0],len:m[1].length,tail:m[2]} : null;
}
