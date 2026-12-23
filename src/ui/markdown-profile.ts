/* 偏好設定裡的「進階：Markdown 語法」。 */
import { BOOL_KEYS, PROFILES, options } from '../markdown/profile-options.ts';
import { TT, activeFile } from '../core/i18n.ts';
import { settings } from '../core/state.ts';
import { cp162Invalidate } from '../editor/containers/projection.ts';
import { mountDoc } from '../editor/mount.ts';
import { headingInfo, normalize, ordinary } from '../markdown/profiles.ts';
import { normalizeRevtexSettings } from '../markdown/revtex/options.ts';
import { persist } from '../storage/workspace.ts';
import { showPrefsBase } from './preferences.ts';
import { renderSidebar } from './sidebar.ts';

/* 1.2.7（M32）：偏好設定不再插入「國際論文模板」頁。期刊、欄數、紙張等在國際論文右半邊的
   「版面設定」（23.js）調整，改了立刻重新編譯；那一頁是同一組設定的重複，另附一個不準確的
   HTML 三頁仿真預覽，以及唯一一顆進入舊「REVTeX 頁面所見即所得」主題的按鈕（M29 盤點 H2）。
   revtexPrefsPage 等函式暫時保留未用，舊主題退役時一起處理。 */
export function showPrefsLayer1(){ normalizeRevtexSettings(); showPrefsBase(); }
function setProfile(name,save=true){settings.markdownProfile=PROFILES[name]?name:'legacy-current';settings.markdownOptions={};if(save&&typeof persist==='function')persist();remount();return options();}
function setOption(key,value,save=true){if(!BOOL_KEYS.includes(key))throw new Error('unknown-markdown-option:'+key);normalize();settings.markdownOptions[key]=!!value;if(save&&typeof persist==='function')persist();remount();return options();}
function remount(){try{cp162Invalidate();}catch(_){}const f=typeof activeFile==='function'?activeFile():null;if(f&&typeof mountDoc==='function')mountDoc(f.content);if(typeof renderSidebar==='function')renderSidebar();}
function installPrefs(){
 /* 1.2.7（M32）：放在偏好設定「一般」最下面預設收合的「進階：Markdown 語法」裡。
    這些是語法層的選項，只有熟悉 Markdown 的人才需要；說明改成看得懂效果的白話。 */
 const host=document.querySelector('#ekp-md-compat .ekp-adv-body');if(!host||document.getElementById('pf-md-profile'))return;
 const o=options();
 const sw=(id,label,on)=>`<label class="ekp-row ekp-switch" for="${id}"><span class="ekp-label"><span>${label}</span></span><span class="ekp-ctl"><input type="checkbox" role="switch" id="${id}" ${on?'checked':''}></span></label>`;
 host.innerHTML=`<p class="ekp-lead">${TT('一般寫作維持預設就好；熟悉 Markdown 語法、需要和其他編輯器一致時才調整。只影響一般 Markdown，論文模式與臺灣論文不受影響。','The defaults suit ordinary writing. Change these only to match another Markdown editor. Paper mode and Taiwan thesis are not affected.')}</p>
 <div class="ekp-row"><div class="ekp-label"><label for="pf-md-profile">${TT('解析方式','Parser')}</label></div><div class="ekp-ctl"><select class="ekp-select" id="pf-md-profile"><option value="legacy-current">${TT('預設','Default')}</option><option value="ekdeta-loose">${TT('寬鬆','Loose')}</option><option value="strict">${TT('嚴格','Strict')}</option></select></div></div>
 ${sw('pf-md-highlight',TT('==文字== 顯示成螢光標記','==text== shows as a highlight'),o.enableHighlight)}
 ${sw('pf-md-sub',TT('~x~ 顯示成下標','~x~ shows as subscript'),o.enableSubscript)}
 ${sw('pf-md-sup',TT('^x^ 顯示成上標','^x^ shows as superscript'),o.enableSuperscript)}
 ${sw('pf-md-autolink',TT('網址自動變成連結','Web addresses become links'),!o.noAutoLink)}
 ${sw('pf-md-unicode',TT('輸入法換成的全形或彎引號，也照語法解讀','Read IME-replaced punctuation as syntax'),o.remapUnicodePunctuation)}
 ${sw('pf-md-smart-dash',TT('-- 與 ... 顯示成破折號、刪節號','Show -- and ... as dashes and ellipses'),o.smartDash)}
 ${sw('pf-md-smart-quote',TT('直引號顯示成彎引號','Show straight quotes as curly quotes'),o.smartQuote)}
 ${sw('pf-md-legacy-math',TT('\\(…\\) 與 \\[…\\] 也當成數學','Treat \\(…\\) and \\[…\\] as math'),!o.noLegacyMath)}`;
 const sel=host.querySelector('#pf-md-profile');(sel as HTMLInputElement).value=settings.markdownProfile;
 sel.addEventListener('change',()=>{setProfile((sel as HTMLInputElement).value);showPrefs();const d=document.getElementById('ekp-md-compat');if(d)(d as any).open=true;});
 host.querySelector('#pf-md-highlight').addEventListener('change',e=>setOption('enableHighlight',(e.target as HTMLInputElement).checked));
 host.querySelector('#pf-md-sub').addEventListener('change',e=>setOption('enableSubscript',(e.target as HTMLInputElement).checked));
 host.querySelector('#pf-md-sup').addEventListener('change',e=>setOption('enableSuperscript',(e.target as HTMLInputElement).checked));
 host.querySelector('#pf-md-autolink').addEventListener('change',e=>setOption('noAutoLink',!(e.target as HTMLInputElement).checked));
 host.querySelector('#pf-md-unicode').addEventListener('change',e=>setOption('remapUnicodePunctuation',(e.target as HTMLInputElement).checked));
 host.querySelector('#pf-md-smart-dash').addEventListener('change',e=>{setOption('convertSmartOnRender',(e.target as HTMLInputElement).checked||options().smartQuote,false);setOption('smartDash',(e.target as HTMLInputElement).checked);});
 host.querySelector('#pf-md-smart-quote').addEventListener('change',e=>{setOption('convertSmartOnRender',(e.target as HTMLInputElement).checked||options().smartDash,false);setOption('smartQuote',(e.target as HTMLInputElement).checked);});
 host.querySelector('#pf-md-legacy-math').addEventListener('change',e=>setOption('noLegacyMath',!(e.target as HTMLInputElement).checked));
}
export function showPrefs(){showPrefsLayer1();installPrefs();}

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
normalize();
window.__CP163C_PROFILE__=Object.freeze({checkpoint:'CP163C',version:'1.0.12',profiles:PROFILES,options,normalize,setProfile,setOption,headingInfo,get ordinary(){return ordinary();}});
}
