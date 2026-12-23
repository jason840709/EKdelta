/* 原文保護的對外檢查介面。 */
import { activeFile } from '../core/i18n.ts';
import { losslessEnabled, settings, srcview } from '../core/state.ts';
import {
  losslessActiveDoc,
  losslessActiveNormalized,
  losslessAudit,
  losslessBeforeSourceInput,
  losslessContentForActive,
  losslessEditorMap,
  losslessResetAll,
  losslessSourceInput,
} from '../document/lossless-bridge.ts';
import { LL_CORE_VERSION, LosslessMarkdownDocument } from '../document/lossless-core.ts';
import { mountDoc } from './mount.ts';

export function losslessSetEnabled(value){
  const next=value!==false;if(losslessEnabled()&&!next)losslessContentForActive('disable');settings.losslessCore=next;losslessResetAll();const file=activeFile();if(file&&typeof mountDoc==='function')mountDoc(file.content);return losslessAudit();
}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
if(typeof srcview!=='undefined'&&srcview?.addEventListener){
  srcview.addEventListener('beforeinput',losslessBeforeSourceInput);
  srcview.addEventListener('input',losslessSourceInput);
}
window.__CP98_LOSSLESS_CORE__=Object.freeze({version:LL_CORE_VERSION,mode:'single-html reusable web core; shadow compatibility layer',create:raw=>new LosslessMarkdownDocument(raw),audit:losslessAudit,sync:()=>losslessContentForActive('api'),activeSummary:()=>losslessActiveDoc()?.summary()||null,activeSource:()=>losslessActiveDoc()?.serialize()??null,activeNormalized:losslessActiveNormalized,activeNodes:()=>losslessActiveDoc()?.nodeMap()||[],editorMap:losslessEditorMap,setEnabled:losslessSetEnabled,reset:losslessResetAll});
}
