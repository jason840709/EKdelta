import { blocks } from '../core/state.ts';
import { cp162Doc } from './active-containers.ts';
import { CP162_NODE_TYPES, cp162Walk } from '../markdown/containers/parse.ts';

/* 清單與引言結構的自我檢查。每次重畫都會留一份，但只有檢查工具會打開來看，
   所以先記住當時的段落與原文（都是不會變的字串），真的有人讀結果才逐行比對。 */
export function cp162Audit(ast){
  const rows=blocks.slice(),live=cp162Doc(),doc=live&&typeof live.fork==='function'?live.fork():live;
  let result=null;
  const audit=()=>result??=cp162AuditNow(ast,rows,doc);
  return {get ok(){return audit().ok;},get errors(){return audit().errors;},nodes:ast.stats.nodes,containers:ast.stats.containers,blocks:rows.length,get normalizedLength(){return audit().normalizedLength;}};
}
function cp162AuditNow(ast,rows,doc){
  const errors=[],source=rows.join('\n');
  if(doc&&typeof doc.getNormalizedText==='function'&&doc.getNormalizedText()!==source)errors.push('lossless-normalized-mismatch');
  const raw=doc?doc.serialize():'';
  cp162Walk(ast,n=>{
    if(!CP162_NODE_TYPES.has(n.type))errors.push('unknown-type:'+n.type);
    const s=n.source||{};if(s.normalizedStart>s.normalizedEnd||s.normalizedStart<0||s.normalizedEnd>source.length)errors.push('range:'+n.id);
    for(const g of s.segments||[]){
      const b=rows[g.blockIndex]??'';
      if(source.slice(g.normalizedStart,g.normalizedEnd)!==b.slice(g.localStart,g.localEnd))errors.push('segment-normalized:'+n.id);
      if(doc&&raw.slice(doc.rawOffsetFromNormalized(g.normalizedStart),doc.rawOffsetFromNormalized(g.normalizedEnd))!==raw.slice(g.rawStart,g.rawEnd))errors.push('segment-raw:'+n.id);
    }
  });
  return {ok:errors.length===0,errors,normalizedLength:source.length};
}
