import { caMdToHtml } from '../commands/copy-as.ts';
import { mathEditEl, tableEdit } from '../core/edit-state.ts';
import { toast } from '../core/i18n.ts';
import { escapeHtml } from '../core/settings-rules.ts';
import { safeName } from '../core/settings-schema.ts';
import { editor } from '../core/state.ts';
import {
  cp162DeleteRange,
  cp162NormalPointToRaw,
  cp162PointToRaw,
  cp162SelectionRawRange,
} from '../editor/containers/projection.ts';
import {
  cp162EAtomicField,
  cp162EClipboardText,
  cp162EOrdinary,
  cp162EPointAtClient,
  cp162EReplaceRawRange,
  cp162ESelectionRange,
} from './raw-range.ts';
import { sourceOf } from '../editor/selection-source.ts';
import { selected } from './selection-edit.ts';
import { dirHandle, folderPermOK } from '../storage/workspace.ts';

/* CP162E1 original-aligned input pathways: end */

/* ============================================================
   CP162E2 — Markdown-compatible multi-flavor clipboard,
   WebKit beforeinput fallback, and ordinary attachment drop.
   Compatibility purpose:
   Markdown writes rich HTML plus a source-preserving flavor and plain text;
   it also routes beforeinput paste/drop/replacement back to the same node
   transaction and turns Finder file drops into document links. This browser
   mapping keeps exact Markdown in a private vendor flavor, semantic HTML for
   external applications, and plain Markdown as the universal fallback.
   Strict isolation: ordinary rendered Markdown only. Source, Paper, TW_THESIS,
   TW_THESIS English, custom ekdeta-html-table editing, math/table/atomic hosts and
   theme startup remain on their existing paths.
   ============================================================ */
const CP162E2_EXACT_FLAVOR='application/x-ekdeta-html-markdown';
const CP162E2_MARK_FLAVOR='text/markhtml';
const CP162E2_HTML_MARK='<!--ekdeta-html-clipboard:v1-->';
function cp162E2NormalizeText(s){return String(s==null?'':s).replace(/\r\n?/g,'\n');}
function cp162E2OrdinaryTarget(t){
  if(!cp162EOrdinary()||tableEdit||mathEditEl||cp162EAtomicField(t))return false;
  const n=t instanceof Node?t:null;return !!(n&&editor.contains(n));
}
// 選取有一端跨出局部編輯框時，沿用鍵盤取代的範圍，否則會把半個粗體擴成整個。
function clipboardRange(target: EventTarget | null){
  if (mathEditEl && target instanceof Node && editor.contains(target)){   // 真的按 ⌘C 時，事件的目標是選到的元素，不是編輯區
    const own = selected();
    return own && { own, text: sourceOf(own) };
  }
  return cp162E2OrdinaryTarget(target) ? cp162SelectionRawRange() : null;
}
function cp162E2ClipboardPayload(dt){
  if(!dt)return {text:'',flavor:'none'};
  let exact='',markhtml='',plain='',html='';
  try{exact=dt.getData(CP162E2_EXACT_FLAVOR)||'';}catch(_){ }
  try{markhtml=dt.getData(CP162E2_MARK_FLAVOR)||'';}catch(_){ }
  try{plain=dt.getData('text/plain')||'';}catch(_){ }
  try{html=dt.getData('text/html')||'';}catch(_){ }
  if(exact)return {text:cp162E2NormalizeText(exact),flavor:'exact'};
  if(plain&&markhtml.includes(CP162E2_HTML_MARK))return {text:cp162E2NormalizeText(plain),flavor:'markhtml'};
  if(plain&&html.includes(CP162E2_HTML_MARK))return {text:cp162E2NormalizeText(plain),flavor:'self-rich'};
  const text=cp162EClipboardText(dt);
  if(text)return {text:cp162E2NormalizeText(text),flavor:html?'html':'plain'};
  let uri='';try{uri=(dt.getData('text/uri-list')||'').split(/\r?\n/).find(x=>x&&!/^#/.test(x))||'';}catch(_){ }
  return {text:uri?(' '+uri.trim()+' '):'',flavor:uri?'uri':'none'};
}
function cp162E2SemanticHTML(raw){
  let html='';try{if(typeof caMdToHtml==='function')html=caMdToHtml(raw)||'';}catch(_){ }
  if(!html)html='<pre>'+escapeHtml(raw)+'</pre>';
  return CP162E2_HTML_MARK+html;
}
function cp162E2WriteClipboard(e,raw){
  const dt=e&&e.clipboardData;if(!dt)return false;
  raw=cp162E2NormalizeText(raw);
  try{dt.setData('text/plain',raw);}catch(_){return false;}
  const rich=cp162E2SemanticHTML(raw);
  try{dt.setData('text/html',rich);}catch(_){ }
  try{dt.setData(CP162E2_MARK_FLAVOR,rich);}catch(_){ }
  try{dt.setData(CP162E2_EXACT_FLAVOR,raw);}catch(_){ }
  return true;
}
function cp162E2RawRangeFromBeforeInput(ev){
  let q=null;try{const a=ev.getTargetRanges&&ev.getTargetRanges();if(a&&a.length)q=a[0];}catch(_){ }
  if(q){
    let a=cp162PointToRaw(q.startContainer,q.startOffset)||cp162NormalPointToRaw(q.startContainer,q.startOffset);
    let b=cp162PointToRaw(q.endContainer,q.endOffset)||cp162NormalPointToRaw(q.endContainer,q.endOffset);
    if(a&&b){const ka=a.i*100000000+a.off,kb=b.i*100000000+b.off;if(ka>kb){const t=a;a=b;b=t;}
      return {iS:a.i,offS:a.tok?a.tok.start:a.off,iE:b.i,offE:b.tok?b.tok.end:b.off,text:''};}
  }
  return cp162ESelectionRange();
}
function cp162E2BeforeInput(ev){
  if(!cp162E2OrdinaryTarget(ev.target))return false;
  const el=ev.target instanceof Element?ev.target:ev.target&&ev.target.parentElement;
  if(!el||!el.closest('.cp162-container-root'))return false;
  const type=ev.inputType||'';
  if(!['insertFromPaste','insertFromDrop','insertReplacementText'].includes(type))return false;
  let payload={text:'',flavor:'none'};
  if(ev.dataTransfer)payload=cp162E2ClipboardPayload(ev.dataTransfer);
  if(!payload.text&&ev.data!=null)payload={text:String(ev.data),flavor:'data'};
  if(!payload.text)return false;
  const rr=cp162E2RawRangeFromBeforeInput(ev);if(!rr)return false;
  ev.preventDefault();ev.stopImmediatePropagation();
  return cp162EReplaceRawRange(rr,payload.text,'beforeinput:'+type);
}
async function cp162E2UniqueAttachmentName(dir,name){
  name=safeName(String(name||'attachment'))||'attachment';const dot=name.lastIndexOf('.'),base=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';
  for(let n=0;n<1000;n++){const cand=n?`${base}-${n+1}${ext}`:name;try{await dir.getFileHandle(cand);}catch(_){return cand;}}
  return `${base}-${Date.now().toString(36)}${ext}`;
}
async function cp162E2SaveAttachment(file){
  if(!dirHandle||!(await folderPermOK(dirHandle,true)))return null;
  const name=await cp162E2UniqueAttachmentName(dirHandle,file&&file.name);const fh=await dirHandle.getFileHandle(name,{create:true});const w=await fh.createWritable();await w.write(file);await w.close();
  return {name,path:'./'+encodeURIComponent(name)};
}
function cp162E2AttachmentMarkdown(items){return items.map(x=>`[${String(x.name||'attachment').replace(/[\[\]\n]/g,'')}](${x.path})`).join('\n');}

/** 啟動時建立；對外（測試、嵌入的網頁）另有同一份全域名稱。 */
export let richClipboard;

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
window.addEventListener('beforeinput',cp162E2BeforeInput,true);
/* Rich copy/cut: exact Markdown remains authoritative, semantic HTML is added
   for Word/mail/browser targets. This capture listener supersedes the older
   projected-container plain-only handler without touching atomic editors. */
window.addEventListener('copy',e=>{
  const rr=clipboardRange(e.target);if(!rr?.text)return;
  if(!cp162E2WriteClipboard(e,rr.text))return;e.preventDefault();e.stopImmediatePropagation();
},true);
window.addEventListener('cut',e=>{
  const rr=clipboardRange(e.target);if(!rr?.text)return;
  if(!cp162E2WriteClipboard(e,rr.text))return;e.preventDefault();e.stopImmediatePropagation();cp162DeleteRange(rr,'');
},true);
/* A self-generated rich clipboard must paste the exact plain Markdown rather
   than round-tripping through HTML. External HTML still uses CP162E1 conversion. */
window.addEventListener('paste',e=>{
  if (mathEditEl && e.target instanceof Node && editor.contains(e.target)){
    const own = selected();
    if (!own?.current || [...(e.clipboardData?.items ?? [])].some(item => item.kind === 'file')) return;
    const payload = cp162E2ClipboardPayload(e.clipboardData);
    if (!payload.text) return;
    e.preventDefault();e.stopImmediatePropagation();
    cp162EReplaceRawRange({ own }, payload.text, 'paste');
    return;
  }
  if(!cp162E2OrdinaryTarget(e.target))return;const p=cp162E2ClipboardPayload(e.clipboardData||window.clipboardData);
  if(!['exact','markhtml','self-rich'].includes(p.flavor)||!p.text)return;const rr=cp162ESelectionRange();if(!rr)return;
  e.preventDefault();e.stopImmediatePropagation();cp162EReplaceRawRange(rr,p.text,'self-rich-paste');
},true);
/* Finder/general file drop. Images and Markdown documents keep their legacy
   handlers. Other files are copied to the linked project root, then linked at
   the exact tolerant-container drop point. Without project permission the
   browser cannot expose a stable native path, so the operation is rejected
   rather than creating a broken blob URL. */
window.addEventListener('drop',async e=>{
  if(!cp162E2OrdinaryTarget(e.target))return;const dt=e.dataTransfer;if(!dt)return;
  const files=[...(dt.files||[])];
  if(files.length){
    const other=files.filter(f=>!/^image\//.test(f.type)&&!(/\.(?:md|markdown|txt)$/i.test(f.name||'')));
    if(!other.length)return;const p=cp162EPointAtClient(e.clientX,e.clientY,e.target);if(!p)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!dirHandle){toast('拖入附件前請先使用「連結儲存資料夾」');return;}
    const saved=[];for(const f of other){try{const x=await cp162E2SaveAttachment(f);if(x)saved.push(x);}catch(err){console.error('[CP162E2] attachment drop failed',err);}}
    if(!saved.length){toast('附件寫入失敗，請重新授權儲存資料夾');return;}
    cp162EReplaceRawRange({iS:p.i,offS:p.off,iE:p.i,offE:p.off},cp162E2AttachmentMarkdown(saved),'attachment-drop');toast(`已插入 ${saved.length} 個附件連結`);return;
  }
  const payload=cp162E2ClipboardPayload(dt);if(payload.flavor!=='uri'||!payload.text)return;
  const p=cp162EPointAtClient(e.clientX,e.clientY,e.target);if(!p)return;e.preventDefault();e.stopImmediatePropagation();cp162EReplaceRawRange({iS:p.i,offS:p.off,iE:p.i,offE:p.off},payload.text,'uri-drop');
},true);
window.__CP162E2_NATIVE_FLAVOR_COMPAT__=richClipboard=Object.freeze({
  checkpoint:'CP162E2',version:'1.0.10',build:'CP162E2-EKDETA-CLIPBOARD-DROP-BEFOREINPUT',
  policy:'ordinary-markdown-only-rich-exact-clipboard-webkit-beforeinput-project-attachment-isolation',
  exactFlavor:CP162E2_EXACT_FLAVOR,markFlavor:CP162E2_MARK_FLAVOR,htmlMark:CP162E2_HTML_MARK,payload:cp162E2ClipboardPayload,
  semanticHTML:cp162E2SemanticHTML,beforeInput:cp162E2BeforeInput,saveAttachment:cp162E2SaveAttachment,
  get nativeMacAcceptance(){return false;}
});
}
