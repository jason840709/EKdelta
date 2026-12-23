/* 一次重畫連續的幾個段落（例如整個清單重新編號之後）。 */
import { blocks, editor, setActiveIndex, setSuppressSel, suppressSel } from '../core/state.ts';
import { renderBlockHTML } from '../markdown/render.ts';

export function structuredRerenderBounds(b){
  if(!b)return;
  setSuppressSel(suppressSel + 1);
  for(let i=b.start;i<=b.end;i++){
    const el=editor.children[i]; if(!el)continue;
    el.className='block'; el.innerHTML=renderBlockHTML(blocks[i] ?? '');
  }
  setActiveIndex(-1);
  requestAnimationFrame(()=>setSuppressSel(Math.max(0,suppressSel-1)));
}
