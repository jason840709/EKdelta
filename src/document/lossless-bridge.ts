import { activeFile, toast } from '../core/i18n.ts';
import { activeId, blocks, composing, editor, losslessEnabled, settings, srcview } from '../core/state.ts';
import { blocksOf } from './block-list.ts';
import { serialize } from './current-text.ts';
import {
  LL_CORE_VERSION,
  LosslessMarkdownDocument,
  llMinimalDiff,
  llNormalizeRaw,
  llSelectionRequired,
  llToLf,
} from './lossless-core.ts';
import { rawIntegrityNotify, rawIntegrityRepairForFile } from './raw-integrity.ts';
import { txnDropFile, txnEnabled, txnRecordFromRawChange } from './transactions.ts';

/* CP137_RAW_INTEGRITY_END */

/* CP98_LOSSLESS_BRIDGE_BEGIN */
export const losslessDocs = new Map();
export let losslessSyncTimer = null;
export let losslessLastError = '';
export let losslessLastMode = 'idle';
// Source text and serialized blocks already exclude the file signature.
export function losslessNormalized(text){ return llToLf(text); }
export function losslessResetAll(){ clearTimeout(losslessSyncTimer);losslessSyncTimer=null;losslessDocs.clear();losslessLastError='';losslessLastMode='reset'; }
export function losslessDropFile(id){ if(id!=null)losslessDocs.delete(String(id)); if(typeof txnDropFile==='function')txnDropFile(id); }
export function losslessDocForFile(file){
  if(!file||!losslessEnabled())return null;
  let doc=losslessDocs.get(file.id);
  if(!doc){
    const rr=rawIntegrityRepairForFile(file,String(file.content==null?'':file.content));
    if(rr.changed){file.content=rr.text;rawIntegrityNotify(file,rr);}
    doc=new LosslessMarkdownDocument(rr.text);losslessDocs.set(file.id,doc);losslessLastMode=rr.changed?'open:repaired':'open';
  }
  return doc;
}
export function losslessActiveDoc(){return losslessDocForFile(activeFile());}
export function losslessProjectForMount(value,reason){
  let source=String(value==null?'':value);const file=activeFile();
  const sourceRepair=rawIntegrityRepairForFile(file,source);if(sourceRepair.changed)source=sourceRepair.text;
  if(!file||!losslessEnabled())return llNormalizeRaw(source).normalized;
  let normalized=losslessNormalized(source);
  try{
    const oldFileRaw=String(file.content==null?'':file.content),fileRepair=rawIntegrityRepairForFile(file,oldFileRaw);
    if(fileRepair.changed){file.content=fileRepair.text;losslessDocs.delete(file.id);rawIntegrityNotify(file,fileRepair);}
    if(sourceRepair.changed)rawIntegrityNotify(file,sourceRepair);
    let fileRaw=String(file.content==null?'':file.content);
    if(String(value==null?'':value)===oldFileRaw&&fileRepair.changed){source=fileRaw;normalized=losslessNormalized(source);}
    let doc=losslessDocs.get(file.id);
    if(!doc){doc=new LosslessMarkdownDocument(fileRaw);losslessDocs.set(file.id,doc);losslessLastMode='open:'+(reason||'mount');}
    if(source===fileRaw&&doc.serialize()!==fileRaw){doc=new LosslessMarkdownDocument(fileRaw);losslessDocs.set(file.id,doc);losslessLastMode='reload:'+(reason||'mount');}
    // A mount of file.content is the raw file, not an edit. On source exit,
    // mountDoc receives the editor body instead, including any leading U+FEFF.
    else if(source!==fileRaw&&doc.getNormalizedText()!==normalized){doc.syncNormalized(normalized);file.content=doc.serialize();losslessLastMode=doc.stats.mode+':'+(reason||'mount');}
    else losslessLastMode='project:'+(reason||'mount');
    losslessLastError='';return doc.getNormalizedText();
  }catch(error){
    if(error?.code==='LL_SELECTION_REQUIRED')throw error;
    losslessLastError=String(error&&error.message||error||'lossless mount failed');losslessLastMode='fallback:mount';losslessDocs.delete(file.id);file.content=normalized;return normalized;
  }
}
export function losslessActiveNormalized(){const doc=losslessActiveDoc();return doc?doc.getNormalizedText():llNormalizeRaw(activeFile()?.content??'').normalized;}
export function losslessSyncActiveText(text,reason){
  const file=activeFile(),rr=rawIntegrityRepairForFile(file,String(text==null?'':text));
  const normalized=losslessNormalized(rr.text);if(!file)return normalized;
  if(rr.changed)rawIntegrityNotify(file,rr);
  if(!losslessEnabled()){file.content=normalized;losslessLastMode='legacy:'+(reason||'sync');return file.content;}
  try{
    const doc=losslessDocForFile(file)||new LosslessMarkdownDocument(String(file.content==null?'':file.content));
    const source=settings.srcmode||reason==='source-exit';
    const tracking=source&&losslessSourceEols.has(doc);
    const before=doc.serialize(),version=doc.revision;
    if(source&&losslessSourceBlocked.has(doc)){
      if(normalized!==doc.getNormalizedText()||before!==file.content)llSelectionRequired();
      losslessSourceBlocked.delete(doc);
    }
    doc.syncNormalized(normalized);
    if(tracking&&version!==doc.revision){
      const change=llMinimalDiff(before,doc.serialize());
      if(change)losslessRememberSource(doc,{a:change.start,removed:before.slice(change.start,change.end),insert:change.insert});
    }
    if(typeof txnEnabled==='function'&&txnEnabled()&&typeof txnRecordFromRawChange==='function')
      txnRecordFromRawChange(file.id,before,doc,reason||'sync');
    losslessDocs.set(file.id,doc);file.content=doc.serialize();losslessLastError='';
    losslessLastMode=(rr.changed?'repair+':'')+doc.stats.mode+':'+(reason||'sync');return file.content;
  }catch(error){
    if(error?.code==='LL_SELECTION_REQUIRED'){
      // Never take the lossy fallback or let a caller mark this view saved.
      losslessLastError=error.message;losslessLastMode='blocked:selection';
      if(reason==='source-exit'&&typeof document!=='undefined'){
        settings.srcmode=true;
        document.body.classList.add('srcmode');
        document.getElementById('btn-src')?.classList.add('on');
      }
      if(typeof toast==='function')toast('無法確認原始碼的換行位置，未儲存。請先保留文字或復原後再試。');
      throw error;
    }
    losslessLastError=String(error&&error.message||error||'lossless sync failed');losslessLastMode='fallback:sync';losslessDocs.delete(file.id);file.content=normalized;return file.content;
  }
}
// A textarea projects CRLF, lone CR and LF onto LF. Keep the user's original
// target separate from the span that has to disappear from the projection.
export let losslessSourceIntent=null,losslessSourceOwner=null;
export const losslessSourceEols=new WeakMap();
export const losslessSourceBlocked=new WeakSet();

export function losslessSourceForeignBase(doc){
  if(losslessSourceOwner===null||losslessSourceOwner===doc.id)return false;
  for(const previous of losslessDocs.values()){
    if(previous.id===losslessSourceOwner)
      return previous.getNormalizedText()===doc.getNormalizedText();
  }
  return false;
}

// Preflight for the application's source shortcuts. Leave unproven cases,
// pending drafts and other controls to the native UI and the input validator.
export function losslessSourceHistoryAllowed(op){
  if(!settings.srcmode||(op!=='undo'&&op!=='redo')||typeof srcview==='undefined')return true;
  const doc=losslessActiveDoc();
  if(!doc||losslessSourceBlocked.has(doc)||doc.getNormalizedText()!==srcview.value||
     doc.serialize()!==activeFile()?.content)return true;
  const history=losslessSourceEols.get(doc);
  const atBoundary=op==='undo'&&history?.foreignBase&&history.version===doc.revision&&
    !history.undo.length&&history.redo.length>0;
  if(!atBoundary&&!losslessSourceForeignBase(doc))return true;
  try{
    return document.activeElement!==srcview||!document.queryCommandEnabled(op);
  }catch(_){return true;}
}

export function losslessBeforeSourceInput(event){
  losslessSourceIntent=null;
  if(!settings.srcmode||event.isComposing||!event.inputType?.startsWith('delete'))return;
  const doc=losslessActiveDoc();
  if(!doc?.eol.mixed||losslessSourceBlocked.has(doc))return;
  const view=srcview.value,from=srcview.selectionStart,to=srcview.selectionEnd;
  let start=from,end=to;
  if(start===end){
    // Only infer a collapsed target for a newline or a single scalar on
    // its own line. Do not guess the browser's word or grapheme boundaries.
    if(event.inputType==='deleteContentForward'){
      if(view[start]==='\n')end++;
      else if(view[start-1]==='\n')end += view.codePointAt(start)>0xffff ? 2 : 1;
      else return;
    }else if(event.inputType==='deleteContentBackward'){
      if(view[start-1]==='\n')start--;
      else if(view[start]==='\n')start -= /[\udc00-\udfff]/.test(view[end-1]) ? 2 : 1;
      else return;
    }else return;
  }
  const newline=/^\n+$/.test(view.slice(start,end));
  if(!newline&&(view[start-1]!=='\n'||view[end]!=='\n'))return;
  // A previous keystroke may still be inside the debounce window.
  if(doc.getNormalizedText()!==view)losslessSyncActiveText(view,'source-before-delete');
  if(doc!==losslessActiveDoc()||doc.getNormalizedText()!==view)return;
  const raw=doc.serialize(),a=doc.rawOffsetFromNormalized(start),b=doc.rawOffsetFromNormalized(end);
  const joins=raw[a-1]==='\r'&&raw[b]==='\n';
  if(!newline&&!joins)return;
  const intent: any={doc,id:doc.id,version:doc.revision,start,end,type:event.inputType};
  if(joins){
    // Deleting x in CR x LF joins two raw characters into ONE visible LF.
    // Let the original native command remove the extra projected LF as
    // part of the SAME undo unit. Never assign .value or emulate history.
    intent.selection=[from,to,srcview.selectionDirection];
    if(typeof srcview.setSelectionRange!=='function'){
      losslessSourceBlocked.add(doc);return;
    }
    srcview.setSelectionRange(start,end+1,srcview.selectionDirection);
  }
  losslessSourceIntent=intent;
}

export function losslessRememberSource(doc,step){
  let history=losslessSourceEols.get(doc);
  if(!history||history.version!==doc.revision-1)history={undo:[],redo:[]};
  history.undo.push(step);
  if(history.undo.length>120){history.undo.shift();history.foreignBase=false;}
  history.redo.length=0;
  history.version=doc.revision;
  losslessSourceEols.set(doc,history);
}

export function losslessReplaySource(doc,history,undo,next){
  const source=undo?history.undo:history.redo,target=undo?history.redo:history.undo;
  const before=doc.serialize();
  let raw=before;
  // A native undo group can include intervening typing. Walk only known
  // deltas, checking the raw span at each step and the entire final view.
  for(let n=1;n<=source.length;n++){
    const step=source[source.length-n],a=step.a;
    const removed=undo?step.insert:step.removed,insert=undo?step.removed:step.insert;
    if(a<doc.bomLength||a+removed.length>raw.length||!raw.startsWith(removed,a))return false;
    raw=raw.slice(0,a)+insert+raw.slice(a+removed.length);
    if(losslessNormalized(raw.slice(doc.bomLength))!==next)continue;
    const change=llMinimalDiff(before,raw);
    if(!change)return false;
    doc.replaceRawRange(change.start,change.end,change.insert);
    for(let i=0;i<n;i++)target.push(source.pop());
    history.version=doc.revision;
    if(undo&&n===1&&step.selection)(srcview.setSelectionRange as any)(...step.selection);
    return true;
  }
  return false;
}

export function losslessSourceInput(event){
  const intent=losslessSourceIntent;
  losslessSourceIntent=null;
  const undo=event.inputType==='historyUndo',redo=event.inputType==='historyRedo';
  if(!settings.srcmode)return;
  const doc=losslessActiveDoc(),file=activeFile();
  if(!doc||!file)return;
  // Assigning an identical value when switching files can leave the previous
  // file's native undo on this shared textarea. Never apply it to the new file.
  const foreign=losslessSourceOwner!==null&&losslessSourceOwner!==doc.id;
  if(!undo&&!redo){
    if(losslessSourceForeignBase(doc))
      losslessSourceEols.set(doc,{undo:[],redo:[],version:doc.revision,foreignBase:true});
    losslessSourceOwner=doc.id;
    if(!intent||event.isComposing)return;
  }
  const before=doc.serialize(),view=doc.getNormalizedText(),next=srcview.value;
  if(next===view&&before===file.content){losslessSourceBlocked.delete(doc);return;}
  if(foreign&&(undo||redo)){losslessSourceBlocked.add(doc);return;}
  if(losslessSourceBlocked.has(doc))return;
  const history=losslessSourceEols.get(doc);
  if(intent){
    const {start,end}=intent;
    if(intent.doc!==doc||intent.id!==doc.id||intent.version!==doc.revision||
       intent.type!==event.inputType||before!==file.content||
       view.slice(0,start)+view.slice(end+(intent.selection?1:0))!==next){
      losslessSourceBlocked.add(doc);return;
    }
    const a=doc.rawOffsetFromNormalized(start),b=doc.rawOffsetFromNormalized(end);
    doc.applyNormalizedBatch(intent,[{start,end,insert:''}]);
    losslessRememberSource(doc,{a,removed:before.slice(a,b),insert:'',selection:intent.selection});
  }else if((undo||redo)&&history){
    if(history.version!==doc.revision||before!==file.content||
       (undo&&history.foreignBase&&!history.undo.length)){
      losslessSourceBlocked.add(doc);return;
    }
    if(!losslessReplaySource(doc,history,undo,next)){
      // Unsynced, ordinary typing can still use the normal diff. Never
      // invent line endings when the native group cannot be accounted for.
      const diff=llMinimalDiff(view,next);
      if(diff.insert.includes('\n')||view.slice(diff.start,diff.end).includes('\n'))losslessSourceBlocked.add(doc);
      return;
    }
  }else return;
  file.content=doc.serialize();
  txnRecordFromRawChange(file.id,before,doc,event.inputType);
}
export function losslessContentForActive(reason){
  clearTimeout(losslessSyncTimer);losslessSyncTimer=null;
  const text=settings.srcmode?srcview.value:serialize(),exact=losslessSyncActiveText(text,reason||'flush');
  if(!settings.srcmode){losslessDecorateEditor();blocksOf(losslessActiveNormalized());}   // 切段跟著改動走，復原時只差最後一步
  return exact;
}
export function losslessScheduleSync(reason){
  clearTimeout(losslessSyncTimer);if(!losslessEnabled())return;const fileId=activeId;
  losslessSyncTimer=setTimeout(()=>{losslessSyncTimer=null;if(fileId!==activeId)return;if(typeof composing!=='undefined'&&composing){losslessScheduleSync(reason);return;}   /* CP100:組字期間不吸入半成品;結束後由 compositionend→onEdited 補跑 */try{losslessContentForActive(reason||'debounced-edit');}catch(error){losslessLastError=String(error&&error.message||error);losslessLastMode='fallback:timer';}},90);
}
export function losslessClearEditorMap(){
  if(!editor)return;for(const el of editor.children)el.removeAttribute('data-ll-core');
  for(const k of ['llCore','llRevision','llMappedBlocks'])delete editor.dataset[k];
  losslessUnmarked=null;
}
/* 還沒標記的段落。瀏覽器會通知哪些段落是新加進來的，不必每次停筆都把全文段落看一遍；
   null 表示還沒開始記錄，要整份標記一次。 */
export let losslessUnmarked=null,losslessNewBlocks=null;
/* 標明「這一段由無損核心管理」。段落對應到原文哪裡只有檢查工具要看，由 losslessEditorMap() 當場算；
   以前把位置寫在每一段的屬性裡，改一個字後面所有段落都要重寫一次。 */
export function losslessDecorateEditor(){
  if(!editor)return;const doc=losslessActiveDoc();if(!doc||!losslessEnabled()){losslessClearEditorMap();return;}
  const collect=records=>{for(const r of records)if(losslessUnmarked)for(const el of r.addedNodes)losslessUnmarked.push(el);};
  if(!losslessNewBlocks){losslessNewBlocks=new MutationObserver(collect);losslessNewBlocks.observe(editor,{childList:true});}
  collect(losslessNewBlocks.takeRecords());
  if(doc.nodeCount){
    for(const el of losslessUnmarked||editor.children)if(el.parentNode===editor&&el.nodeType===1)el.setAttribute('data-ll-core',LL_CORE_VERSION);
    losslessUnmarked=[];
  }
  Object.assign(editor.dataset,{llCore:LL_CORE_VERSION,llRevision:String(doc.revision),llMappedBlocks:String(doc.nodeCount?editor.children.length:0)});
}
export function losslessEditorMap(){
  if(!editor)return[];
  const doc=losslessActiveDoc(),nodes=doc&&losslessEnabled()?doc.nodes:[],spans=nodes.map(n=>doc.normalizedSpan(n,'source'));
  let blockStart=0,at=0;
  return[...editor.children].map((el,block)=>{
    const start=blockStart,end=start+String(blocks[block]??'').length;blockStart=end+(block+1<blocks.length?1:0);
    while(at+1<spans.length&&start>=spans[at].end)at++;
    const node=nodes[at],span=spans[at];
    if(!node)return{block,nodeId:'',nodeType:'',rawStart:0,rawEnd:0,nodeStart:0,nodeEnd:0,blockStart:0,blockEnd:0,revision:0};
    return{block,nodeId:node.id,nodeType:node.type,rawStart:node.source.start,rawEnd:node.source.end,nodeStart:span.start,nodeEnd:span.end,blockStart:start,blockEnd:end,revision:doc.revision};
  });
}
export function losslessAudit(){
  const file=activeFile(),doc=losslessActiveDoc();if(!file||!doc)return{version:LL_CORE_VERSION,enabled:losslessEnabled(),active:false,lastError:losslessLastError,lastMode:losslessLastMode};
  const current=settings.srcmode?String(srcview.value||''):serialize(),validation=doc.validate(),mapped=losslessEditorMap();
  return{version:LL_CORE_VERSION,enabled:losslessEnabled(),active:true,fileId:file.id,fileName:file.name,normalizedInSync:doc.getNormalizedText()===losslessNormalized(current),fileExactInSync:String(file.content==null?'':file.content)===doc.serialize(),mappedBlocks:mapped.filter(x=>x.nodeId).length,editorBlocks:editor?editor.children.length:0,lastError:losslessLastError,lastMode:losslessLastMode,validation,summary:doc.summary(),lastChange:doc.lastChange?{...doc.lastChange}:null};
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setLosslessLastError(value) { losslessLastError = value; return value; }
export function setLosslessLastMode(value) { losslessLastMode = value; return value; }
export function setLosslessSyncTimer(value) { losslessSyncTimer = value; return value; }
