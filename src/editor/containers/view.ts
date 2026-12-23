/* 目前投影在畫面上的段落登記表。 */
import { editor, inPaperMode, settings } from '../../core/state.ts';
import { cp191PendingPlans } from '../../markdown/containers/inline.ts';

export let cp191View=null;
export const cp191PaperGroups=new Map();
const cp191PaginationStruts=new WeakSet();
export function cp191Dispatch(method,...args){
  return cp191View&&typeof cp191View[method]==='function'?cp191View[method](...args):{handled:false,stale:false,point:null};
}
function cp191PaginationStrutShape(node){
  return !!(node?.nodeType===1&&node.tagName==='SPAN'&&node.getAttribute('data-pstrut')==='1'&&node.childNodes.length===0&&node.getAttribute('data-si')===null&&node.getAttribute('data-mi')===null);
}
export function cp191IsPaginationStrut(node){return cp191PaginationStruts.has(node)&&cp191PaginationStrutShape(node);}
export function cp191RecordPaginationStruts(host,before){
  for(const node of host?.querySelectorAll?.('span[data-pstrut]')||[])if(!before.has(node)&&cp191PaginationStrutShape(node))cp191PaginationStruts.add(node);
}
export function cp162PaperProjectionForbidden(){
  return typeof inPaperMode==='function' && inPaperMode() && !settings.srcmode;
}
/* 整批登記時，段落元素由呼叫的人給一份名單，不必每登記一段就從頭數一次 editor.children。 */
let cp191Rows=null;
export function cp191OwnerAt(i){return cp191Rows?cp191Rows[i]:editor.children[i];}
/* 登記 host 裡的全部段落，回傳畫面上出現過的段落編號。已經登記好、之後沒有變動的不重做。 */
export function cp191BindParagraphs(host,rows=null){
  const painted=new Set(),list=[];
  for(const el of [...(host.matches?.('[data-cp191-paragraph]')?[host]:[]),...host.querySelectorAll('[data-cp191-paragraph]')]){
    const id=el.getAttribute('data-cp191-paragraph'),plan=cp191PendingPlans.get(id);painted.add(id);if(plan)list.push([el,plan]);
  }
  if(!cp191View)return painted;
  cp191Rows=rows;
  try{cp191View.registerAll(list);}finally{cp191Rows=null;}
  return painted;
}
export function cp191UnbindWithin(host){
  if(!cp191View||!host)return;
  if(host.hasAttribute?.('data-cp191-paragraph'))cp191View.unregister(host);
  for(const el of host.querySelectorAll?.('[data-cp191-paragraph]')||[])cp191View.unregister(el);
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setCp191View(value) { cp191View = value; return value; }
