/* 內建文件的身分：哪些編號是內建的、使用者自己有幾份。內容在 documents/seeds.js。 */
import { files } from './state.ts';

/* CP93/CP130:六份內建文件是執行期唯讀來源；中文／英文 TW_THESIS 模板各自獨立。
   內建文件不寫入 localStorage / window.storage / backup / linked folder；切離文件時重建目前版本原文。
   特殊身分同時由保留 id + builtinKind 判定，名稱完全不參與 runtime 判定，因此同名使用者文件仍是普通文件。 */
export const BUILTIN_DOC_IDS = Object.freeze({
  welcome:'builtin:welcome', manual:'builtin:manual', notes:'builtin:notes',
  twthesis:'builtin:twthesis', twthesisEn:'builtin:twthesis-en', revtex:'builtin:revtex',
});
export const BUILTIN_DOC_ORDER = Object.freeze(['welcome', 'manual', 'notes', 'twthesis', 'twthesisEn', 'revtex']);
export const BUILTIN_DOC_ID_SET = new Set(Object.values(BUILTIN_DOC_IDS));
export function isBuiltinFile(f){
  return !!f && BUILTIN_DOC_IDS[f.builtinKind] === f.id;
}
export function userFileCount(){ return files.reduce((n, f) => n + (isBuiltinFile(f) ? 0 : 1), 0); }

/* Sixth built-in document: the exact Markdown seed is immutable at runtime. */
export let SEED_REVTEX;

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setSEED_REVTEX(value) { SEED_REVTEX = value; return value; }
