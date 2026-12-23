/* 清單與引言解析需要的「目前文件」。 */
import { losslessActiveDoc } from './lossless-bridge.ts';
import { cp191ExportContext } from '../markdown/containers/parse.ts';

export function cp162Doc(){ if(cp191ExportContext)return null;try{return typeof losslessActiveDoc==='function'?losslessActiveDoc():null;}catch(_){return null;} }
