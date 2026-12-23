/* 游標在清單或引言的哪一層。 */
import { blocks } from '../../core/state.ts';
import { cp162Ast, cp162LineSegment } from '../../markdown/containers/parse.ts';

/* CP162C2 — Container-aware container-aware Enter/Backspace transactions.
   Direct compatibility purpose: loose list continuations and omitted-marker quote
   continuations remain editable without losing their Markdown container meaning. */
export let cp162C2EditContext=null;
function cp162C2Seg(line){return line?cp162LineSegment(line):null;}
export function cp162C2ContextForPoint(p){
  if(!p||!cp162Ast)return null;
  let best=null;
  const walk=(n,path)=>{
    const next=path.concat(n);let hit=null;
    for(const line of n.lines||[]){if(line.record.index!==p.i)continue;const s=cp162C2Seg(line);if(s){if(p.off>=s.localStart&&p.off<=s.localEnd){hit={line,seg:s};break;}if(!hit)hit={line,seg:s};}}
    if(hit)best={node:n,path:next,line:hit.line,seg:hit.seg};
    for(const c of n.children||[])if(c.lines.length&&c.lines[0].record.index<=p.i&&c.lines[c.lines.length-1].record.index>=p.i)walk(c,next);
  };
  walk(cp162Ast,[]);if(!best)return null;
  const path=best.path,rev=path.slice().reverse();
  const paragraph=rev.find(n=>n.type==='paragraph')||null;
  const blank=rev.find(n=>n.type==='blank')||null;
  const leaf=paragraph||blank||best.node;
  const ownerIndex=(()=>{const at=path.lastIndexOf(leaf);for(let k=at-1;k>=0;k--)if(path[k].type==='blockquote'||path[k].type==='list_item')return k;return -1;})();
  const owner=ownerIndex>=0?path[ownerIndex]:null;
  const listItem=rev.find(n=>n.type==='list_item')||null;
  const listIndex=listItem?path.lastIndexOf(listItem)-1:-1;
  const list=listIndex>=0&&path[listIndex]&&path[listIndex].type==='list'?path[listIndex]:null;
  const outerListItem=listIndex>0?path.slice(0,listIndex).reverse().find(n=>n.type==='list_item')||null:null;
  const quote=rev.find(n=>n.type==='blockquote')||null;
  const sourceLines=(paragraph&&paragraph.lines&&paragraph.lines.length?paragraph.lines:(blank&&blank.lines)||[best.line]).map(line=>{const s=cp162C2Seg(line);return {i:s.blockIndex,start:s.localStart,end:s.localEnd};});
  const linePos=Math.max(0,sourceLines.findIndex(x=>x.i===p.i));
  let quotePrefix='';
  if(quote&&sourceLines.length){const x=sourceLines[0],r=blocks[x.i]??'';quotePrefix=r.slice(0,x.start);}
  if(quote&&!quotePrefix){for(const line of quote.lines||[]){const s=cp162C2Seg(line),r=s?(blocks[s.blockIndex]??''):'';const m=r.match(/^([ \t]*(?:>\s*)+)/);if(m){quotePrefix=m[1].endsWith(' ')?m[1]:m[1]+' ';break;}}}
  const itemPos=list&&listItem?list.children.indexOf(listItem):-1;
  return {
    i:p.i,off:p.off,nodeId:best.node.id,leafType:leaf.type,ownerType:owner&&owner.type,
    lineStart:sourceLines[linePos]?.start??best.seg.localStart,lineEnd:sourceLines[linePos]?.end??best.seg.localEnd,
    paragraphId:paragraph&&paragraph.id,paragraphLines:sourceLines,paragraphLinePos:linePos,
    listItemId:listItem&&listItem.id,listItemStart:listItem?.blockRange?.start??-1,listItemEnd:listItem?.blockRange?.end??-1,
    listItemMeta:listItem?{...(listItem.meta||{})}:null,listId:list&&list.id,listKind:list?.meta?.kind||null,listItemPos:itemPos,
    outerListItemId:outerListItem&&outerListItem.id,outerListItemStart:outerListItem?.blockRange?.start??-1,
    quoteId:quote&&quote.id,quotePrefix:quotePrefix||'> ',quoteStart:quote?.blockRange?.start??-1,quoteEnd:quote?.blockRange?.end??-1,
    synthetic:null
  };
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCp162C2EditContext(value) { cp162C2EditContext = value; return value; }
