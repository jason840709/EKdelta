import { escapeHtml } from '../../core/settings-rules.ts';
import { splitToBlocks } from '../block-split.ts';
import { highlight, markdownNestedItem } from '../code-highlight.ts';
import {
  cp162Frag,
  cp162NodeAttrs,
  cp162Softbreak,
  cp190InlineBuffer,
  cp191ExportInline,
  cp191ExportReferences,
  cp191PendingPlans,
  cp191PolicyKey,
} from './inline.ts';
import {
  cp162LineSegment,
  cp162NodeSeq,
  cp162Parse,
  cp191ExportContext,
  setCp162NodeSeq,
  setCp191ExportContext,
} from './parse.ts';
import { cp162DFootDefParts } from '../definitions.ts';
import { markdownParagraphInline } from '../inline-render.ts';
import {
  markdownInlineSyntax,
  markdownParagraphContext,
  mdMetaEnabledHere,
  setMarkdownParagraphContext,
} from '../inline-syntax.ts';
import { mathSeq, setMathSeq, setStyleSeq, styleSeq } from '../math-render.ts';
import { markdownOptions } from '../profile-options.ts';
import { renderBlockHTML } from '../render.ts';

function cp191ExportToc(ast){
  const headings=ast.children.filter(n=>n.type==='heading'||n.type==='setext_heading');
  const items=headings.map(n=>`<li class="md-toc-lv${n.meta.level}"><span>${cp191ExportInline((n.contentLines||n.lines).map(l=>l.text).join('\n'))}</span></li>`).join('');
  return '<nav class="md-toc"><div class="md-toc-title">Table of Contents</div><ol>'+(items||'<li class="md-toc-empty">（尚無標題）</li>')+'</ol></nav>';
}
function cp191ExportNode(n,ast,depth=0){
  const children=()=>n.children.map(c=>cp191ExportNode(c,ast,depth+1)).join('');
  switch(n.type){
    case 'paragraph':return n.lines.length===1?renderBlockHTML(n.lines[0].text):'<p class="md-p">'+cp191ExportInline(n.lines.map(l=>l.text).join('\n'))+'</p>';
    case 'heading':case 'setext_heading':return renderBlockHTML(n.raw||n.lines.map(l=>l.text).join('\n'));
    case 'blank':return '<p class="md-p md-empty"><br></p>';
    case 'blockquote':return '<blockquote class="md-quote">'+children()+'</blockquote>';
    case 'alert':{const label=n.meta.alert||'note';return `<div class="md-alert md-alert-${escapeHtml(label)}"><div class="md-alert-title">${escapeHtml(label.toUpperCase())}</div><div class="md-alert-body">${children()}</div></div>`;}
    case 'list':{const tag=n.meta.kind==='ol'?'ol':'ul';return `<${tag} class="md-list md-lv${depth%3}"${tag==='ol'?' start="'+n.meta.start+'"':''}>`+children()+`</${tag}>`;}
    case 'list_item':{const task=n.meta.task;return '<li'+(task?' class="task'+(n.meta.checked?' done':'')+'"':'')+'>'+(task?'<input type="checkbox" disabled'+(n.meta.checked?' checked':'')+'>':'')+children()+'</li>';}
    case 'fence':case 'indented_code':{const body=(n.bodyLines||[]).map(l=>l.text).join('\n'),lang=n.meta.lang||'';if(/^(?:math$|katex$|revtex-|twthesis-)/i.test(lang))return renderBlockHTML(n.raw||n.lines.map(l=>l.text).join('\n'));return '<pre class="md-pre"><code'+(lang?' class="language-'+escapeHtml(lang)+'"':'')+'>'+(typeof highlight==='function'?highlight(body,lang):escapeHtml(body))+'</code></pre>';}
    case 'hr':return '<hr class="md-hr">';
    case 'toc':return cp191ExportToc(ast);
    case 'definition':{
      if(n.meta?.defKind!=='footnote')return '';
      const raw=n.lines.map(l=>l.text).join('\n'),p=cp162DFootDefParts(raw);return p?'<p class="fn-line" id="fn-def-'+escapeHtml(p.name)+'"><span class="fn-tag">['+escapeHtml(p.name)+']</span>: '+cp191ExportInline(p.content)+'</p>':escapeHtml(raw);
    }
    case 'table':case 'html_block':case 'meta_block':case 'atomic':return renderBlockHTML(n.raw);
    default:return children();
  }
}
/* 要拿掉的屬性名稱一定接在空白後面；整個標籤裡都找不到，就原樣留著，不必逐個屬性拆開再接回去。 */
const EXPORT_PRIVATE=/\s(?:contenteditable|draggable|data-(?:si|mi|il|cp\d|struct|toc-block))/i;
function cp191ExportClean(html){
  return String(html).replace(/<\/?[A-Za-z][A-Za-z0-9:.-]*(?:(?:"[^"]*"|'[^']*'|[^"'<>])*)>/g,tag=>{
    if(tag.charCodeAt(1)===47||!EXPORT_PRIVATE.test(tag))return tag;
    const first=tag.match(/^<[A-Za-z][A-Za-z0-9:.-]*/)[0];let out=first,from=first.length;
    const attrs=/\s+([^\s\/=<>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;attrs.lastIndex=from;let m;
    while((m=attrs.exec(tag))){const name=m[1].toLowerCase();if(/^(?:contenteditable|draggable)$/.test(name)||/^data-(?:si|mi|il|cp\d.*|struct.*|toc-block)$/.test(name))out+=tag.slice(from,m.index);else out+=tag.slice(from,attrs.lastIndex);from=attrs.lastIndex;}
    return out+tag.slice(from);
  });
}
export function cp191ExportHTMLBody(raw){
  const source=String(raw==null?'':raw).replace(/\r\n?/g,'\n'),previous=cp191ExportContext,paragraphContext=markdownParagraphContext,seq=cp162NodeSeq,si=styleSeq,mi=mathSeq;
  setCp191ExportContext({source,rows:[],refs:new Map()});setMarkdownParagraphContext({export:true,styles:[],tokens:[]});
  try{
    setCp162NodeSeq(0);const rows=splitToBlocks(source);cp191ExportContext.rows=rows;
    const ast=cp162Parse(rows,{strict:markdownOptions().strictMarkdown===true});
    cp191ExportContext.refs=cp191ExportReferences(ast);
    return cp191ExportClean(ast.children.map(n=>cp191ExportNode(n,ast)).join('\n'));
  }finally{setCp191ExportContext(previous);setMarkdownParagraphContext(paragraphContext);setCp162NodeSeq(seq);setStyleSeq(si);setMathSeq(mi);}
}
function cp162RenderParagraph(n){
  const open=`<p class="md-p cp162-paragraph"${cp162NodeAttrs(n)}`;
  const parts=n.lines.map(l=>{const q=cp162LineSegment(l);return {i:q.blockIndex,a:q.localStart,text:l.text};});
  /* The opt-in metadata pilot keeps literal token DOM and its established
     per-record textContent invariant. Normal editing uses one paragraph registry. */
  const joined=typeof markdownParagraphInline==='function'&&!mdMetaEnabledHere()?markdownParagraphInline(parts,{mode:'md',policyKey:cp191PolicyKey()}):null;
  if(joined&&!joined.plan.fallback){
    cp191PendingPlans.set(n.id,joined.plan);
    return open+` data-cp191-paragraph="${n.id}">`+(joined.html||'<span class="struct-empty-anchor" data-struct-empty-line="1">​</span>')+'</p>';
  }
  const buffer=cp190InlineBuffer(parts),syntax=markdownInlineSyntax(buffer.text),literal=!!syntax.fallback;
  let h=open+'>';n.lines.forEach((l,i)=>{if(i)h+=cp162Softbreak(n.lines[i-1],l);h+=cp162Frag(l,'',literal);});return h+'</p>';
}
function cp162RenderHeading(n){
  const l=n.contentLines&&n.contentLines[0]?n.contentLines[0]:n.lines[0],lv=n.meta.level;
  return `<h${lv} class="md-h cp162-heading${n.meta.loose?' cp162-heading-loose':''}" data-cp162-heading="${lv}"${cp162NodeAttrs(n)}>${cp162Frag(l)}</h${lv}>`;
}
function cp162RenderSetext(n){
  const l=n.contentLines&&n.contentLines[0]?n.contentLines[0]:n.lines[0],lv=n.meta.level;
  return `<h${lv} class="md-h cp162-heading cp162-setext-heading" data-cp162-heading="${lv}"${cp162NodeAttrs(n)}>${cp162Frag(l)}</h${lv}>`;
}
function cp162RenderIndentedCode(n){
  const body=(n.bodyLines||[]).map(x=>x.text).join('\n');
  return `<pre class="md-pre cp162-indented-code"${cp162NodeAttrs(n)}><code>${typeof highlight==='function'?(highlight(body,'')||'<br>'):escapeHtml(body)}</code></pre>`;
}
function cp162RenderAlert(n,depth){
  const label=(n.meta&&n.meta.alert)||'note';
  return `<div class="md-alert cp162-alert md-alert-${label}" data-alert="${label}"${cp162NodeAttrs(n)}><div class="md-alert-title">${escapeHtml(label.toUpperCase())}</div><div class="md-alert-body">${cp162RenderChildren(n.children,depth+1)}</div></div>`;
}
function cp162RenderFence(n){
  const body=(n.bodyLines||[]).map(x=>x.text).join('\n'),lang=n.meta.lang||'';
  return `<pre class="md-pre cp162-fence${/^(revtex|twthesis|npl)-/i.test(lang)?' ekd-wrap-fence':''}" data-cp162-fence-closed="${n.meta.closed?'1':'0'}"${cp162NodeAttrs(n)}>${lang?`<span class="lang-tag">${escapeHtml(lang)}</span>`:''}<code>${typeof highlight==='function'?(highlight(body,lang)||'<br>'):escapeHtml(body)}</code></pre>`;
}
function cp162RenderChildren(children,depth){return (children||[]).map(x=>cp162RenderNode(x,depth)).join('');}
function cp162RenderListItem(item,depth){
  const task=item.meta.task,cls=`cp162-list-item${task?' task'+(item.meta.checked?' done':''):''}`;
  let body=cp162RenderChildren(item.children,depth+1);
  if(task)body=`<input type="checkbox" class="task-check cp162-task-check" data-cp162-source-index="${item.blockRange.start}"${item.meta.checked?' checked':''}><div class="cp162-task-body">${body}</div>`;
  return `<li class="${cls}" data-cp162-source-index="${item.blockRange.start}"${cp162NodeAttrs(item)}>${body}</li>`;
}
function cp162RenderList(n,depth){
  const tag=n.meta.kind==='ol'?'ol':'ul',start=tag==='ol'?` start="${n.meta.start}"`:'';
  return `<${tag} class="md-list cp162-list md-lv${depth%3}"${start} data-cp162-container="list"${cp162NodeAttrs(n)}>${n.children.map(x=>cp162RenderListItem(x,depth)).join('')}</${tag}>`;
}
export function cp162RenderNodeBase(n,depth=0){
  switch(n.type){
    case 'paragraph':return cp162RenderParagraph(n);
    case 'heading':return cp162RenderHeading(n);
    case 'setext_heading':return cp162RenderSetext(n);
    case 'blank':return `<p class="md-p cp162-blank"${cp162NodeAttrs(n)}><br></p>`;
    case 'list':return cp162RenderList(n,depth);
    case 'blockquote':return `<blockquote class="md-quote cp162-blockquote" data-cp162-container="blockquote"${cp162NodeAttrs(n)}>${cp162RenderChildren(n.children,depth+1)}</blockquote>`;
    case 'alert':return cp162RenderAlert(n,depth);
    case 'fence':return cp162RenderFence(n);
    case 'indented_code':return cp162RenderIndentedCode(n);
    case 'hr':return `<hr class="md-hr"${cp162NodeAttrs(n)}>`;
    case 'table':case 'html_block':case 'meta_block':case 'toc':case 'definition':case 'atomic':return `<div class="cp162-atomic-host"${cp162NodeAttrs(n)}>${typeof renderBlockHTML==='function'?renderBlockHTML(n.raw):escapeHtml(n.raw)}</div>`;
    default:return cp162RenderChildren(n.children,depth);
  }
}
export function cp162HasDeepSemantics(n){
  if(n.type==='paragraph')return n.lines.length>1;
  if(n.type==='indented_code')return n.lines.length===1&&markdownNestedItem(n.lines[0].record.raw);   // 不在清單裡：逐段看會以為是清單項目，照這裡的判斷畫成程式碼
  if(n.type==='blockquote'||n.type==='alert'){
    if(n.blockRange.end>n.blockRange.start)return true;
    return n.type==='alert'||n.children.some(x=>x.type!=='paragraph'||x.lines.length>1);
  }
  if(n.type==='list'){
    if(n.blockRange.end>n.blockRange.start)return true;
    return n.children.some(it=>it.children.some(x=>x.type!=='paragraph'||x.lines.length>1));
  }
  return false;
}

/* Atomic projection hosts carry their canonical source index. */

export function cp162RenderNode(n,depth=0){
  if(['table','html_block','definition'].includes(n.type)){
    const i=n.blockRange&&Number.isFinite(n.blockRange.start)?n.blockRange.start:-1;
    return `<div class="cp162-atomic-host cp162d-atomic-host" data-cp162-source-index="${i}" data-cp162-atomic-type="${n.type}"${cp162NodeAttrs(n)}>${renderBlockHTML(n.raw)}</div>`;
  }
  return cp162RenderNodeBase(n,depth);
}
