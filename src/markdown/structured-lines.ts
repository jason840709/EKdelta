import { blocks } from '../core/state.ts';
import { Markdown } from './engine.ts';

// 勾選框在正文前面。正文中的 [x] 可能是連結文字，不能優先尋找已勾選的記號。
export function toggleTaskMarker(raw: string){
  return raw.replace(/\[([ xX])\]/, (_, state) => state === ' ' ? '[x]' : '[ ]');
}

/* CP152：清單與引言是「結構化單行區塊」。模型仍保存標準 Markdown，
   但日常輸入只編輯內容根節點，marker／引用框始終保持渲染。 */
export function structuredIndentColumns(s){
  let n = 0;
  for (const ch of String(s == null ? '' : s)) n += ch === '\t' ? 2 : 1;
  return n;
}
export function structuredBlockParts(raw){
  raw = String(raw == null ? '' : raw);
  let m = raw.match(/^(>\s?)(.*)$/);
  if (m) return { type:'quote', isList:false, prefix:m[1], content:m[2], contentStart:m[1].length,
                  nextPrefix:'> ', indent:'', depth:0, number:null };
  m = raw.match(/^(\s*)([-*+])\s+\[([ xX])\]\s+(.*)$/);
  if (m){
    const prefix = raw.slice(0, raw.length - m[4].length); // exact raw separator, including tabs/multiple spaces
    return { type:'task', isList:true, prefix, content:m[4], contentStart:prefix.length,
             nextPrefix:m[1] + m[2] + ' [ ] ', indent:m[1], depth:Math.floor(structuredIndentColumns(m[1])/2),
             bullet:m[2], checked:m[3].toLowerCase()==='x', number:null };
  }
  m = raw.match(/^(\s*)([-*+])\s+(.*)$/);
  if (m){
    const prefix = raw.slice(0, raw.length - m[3].length);
    return { type:'ul', isList:true, prefix, content:m[3], contentStart:prefix.length,
             nextPrefix:prefix, indent:m[1], depth:Math.floor(structuredIndentColumns(m[1])/2),
             bullet:m[2], number:null };
  }
  m = raw.match(/^(\s*)(\d+)([.)])\s+(.*)$/);
  if (m){
    const num = Math.max(1, Number(m[2]) || 1), marker=m[3], prefix = raw.slice(0, raw.length - m[4].length);
    return { type:'ol', isList:true, prefix, content:m[4], contentStart:prefix.length,
             nextPrefix:m[1] + (num + 1) + marker + ' ', indent:m[1], depth:Math.floor(structuredIndentColumns(m[1])/2),
             number:num, marker };
  }
  return null;
}
/* CP154：清單階層與編號由 canonical blocks[] 推導；DOM 僅是投影。
   同一連續清單區域內，ordered sibling 依父項目分組重新編號；新縮排的第一個子項從 1
   開始，因此 Blackout 的第二層一定從 a. 起，不會沿用原本的 2. 變成 b.。 */
export function structuredSetOrderedNumber(raw, n){
  return String(raw == null ? '' : raw).replace(/^(\s*)\d+([.)]\s+)/, '$1' + Math.max(1,Number(n)||1) + '$2');
}
export function structuredListBounds(i){
  if (!(structuredBlockParts(blocks[i] ?? '') || {}).isList) return null;
  let a=i,b=i;
  while (a>0 && (structuredBlockParts(blocks[a-1] ?? '') || {}).isList) a--;
  while (b+1<blocks.length && (structuredBlockParts(blocks[b+1] ?? '') || {}).isList) b++;
  return {start:a,end:b};
}
export function structuredListSubtreeEnd(i){
  const p=structuredBlockParts(blocks[i] ?? '');
  if (!p || !p.isList) return i;
  let e=i;
  for (let j=i+1;j<blocks.length;j++){
    const q=structuredBlockParts(blocks[j] ?? '');
    if (!q || !q.isList || q.depth<=p.depth) break;
    e=j;
  }
  return e;
}
export function structuredPreviousListSibling(i, depth){
  const b=structuredListBounds(i); if(!b)return -1;
  for(let j=i-1;j>=b.start;j--){
    const q=structuredBlockParts(blocks[j] ?? '');
    if(!q||!q.isList)break;
    if(q.depth<depth)break;
    if(q.depth===depth)return j;
  }
  return -1;
}
export function structuredNormalizeOrderedRegion(anchor){
  const b=structuredListBounds(anchor); if(!b)return null;
  const states=[],ancestors=[];
  for(let i=b.start;i<=b.end;i++){
    let p=structuredBlockParts(blocks[i] ?? '');
    if(!p||!p.isList)continue;
    const d=p.depth;
    states.length=d+1; ancestors.length=d+1;
    const parent=d>0?(ancestors[d-1]??-1):-1;
    if(p.type==='ol'){
      let st=states[d];
      if(!st||st.parent!==parent||st.type!=='ol') st=states[d]={parent,type:'ol',next:Math.max(1,p.number||1)};
      const want=st.next++;
      const next=structuredSetOrderedNumber(blocks[i],want);
      if(next!==blocks[i])blocks[i]=next;
    }else states[d]={parent,type:p.type,next:1};
    ancestors[d]=i;
  }
  return b;
}
export function structuredEditRoot(el, type){
  if (!el) return null;
  if (type === 'quote') return el.querySelector('.md-quote .md-p');
  if (type === 'task') return el.querySelector('.task-text');
  /* CP161：list item 內 heading 的可編輯根節點是 heading 本身，避免局部編輯
     把 span 插到 li 外層後遺失字級／粗體；普通清單仍回傳 li。 */
  if (type === 'ul' || type === 'ol') return el.querySelector('.md-list-heading') || el.querySelector('li');
  return null;
}
export function structuredInlineHTML(text){
  const html = Markdown.inlineMD(text);
  return html || '<span class="struct-empty-anchor" data-struct-empty-line="1">​</span>';
}
