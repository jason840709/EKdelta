import { setCaret, setCaretRange } from '../core/caret.ts';
import { cp162DEdit, setCp162DEdit, tableEdit } from '../core/edit-state.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { blocks, editor, setActiveIndex } from '../core/state.ts';
import { commitMathEdit, deactivate, onEdited } from '../editor/block-lifecycle.ts';
import { cp162MouseCapture, setCp162MouseCapture } from '../editor/containers/editing.ts';
import { cp162SuspendForBlock } from '../editor/containers/projection.ts';
import { pushUndo } from '../editor/history.ts';
import { caretFromPoint, offsetInBlock, paperMappedDomToRaw, plainSegVisMap } from '../editor/rendered-mapping.ts';
import { renderSafeHtmlBlock } from '../markdown/block-render.ts';
import {
  cp162DBuildDefinition,
  cp162DFootDefParts,
  cp162DLinkDefParts,
  cp162DOrdinary,
} from '../markdown/definitions.ts';
import { parseTableModel } from '../markdown/table-syntax.ts';
import { blockType } from '../markdown/smart-typography.ts';
import {
  cp162DExactTableRaw,
  cp162DFinishEdit,
  cp162DTableSyntax,
  enterTableEdit,
  exitTableEdit,
} from './exact-table.ts';

function cp162DField(tag,cls,value){return `<${tag} class="${cls}" contenteditable="true" spellcheck="false">${escapeHtml(value)}</${tag}>`;}
function cp162DStartDefinition(i,focusClass){
  if(!cp162DOrdinary())return false;const raw=blocks[i]??'',p: any=blockType(raw)==='def_footnote'?cp162DFootDefParts(raw):cp162DLinkDefParts(raw);if(!p)return false;
  cp162DFinishEdit(true);if(tableEdit)exitTableEdit();commitMathEdit();deactivate(true);if(typeof cp162SuspendForBlock==='function')cp162SuspendForBlock(i);pushUndo();
  const el=editor.children[i];if(!el)return false;setActiveIndex(i);setCp162DEdit({kind:'definition',i,el,parts:p});el.className='block active cp162d-definition-editing';
  if(p.kind==='link')el.innerHTML=`<div class="cp162d-def-editor" data-kind="link"><span class="cp162d-fixed">[</span>${cp162DField('span','cp162d-def-name',p.name)}<span class="cp162d-fixed">]:${escapeHtml(p.colonSpace)}</span>${cp162DField('span','cp162d-def-url',p.url)}${cp162DField('span','cp162d-def-title',p.title)}</div>`;
  else el.innerHTML=`<div class="cp162d-def-editor" data-kind="footnote"><span class="cp162d-fixed">[^</span>${cp162DField('span','cp162d-def-name',p.name)}<span class="cp162d-fixed">]:${escapeHtml(p.colonSpace)}</span>${cp162DField('span','cp162d-def-content',p.content)}</div>`;
  const root=el.querySelector('.cp162d-def-editor'),sync=()=>{const vals: any={name:root.querySelector('.cp162d-def-name')?.textContent||''};if(p.kind==='link'){vals.url=root.querySelector('.cp162d-def-url')?.textContent||'';vals.title=root.querySelector('.cp162d-def-title')?.textContent||'';}else vals.content=root.querySelector('.cp162d-def-content')?.textContent||'';blocks[i]=cp162DBuildDefinition(p,vals);};
  // 外層 editor 本身可編輯。隔開後瀏覽器才會把輸入送到欄位，保留縮排、網址尖括號和標題引號。
  root.setAttribute('contenteditable', 'false');
  root.addEventListener('input',e=>{e.stopPropagation();sync();onEdited();});
  root.addEventListener('keydown',(e: KeyboardEvent)=>{if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') return; e.stopPropagation();if(e.isComposing||e.keyCode===229)return;if((e as any).key==='Escape'){e.preventDefault();sync();cp162DFinishEdit(true);}else if((e as any).key==='Enter'){e.preventDefault();const fs=[...root.querySelectorAll('[contenteditable="true"]')],k=fs.indexOf((e.target as HTMLElement).closest('[contenteditable="true"]'));if(k>=0&&k+1<fs.length)(fs[k+1] as HTMLElement).focus();else{sync();cp162DFinishEdit(true);}}});
  const target=(focusClass&&root.querySelector(focusClass))||root.querySelector('[contenteditable="true"]');target?.focus();if(target){const r=document.createRange();r.selectNodeContents(target);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);}return true;
}
function cp162DHtmlParts(raw){
  raw=String(raw==null?'':raw);const lines=raw.split('\n'),k=(lines[0]||'').indexOf('<'),prefix=k>0?lines[0].slice(0,k):'';
  const content=lines.map(line=>prefix&&line.startsWith(prefix)?line.slice(prefix.length):line).join('\n');
  return {raw,prefix,content};
}
function cp162DBuildHtml(parts,content){
  const prefix=parts&&parts.prefix||'';return String(content==null?'':content).split('\n').map(line=>prefix+line).join('\n');
}
function cp162DStartHtml(i){
  if(!cp162DOrdinary()||blockType(blocks[i]??'')!=='html')return false;cp162DFinishEdit(true);if(tableEdit)exitTableEdit();commitMathEdit();deactivate(true);if(typeof cp162SuspendForBlock==='function')cp162SuspendForBlock(i);pushUndo();
  const el=editor.children[i];if(!el)return false;const parts=cp162DHtmlParts(blocks[i]??'');setActiveIndex(i);setCp162DEdit({kind:'html',i,el,parts});el.className='block active cp162d-html-editing';
  el.innerHTML='<div class="cp162d-html-bar" contenteditable="false"><span>HTML</span><button type="button" data-cp162d-html-done>完成</button></div><textarea class="cp162d-html-source" spellcheck="false"></textarea><div class="cp162d-html-preview" contenteditable="false"></div>';
  const ta=el.querySelector('textarea'),pv=el.querySelector('.cp162d-html-preview'),sync=()=>{blocks[i]=cp162DBuildHtml(parts,ta.value);pv.innerHTML=renderSafeHtmlBlock(ta.value);};ta.value=parts.content;sync();ta.addEventListener('input',e=>{e.stopPropagation();sync();onEdited();});
  ta.addEventListener('keydown',e=>{if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') return; e.stopPropagation();if(e.key==='Escape'||((e.metaKey||e.ctrlKey)&&e.key==='Enter')){e.preventDefault();sync();cp162DFinishEdit(true);}});(el.querySelector('[data-cp162d-html-done]') as HTMLElement).onclick=()=>{sync();cp162DFinishEdit(true);};ta.focus();return true;
}

function cp162DIndexForTarget(t){const b=t&&t.closest?t.closest('.block'):null;return b?[...editor.children].indexOf(b):-1;}
/** 開啟欄位會換掉整段畫面。先在原來的格子或註腳內把點擊位置換算成原稿位置。 */
function caretAtClick(ev: MouseEvent, host: Element | null, raw: string): (field?: Element | null) => void {
  const at = caretFromPoint(ev.clientX, ev.clientY);
  if (!host || !at || !host.contains(at.node) || !raw) return () => {};
  // 行內格式與公式各自在整張表格連續編號，前一格用掉的編號不屬於這一格。
  const base = (attr: string) => {
    let first = Infinity;
    for (const token of host.querySelectorAll('[' + attr + ']')) first = Math.min(first, Number(token.getAttribute(attr)));
    return first === Infinity ? 0 : first;
  };
  const opts = { plainMap: (seg: string) => plainSegVisMap(seg, host) };
  const off = paperMappedDomToRaw(host, raw, at.node, at.offset, base('data-si'), base('data-mi'), ev.clientX, opts);
  return field => { if (field && field.textContent === raw && off != null) setCaret(field, off); };
}
function cp162DOpenTarget(t,ev){
  if(!cp162DOrdinary())return false;const host=t.closest&&t.closest('.cp162d-atomic-host'),i=host?+host.dataset.cp162SourceIndex:cp162DIndexForTarget(t);if(!(i>=0&&i<blocks.length))return false;const bt=blockType(blocks[i]??'');
  if(bt==='table'){
    ev.preventDefault();ev.stopImmediatePropagation();
    // 換成可編輯表格前，先從原本的表格記下點到的列和欄。
    const cell = t.closest('th,td');
    const focus = cell?.closest('table')?.matches('.md-table')
      ? {r:cell.parentElement.rowIndex, c:cell.cellIndex} : {r:0,c:0};
    const place = caretAtClick(ev, cell, parseTableModel(blocks[i]).rows[focus.r]?.[focus.c]);
    cp162SuspendForBlock(i);
    enterTableEdit(i,focus);
    place((tableEdit as any)?.el.querySelector(`[data-r="${focus.r}"][data-c="${focus.c}"]`));
    return true;
  }
  if(bt==='def_link'||bt==='def_footnote'){
    ev.preventDefault();ev.stopImmediatePropagation();
    const link = bt === 'def_link', name = link ? '.cp162d-def-url' : '.cp162d-def-content';
    const host = t.closest('.cp162d-def-view')?.querySelector(link ? '.md-def-url' : '.md-def-content');
    const raw = link ? cp162DLinkDefParts(blocks[i])?.url : cp162DFootDefParts(blocks[i])?.content;
    const place = caretAtClick(ev, host, raw), opened = cp162DStartDefinition(i,name);
    if (opened) place(editor.children[i].querySelector(name));
    return opened;
  }
  if(bt==='html'){ev.preventDefault();ev.stopImmediatePropagation();return cp162DStartHtml(i);}
  return false;
}

let st;

/** 正在輸入的欄位：表格的一格、註腳或連結定義的一欄、HTML 原始碼。開公式面板時編輯可能先被收掉，所以記的是「第幾段的哪一欄、第幾個字」。 */
export interface FieldPlace { i: number; cell?: { r: number; c: number }; name?: string; s: number; e: number }
export function currentField(): FieldPlace | null {
  const active = document.activeElement;
  if (cp162DEdit && active instanceof HTMLTextAreaElement && cp162DEdit.el.contains(active)) return { i: cp162DEdit.i, name: 'textarea', s: active.selectionStart, e: active.selectionEnd };
  const sel = getSelection(), host = tableEdit?.el ?? cp162DEdit?.el;
  if (!host || !sel?.rangeCount) return null;
  const range = sel.getRangeAt(0), node = range.startContainer, field = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-r],[contenteditable="true"]');
  if (!field || !host.contains(field) || !field.contains(range.endContainer)) return null;
  const s = offsetInBlock(field, node, range.startOffset), e = offsetInBlock(field, range.endContainer, range.endOffset);
  return tableEdit ? { i: tableEdit.i, cell: { r: +field.dataset.r!, c: +field.dataset.c! }, s, e } : { i: cp162DEdit.i, name: '.' + field.className.split(' ')[0], s, e };
}
/** 回到那個欄位，在原來的位置放進文字。 */
export function insertInField(place: FieldPlace, text: string): boolean {
  const { i, cell, name } = place;
  if (cell){ if (tableEdit?.i !== i) enterTableEdit(i, cell); }
  else if (cp162DEdit?.i !== i){ if (name === 'textarea') cp162DStartHtml(i); else cp162DStartDefinition(i, name); }
  const field = cell ? tableEdit?.el.querySelector(`[data-r="${cell.r}"][data-c="${cell.c}"]`) : cp162DEdit?.el.querySelector(name);
  if (!field) return false;
  field.focus();
  if (field instanceof HTMLTextAreaElement) field.setSelectionRange(place.s, place.e); else setCaretRange(field, place.s, place.e);
  return document.execCommand('insertText', false, text);
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
/* Window capture runs before the CP162 projected-text router. */
window.addEventListener('mousedown',e=>{
  if(e.button!==0||!cp162DOrdinary())return;
  const t=e.target;if(!(t instanceof Element))return;
  if(t.closest('.cp162d-definition-editing,.cp162d-html-editing,.table-editing'))return;
  if(t.closest('.cp162d-atomic-host,.cp162d-def-view,.cp162b-html-block,table.md-table')){
    if(cp162DOpenTarget(t,e)){e.stopPropagation();if(typeof cp162MouseCapture!=='undefined')setCp162MouseCapture(null);}
  }
},true);
document.addEventListener('mousedown',e=>{
  if((e.target as Element).closest?.('[data-action="mi-open"]'))return;   // 公式要插進正在輸入的欄位，先留著讓面板記下位置
  if(cp162DEdit&&!cp162DEdit.el.contains(e.target))cp162DFinishEdit(true);
},true);

/* Expose a compact oracle surface for differential tests. */
window.__CP162D_ATOMIC_COMPAT__=Object.freeze({
  checkpoint:'CP162D',version:'1.0.8',build:'CP162D-EKDETA-ATOMIC-BLOCK-TRANSACTIONS',
  policy:'ordinary-markdown-only-twthesis-paper-custom-table-isolation-exact-raw',
  ordinary:cp162DOrdinary,tableSyntax:cp162DTableSyntax,tableExactRaw:cp162DExactTableRaw,
  linkDefParts:cp162DLinkDefParts,footDefParts:cp162DFootDefParts,buildDefinition:cp162DBuildDefinition,
  startDefinition:cp162DStartDefinition,startHtml:cp162DStartHtml,htmlParts:cp162DHtmlParts,buildHtml:cp162DBuildHtml,finish:cp162DFinishEdit,
  get active(){return cp162DEdit?{kind:cp162DEdit.kind,i:cp162DEdit.i}:null;}
});
st=document.createElement('style');st.id='cp162d-atomic-style';st.textContent=`
.cp162d-def-view{padding:.35em .5em;border-left:3px solid var(--border);font-family:var(--mono);font-size:.9em}
.cp162d-def-editor{display:flex;align-items:baseline;gap:.2em;padding:.45em .55em;border:1px solid var(--accent);border-radius:5px;font-family:var(--mono);font-size:.9em}
.cp162d-def-editor [contenteditable=true]{min-width:2ch;padding:.08em .18em;border-radius:3px;outline:none;background:var(--bg-code)}
.cp162d-def-editor .cp162d-def-url{min-width:12ch;flex:1}.cp162d-def-editor .cp162d-def-content{min-width:12ch;flex:1}
.cp162d-def-editor .cp162d-def-title:empty:before{content:'title';opacity:.35}
.cp162d-html-editing{border:1px solid var(--accent);border-radius:6px;overflow:hidden}.cp162d-html-bar{display:flex;justify-content:space-between;align-items:center;padding:.3em .55em;background:var(--bg-code);font:12px var(--ui)}
.cp162d-html-source{display:block;width:100%;min-height:9em;resize:vertical;border:0;border-top:1px solid var(--border);border-bottom:1px solid var(--border);padding:.65em;font-family:var(--mono);background:var(--bg);color:var(--fg);box-sizing:border-box;outline:none}
.cp162d-html-preview{padding:.55em}.cp162d-md-table-exact{outline:1px solid transparent}.cp162d-table-editing [data-tact=singlePage],.cp162d-table-editing [data-tact=layoutPanel]{display:none!important}
`;
document.head.appendChild(st);

/* CP162D ordinary-Markdown atomic block compatibility: end */
}
