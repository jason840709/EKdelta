/* Markdown 語法的各種設定檔，以及目前生效的選項。 */
import { settings } from '../core/state.ts';

export const PROFILES=Object.freeze({
  'legacy-current':Object.freeze({strictMarkdown:false,strictNumberStartOnNewLine:false,noAutoLink:false,enableHighlight:true,enableSubscript:false,enableSuperscript:false,enableAlert:true,blockHTML:true,enableInlineMath:true,gitlabMath:true,noLegacyMath:false,convertSmartOnRender:false,remapUnicodePunctuation:false,smartDash:false,smartQuote:false,twoHyphensToEm:false}),
  'ekdeta-loose':Object.freeze({strictMarkdown:false,strictNumberStartOnNewLine:false,noAutoLink:false,enableHighlight:false,enableSubscript:false,enableSuperscript:false,enableAlert:true,blockHTML:true,enableInlineMath:true,gitlabMath:true,noLegacyMath:false,convertSmartOnRender:false,remapUnicodePunctuation:false,smartDash:false,smartQuote:false,twoHyphensToEm:false}),
  'strict':Object.freeze({strictMarkdown:true,strictNumberStartOnNewLine:true,noAutoLink:false,enableHighlight:false,enableSubscript:false,enableSuperscript:false,enableAlert:true,blockHTML:true,enableInlineMath:true,gitlabMath:true,noLegacyMath:false,convertSmartOnRender:false,remapUnicodePunctuation:false,smartDash:false,smartQuote:false,twoHyphensToEm:false})
});
export const BOOL_KEYS=['strictMarkdown','strictNumberStartOnNewLine','noAutoLink','enableHighlight','enableSubscript','enableSuperscript','enableAlert','blockHTML','enableInlineMath','gitlabMath','noLegacyMath','convertSmartOnRender','remapUnicodePunctuation','smartDash','smartQuote','twoHyphensToEm'];
export function options(){const p=PROFILES[settings.markdownProfile]||PROFILES['legacy-current'];return Object.assign({},p,settings.markdownOptions||{});}
/** 給解析與渲染用的目前選項。畫一段文字會問十幾次，所以設定沒變就回傳同一份；拿到的人不可以改它。
    鍵是設定檔加上每一個覆寫的名稱與值（逐項核對，因為設定可能被原地修改）。 */
let shared=null,sharedProfile=null,sharedOverrides=[];
export function markdownOptions(){
  const profile=PROFILES[settings.markdownProfile]||PROFILES['legacy-current'],overrides=settings.markdownOptions||{};
  let n=0,same=!!shared&&profile===sharedProfile;
  for(const key in overrides){const e=same&&sharedOverrides[n++];if(!e||e[0]!==key||e[1]!==overrides[key]){same=false;break;}}
  if(same&&n===sharedOverrides.length)return shared;
  sharedProfile=profile;sharedOverrides=Object.entries(overrides);return shared=options();
}
