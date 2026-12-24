/* 原始碼模式的著色鏡像與行號。textarea 本身透明，真正看到的字是下面這一層；
   兩層的換行必須完全一致，所以每個邏輯行只有一個文字節點，顏色用 CSS Highlight 疊上去。 */
import { settings, srcGutterInner, srcHighlight, srcview } from '../core/state.ts';
import { markdownDirectTokens } from '../markdown/inline-syntax.ts';

export let srcLineMeta: { start: number; length: number }[] = [], srcDecorRaf = 0, srcMeasureRaf = 0;
/* 1.1.7.5：parser 只產生 range metadata；可見 DOM 不再為 token 切 span。
   每個邏輯行維持單一 Text node，才能與原生 textarea 共用斷行點。 */
export const SRC_SYNTAX_KINDS=Object.freeze([
  'front','quote','marker','list','task','heading','strong','em','strike','code','fence',
  'link','url','image','html','comment','math','table'
]);
export function srcPushToken(out,kind,start,end){
  const a=Math.max(0,Number(start)||0),b=Math.max(a,Number(end)||0);
  if(b>a&&SRC_SYNTAX_KINDS.includes(kind))out.push({kind,start:a,end:b});
}
export function srcInlineTokens(text,base,out){
  const s=String(text==null?'':text),shift=Math.max(0,Number(base)||0),dst=out||[];
  const direct=typeof markdownDirectTokens==='function'?markdownDirectTokens(s):null;
  let scan=s;
  if(direct){
    const chars=s.split('');
    for(const token of direct){
      const args=token.args?token.args.start:token.label.end+1;
      srcPushToken(dst,token.kind==='image'?'image':'link',shift+token.start,shift+args);
      srcPushToken(dst,'url',shift+args,shift+token.end);
      for(let i=token.start;i<token.end;i++)chars[i]=' ';
    }
    scan=chars.join('');
  }
  const re=/(<!--.*?-->|!\[[^\]\n]*\]\([^\)\n]*\)|\[[^\]\n]+\]\([^\)\n]*\)|`+[^`\n]*`+|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~\n]+~~|==[^=\n]+==|\$[^$\n]+\$|https?:\/\/[^\s<]+|<\/?[A-Za-z][^>\n]*>)/g;
  let m;
  while((m=re.exec(scan))){
    const x=m[0],a=shift+m.index,b=a+x.length;
    if(direct&&(x.startsWith('![')||x.startsWith('[')))continue;
    if(x.startsWith('<!--'))srcPushToken(dst,'comment',a,b);
    else if(x.startsWith('![')){
      const q=x.match(/^(!\[[^\]]*\])(\([^)]*\))$/);
      if(q){srcPushToken(dst,'image',a,a+q[1].length);srcPushToken(dst,'url',a+q[1].length,b);}else srcPushToken(dst,'image',a,b);
    }else if(x.startsWith('[')){
      const q=x.match(/^(\[[^\]]+\])(\([^)]*\))$/);
      if(q){srcPushToken(dst,'link',a,a+q[1].length);srcPushToken(dst,'url',a+q[1].length,b);}else srcPushToken(dst,'link',a,b);
    }else if(x[0]==='`')srcPushToken(dst,'code',a,b);
    else if(x.startsWith('**')||x.startsWith('__')||x.startsWith('=='))srcPushToken(dst,'strong',a,b);
    else if((x.startsWith('*')&&x.endsWith('*'))||(x.startsWith('_')&&x.endsWith('_')))srcPushToken(dst,'em',a,b);
    else if(x.startsWith('~~'))srcPushToken(dst,'strike',a,b);
    else if(x[0]==='$')srcPushToken(dst,'math',a,b);
    else if(/^https?:/.test(x))srcPushToken(dst,'url',a,b);
    else srcPushToken(dst,'html',a,b);
  }
  return dst;
}
/** paint 為 false 時只更新狀態（圍欄、檔頭、註解），不找著色範圍。會改變狀態的情形都在最前面。 */
export function srcLineTokens(line,st,idx,paint=true){
  const x=String(line==null?'':line),out=[];
  if(st.comment){
    const end=x.indexOf('-->');
    if(end<0){srcPushToken(out,'comment',0,x.length);return out;}
    st.comment=false;srcPushToken(out,'comment',0,end+3);if(paint)srcInlineTokens(x.slice(end+3),end+3,out);return out;
  }
  if(x.includes('<!--')&&!x.includes('-->')){
    const p=x.indexOf('<!--');st.comment=true;if(paint)srcInlineTokens(x.slice(0,p),0,out);srcPushToken(out,'comment',p,x.length);return out;
  }
  if(idx===0&&/^---\s*$/.test(x)){st.front=true;srcPushToken(out,'front',0,x.length);return out;}
  if(st.front){if(/^(---|\.\.\.)\s*$/.test(x))st.front=false;srcPushToken(out,'front',0,x.length);return out;}
  const fm=x.match(/^\s*(`{3,}|~{3,})(.*)$/);
  if(fm){if(!st.fence)st.fence=fm[1][0];else if(fm[1][0]===st.fence)st.fence='';srcPushToken(out,'fence',0,x.length);return out;}
  if(st.fence){srcPushToken(out,'code',0,x.length);return out;}
  if(!paint)return out;
  const h=x.match(/^(\s{0,3})(#{1,6})(\s+)(.*)$/);
  if(h){const a=h[1].length,b=a+h[2].length+h[3].length;srcPushToken(out,'marker',a,b);srcPushToken(out,'heading',b,x.length);return out;}
  const q=x.match(/^(\s*)(>+)(\s?)(.*)$/);
  if(q){const a=q[1].length,b=a+q[2].length+q[3].length;srcPushToken(out,'quote',a,x.length);srcInlineTokens(q[4],b,out);return out;}
  const li=x.match(/^(\s*)((?:[-+*]|\d+[.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/);
  if(li){const a=li[1].length,b=a+li[2].length+li[3].length;srcPushToken(out,'list',a,b);let p=b;if(li[4]){srcPushToken(out,'task',p,p+li[4].length);p+=li[4].length;}srcInlineTokens(li[5],p,out);return out;}
  if(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(x)){srcPushToken(out,'marker',0,x.length);return out;}
  if(/^\s*\|?.*\|.*\|?\s*$/.test(x)){
    let p=0;
    for(let i=0;i<=x.length;i++)if(i===x.length||x[i]==='|'){
      srcInlineTokens(x.slice(p,i),p,out);if(i<x.length)srcPushToken(out,'table',i,i+1);p=i+1;
    }
    return out;
  }
  if(/^\s*\$\$/.test(x)){srcPushToken(out,'math',0,x.length);return out;}
  if(/^\s*<[^>]+>/.test(x)){srcPushToken(out,'html',0,x.length);return out;}
  return srcInlineTokens(x,0,out);
}
export function srcCssHighlightsAvailable(){
  return typeof CSS!=='undefined'&&!!CSS.highlights&&typeof Highlight==='function';
}
export function srcLineIndexAtOffset(off){
  if (!srcLineMeta.length) return 0;
  const v=Math.max(0,Math.min(Number(off)||0,srcview.value.length));
  let lo=0,hi=srcLineMeta.length-1;
  while(lo<=hi){ const m=(lo+hi)>>1; if(srcLineMeta[m].start<=v) lo=m+1; else hi=m-1; }
  return Math.max(0,Math.min(srcLineMeta.length-1,hi));
}
export function srcSyncScroll(){
  if (!srcHighlight || !srcGutterInner) return;
  srcHighlight.style.transform='translate(' + (-srcview.scrollLeft) + 'px,' + (-srcview.scrollTop) + 'px)';
  srcGutterInner.style.transform='translateY(' + (-srcview.scrollTop) + 'px)';
  paintNear();
}
/* 1.1.7.5：透明 textarea 與著色鏡像是一個幾何交易。clientWidth／
   offsetWidth 只回傳整數，但 REVTeX 分隔線可停在 1/64 CSS px；只同步整數寬度
   會在單字臨界點讓其中一層多換一個 visual row。 */
export let srcLayoutTrackRaf=0,srcLayoutTrackUntil=0;
export function srcMirrorLayoutWidth(){
  if(!srcview)return 1;
  const rectWidth=srcview.getBoundingClientRect().width;
  const nonClient=Math.max(0,srcview.offsetWidth-srcview.clientWidth);
  return Math.max(1,rectWidth-nonClient);
}
export function srcSyncMirrorGeometry(measureGutter){
  if (!settings.srcmode || !srcHighlight || !srcview) return false;
  const width=srcMirrorLayoutWidth(),old=parseFloat(srcHighlight.style.width)||0;
  const changed=Math.abs(old-width)>.001;
  if (changed){
    srcHighlight.style.width=width+'px';
    /* Flush the mirror width before a pointer default action can place the native
       textarea caret from a different wrap geometry. */
    void srcHighlight.offsetWidth;
  }
  srcSyncScroll();
  if (measureGutter) srcMeasureGutter();
  return changed;
}
export function srcTrackLayout(ms){
  if (!settings.srcmode) return;
  const span=Math.max(48,Number(ms)||0);
  srcLayoutTrackUntil=Math.max(srcLayoutTrackUntil,performance.now()+span);
  if (srcLayoutTrackRaf) return;
  const tick=()=>{
    srcLayoutTrackRaf=0;
    if (!settings.srcmode) return;
    srcSyncMirrorGeometry(false);
    if (performance.now()<srcLayoutTrackUntil) srcLayoutTrackRaf=requestAnimationFrame(tick);
    else srcSyncMirrorGeometry(true);
  };
  srcSyncMirrorGeometry(false);
  srcLayoutTrackRaf=requestAnimationFrame(tick);
}
/* 目前標成「正在編輯」的那一行與它的行號 */
let activeLine: Element | null = null, activeNumber: Element | null = null;
export function srcUpdateActiveLine(){
  const i=srcLineIndexAtOffset(srcview.selectionStart||0),line=srcHighlight?.children[i]??null,number=srcGutterInner?.children[i]??null;
  if(activeLine!==line)activeLine?.classList.remove('active');
  if(activeNumber!==number)activeNumber?.classList.remove('active');
  line?.classList.add('active');number?.classList.add('active');
  activeLine=line;activeNumber=number;
}

/* 著色鏡像：一行一個元素。打一個字只有那一行會變，所以記住每一行的文字、進入這一行時的狀態
   （是不是在圍欄、檔頭、註解裡面）和它的著色範圍，下次只重做文字或狀態不同的行。
   一行的著色只由這兩項加上「是不是第一行」決定，都相同就一定相同。 */
interface Row { text: string; before: string; el: HTMLElement; node: Text; paint: [string, StaticRange][] }
interface ScanState { fence: string; front: boolean; comment: boolean }
let rows: Row[] = [];
let paints: Map<string, any> | null = null;   // 每種語法一個 Highlight，整個工作階段共用
const stateKey=(st: ScanState,i: number)=>`${st.fence}|${st.front?1:0}|${st.comment?1:0}|${i?'':'首'}`;

function paintsReady(): Map<string, any> | null {
  if(!srcCssHighlightsAvailable())return null;
  if(!paints){paints=new Map();for(const kind of SRC_SYNTAX_KINDS){const h=new Highlight();paints.set(kind,h);CSS.highlights.set('src-'+kind,h);}}
  return paints;
}
function unpaint(row: Row): void { for(const [kind,range] of row.paint)paints!.get(kind).delete(range);row.paint=[]; }
/* 用 StaticRange：文字改變時整行換掉，不需要跟著 DOM 移動的 Range。一般的 Range 會掛在文件上，
   之後整個頁面每改一個節點都要逐一更新上萬個 Range。 */
function repaint(row: Row, tokens: { kind: string; start: number; end: number }[]): void {
  unpaint(row);
  if(!paintsReady())return;
  for(const t of tokens){
    const a=Math.max(0,Math.min(row.node.data.length,t.start)),b=Math.max(a,Math.min(row.node.data.length,t.end));
    if(b<=a)continue;
    const range=new StaticRange({startContainer:row.node,startOffset:a,endContainer:row.node,endOffset:b});
    paints!.get(t.kind).add(range);row.paint.push([t.kind,range]);
  }
}

/* 很長的文件只替畫面附近的行上色。著色範圍有十幾萬個時，每打一個字，瀏覽器都要把全部的範圍核對一遍。 */
const LONG = 4000, AHEAD = 150;
let colored = new Set<Row>(), coloredFrom = 0, coloredTo = -1;
/** 捲到 y 時最上面是第幾行。 */
function lineAt(y: number): number {
  let low=0,high=rows.length-1;
  while(low<high){const middle=(low+high+1)>>1;if(rows[middle].el.offsetTop<=y)low=middle;else high=middle-1;}
  return low;
}
/** changed：有行換過，範圍沒變也要重看。 */
function paintNear(changed=false): void {
  if(rows.length<=LONG||!settings.srcmode)return;
  const first=lineAt(srcview.scrollTop),last=lineAt(srcview.scrollTop+srcview.clientHeight);
  if(!changed&&first>=coloredFrom&&last<=coloredTo)return;
  coloredFrom=Math.max(0,first-AHEAD);coloredTo=Math.min(rows.length-1,last+AHEAD);
  const next=new Set(rows.slice(coloredFrom,coloredTo+1));
  for(const row of colored)if(!next.has(row))unpaint(row);
  for(let i=coloredFrom;i<=coloredTo;i++)if(!colored.has(rows[i]))repaint(rows[i],srcLineTokens(rows[i].text,stateOf(rows[i].before),i));
  colored=next;
}
function stateOf(key: string): ScanState { const [fence,front,comment]=key.split('|');return {fence,front:front==='1',comment:comment==='1'}; }
function newRow(text: string): Row {
  const el=document.createElement('div'),node=document.createTextNode(text||'\u200b');
  el.className='src-line';el.appendChild(node);
  return {text,before:'',el,node,paint:[]};
}

/* 行號：每一格的高度跟著鏡像那一行。只寫入高度有變的格子。 */
let numberHeights: number[] = [];
export function srcMeasureGutter(){
  cancelAnimationFrame(srcMeasureRaf);
  srcMeasureRaf=requestAnimationFrame(()=>{
    if (!srcHighlight || !srcGutterInner) return;
    srcHighlight.style.width=srcMirrorLayoutWidth()+'px';
    const heights=Array.from(srcHighlight.children,el=>Math.max(1,(el as HTMLElement).offsetHeight));
    const cells=srcGutterInner.children as HTMLCollectionOf<HTMLElement>,had=cells.length===numberHeights.length?cells.length:0;
    if(!had)srcGutterInner.textContent='';
    for(let i=0;i<Math.min(had,heights.length);i++)if(heights[i]!==numberHeights[i])cells[i].style.height=heights[i]+'px';
    for(let i=had;i>heights.length;i--)srcGutterInner.lastElementChild!.remove();
    if(heights.length>had){
      let html='';for(let i=had;i<heights.length;i++)html+='<div class="src-ln" style="height:'+heights[i]+'px">'+(i+1)+'</div>';
      srcGutterInner.insertAdjacentHTML('beforeend',html);
    }
    numberHeights=heights;
    srcUpdateActiveLine(); srcSyncScroll();
  });
}
export function srcRenderDecorations(){
  if (!srcHighlight) return;
  const value=String(srcview.value||'').replace(/\r\n?/g,'\n'),lines=value.split('\n');
  if(srcHighlight.childElementCount!==rows.length){rows.forEach(unpaint);rows=[];colored.clear();srcHighlight.replaceChildren();}
  let head=0,tail=0;const least=Math.min(lines.length,rows.length);
  while(head<least&&rows[head].text===lines[head])head++;
  while(tail<least-head&&rows[rows.length-1-tail].text===lines[lines.length-1-tail])tail++;
  if(head<lines.length||head<rows.length){
    const old=rows.slice(head,rows.length-tail),fresh=lines.slice(head,lines.length-tail).map(newRow),after=rows[rows.length-tail]?.el??null;
    for(const row of old){unpaint(row);colored.delete(row);row.el.remove();}
    const frag=document.createDocumentFragment();for(const row of fresh)frag.appendChild(row.el);
    srcHighlight.insertBefore(frag,after);
    const next=rows.slice(0,head);for(const row of fresh)next.push(row);for(let i=rows.length-tail;i<rows.length;i++)next.push(rows[i]);
    if((rows.length>LONG)!==(next.length>LONG)){rows.forEach(unpaint);colored.clear();for(const row of next)row.before='';}   // 跨過門檻，兩種做法要換過來
    rows=next;const near=rows.length>LONG;
    /* 從第一個不同的行往下重新掃；掃過新的行之後，狀態又和舊的一樣，後面就都不必再掃 */
    const start=head&&rows[head-1].before?head:0,st: ScanState=start?resumeState(start):{fence:'',front:false,comment:false},settled=lines.length-tail;
    for(let i=start;i<rows.length;i++){
      const row=rows[i],before=stateKey(st,i);
      if(i>=settled&&row.before===before)break;
      row.before=before;
      if(near){srcLineTokens(row.text,st,i,false);if(colored.delete(row))unpaint(row);}else repaint(row,srcLineTokens(row.text,st,i));
    }
    let pos=0;srcLineMeta=lines.map(line=>{const at={start:pos,length:line.length};pos+=line.length+1;return at;});
  }
  srcHighlight.style.width=srcMirrorLayoutWidth()+'px';
  paintNear(true);
  srcMeasureGutter();
}
/** 離開原始碼模式時，很長的文件把著色層收掉。留著的話，下次進來要先照舊的樣子整份排一次、再重排一次，
    一百萬字會多佔幾百 MB，也比重新產生慢。 */
export function srcDropMirror(): void {
  if(rows.length<=LONG)return;
  cancelAnimationFrame(srcDecorRaf);cancelAnimationFrame(srcMeasureRaf);
  rows.forEach(unpaint);rows=[];colored.clear();coloredTo=-1;numberHeights=[];activeLine=activeNumber=null;
  srcHighlight.replaceChildren();srcGutterInner.replaceChildren();
}
/** 掃完第 i-1 行之後的狀態。 */
function resumeState(i: number): ScanState {
  const st=stateOf(rows[i-1].before);
  srcLineTokens(rows[i-1].text,st,i-1,false);return st;
}
export function srcScheduleDecorations(){
  cancelAnimationFrame(srcDecorRaf); srcDecorRaf=requestAnimationFrame(srcRenderDecorations);
}
