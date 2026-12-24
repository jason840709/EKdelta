/* 從畫面讀回目前的文件全文，包含還沒提交的局部輸入。 */
import { cp162DEdit, editContextValid, mathEditEl, mathEditInfo } from '../core/edit-state.ts';
import { activeIndex, blocks, composing, editor } from '../core/state.ts';
import { inlineBodyBounds } from '../markdown/format/delimiters.ts';

/* Read the open local input without committing its DOM or moving the caret.
   The international preview already used this assembly rule; saving and
   exporting must see the same current text. Context validation prevents a
   stale host from being applied to another file, block or newer source. */
export function pendingLocalEditSource(){
  try{
    if(typeof composing!=='undefined'&&composing)return null;
    if(typeof mathEditEl==='undefined'||!mathEditEl||!mathEditEl.isConnected)return null;
    if(typeof mathEditInfo==='undefined'||!mathEditInfo)return null;
    const info=mathEditInfo,i=info.i;
    if(typeof blocks==='undefined'||!Array.isArray(blocks)||!Number.isInteger(i)||i<0||i>=blocks.length)return null;
    if(typeof editor==='undefined'||!info.blockEl||!info.blockEl.isConnected||editor.children[i]!==info.blockEl)return null;
    if(typeof editContextValid==='function'&&!editContextValid(info,i))return null;
    const raw=String(info.raw==null?'':info.raw),start=info.start,end=info.end;
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>raw.length)return null;
    let from=start,txt;
    if(info.isIl)txt=mathEditEl.textContent;
    else{
      txt=typeof structuredLocalText==='function'?structuredLocalText(mathEditEl,info):mathEditEl.textContent;
      if(info.isPlain&&typeof inlineBodyBounds==='function'){
        const b=inlineBodyBounds(raw);if(b&&Number.isFinite(b.s))from=Math.max(from,b.s);
      }
    }
    const text=raw.slice(0,from)+String(txt==null?'':txt)+raw.slice(end);
    if(raw!==String(blocks[i])&&text!==String(blocks[i]))return null;
    return {i,text,changed:text!==String(blocks[i])};
  }catch(_){return null;}
}
/** 全文，包含正在編輯、還沒寫回 blocks 的輸入。asBlocks 為 true 時改回傳一段一段的新陣列。 */
export function serialize(asBlocks?): any{
  const arr = blocks.slice();
  if(!cp162DEdit){
    if (activeIndex >= 0 && editor.children[activeIndex])
      arr[activeIndex] = getRawText(editor.children[activeIndex]);
    const pending=pendingLocalEditSource();if(pending)arr[pending.i]=pending.text;
  }
  return asBlocks===true?arr:arr.join('\n');
}
export const currentBlocks = (): string[] => serialize(true);
/* 從 DOM 讀回原始文字(<br>/巢狀 div 轉換為換行) */
export function getRawText(el){
  if (el.childNodes.length === 1 && el.firstChild.nodeName === 'BR') return '';   // 字全部刪光時瀏覽器自己放的，不是使用者的換行
  let s = '';
  (function walk(n){
    for (const c of n.childNodes){
      if (c.nodeType === 3) s += c.data;
      else if (c.nodeName === 'BR'){ if (!('lineEnd' in (c.dataset ?? {}))) s += '\n'; }   // 見 core/caret.ts 的 showLastLine()
      else {
        if (/^(DIV|P)$/.test(c.nodeName) && s && !s.endsWith('\n')) s += '\n';
        walk(c);
      }
    }
  })(el);
  return s.replace(/\u200b/g,'');
}
/* CP152：空結構編輯宿主用零寬字元提供穩定文字節點。讀取模型與計算 raw caret 時必須剔除它。 */
export function structuredLocalText(el, info){
  const t = el ? (el.textContent || '') : '';
  if (el && el.dataset.guard) return t.replace('\u200b', '');   // 輸入那一瞬間墊的字，見 input/selection-edit.ts
  return info && info.structType ? t.replace(/​/g, '') : t;
}
