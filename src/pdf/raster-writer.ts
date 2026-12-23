import { escapeHtml } from '../core/settings-rules.ts';
import { settings } from '../core/state.ts';
import { TW_THESIS2_PRINT, TW_THESIS_DIGITAL, TW_THESIS_PRINT, mmPx } from '../layout/geometry.ts';
import { paperPageHeightMM, paperPageWidthMM } from '../layout/page-size.ts';
import { pageSlice } from '../markdown/inline-render.ts';
import { PDF_RASTER_SENTINEL, pdfPlaceholders, raf2, setPdfPlaceholders } from './common.ts';

/* CP85:大型逐頁光柵以兩層方式抑制記憶體與解析成本：
   (1) buildPdfPageBundle 每頁只序列化當頁可見 block，counter snapshot 保留編號；
   (2) SVG 用一次性同源 iframe 光柵化，只把 ImageBitmap 交回，frame 銷毀後
       清掉該頁 SVG/Image/canvas realm。 */
export async function pdfRasterPngDrawable(bytes){
  const blob = new Blob([bytes], {type:'image/png'});
  if (typeof createImageBitmap === 'function'){
    try { return await createImageBitmap(blob); } catch(_){ }
  }
  const url = URL.createObjectURL(blob), im: any = new Image();
  try {
    im.src = url;
    if (im.decode) await im.decode();
    else await new Promise((ok,bad) => { im.onload = ok; im.onerror = () => bad(new Error('PNG 備援解碼失敗')); });
    im.__pdfRasterObjectURL = url;
    return im;
  } catch(e){ URL.revokeObjectURL(url); throw e; }
}
export function disposePdfRasterDrawable(x){
  if (!x) return;
  try { if (x.close) x.close(); } catch(_){ }
  try { if (x.__pdfRasterObjectURL) URL.revokeObjectURL(x.__pdfRasterObjectURL); } catch(_){ }
  try { if (x.removeAttribute) x.removeAttribute('src'); } catch(_){ }
  try { if (x.__pdfRasterCanvas){ x.width = x.height = 1; } } catch(_){ }
}
export async function rasterizeSvgMainRealm(svg, w, h, scale){
  let url = '', im = null, cv = null;
  try {
    url = URL.createObjectURL(new Blob([svg], {type:'image/svg+xml;charset=utf-8'}));
    im = new Image();
    await new Promise((ok,bad) => {
      let done = false;
      const finish = fn => { if (done) return; done = true; clearTimeout(tm); fn(); };
      const tm = setTimeout(() => finish(() => bad(new Error("頁面影像轉換逾時"))), 30000);
      im.onload = () => finish(ok);
      im.onerror = () => finish(() => bad(new Error("頁面影像轉換失敗")));
      im.src = url;
    });
    if (im.decode) await im.decode().catch(() => {});
    await raf2();
    cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    const cx = cv.getContext('2d');
    cx.fillStyle = '#fff'; cx.fillRect(0,0,cv.width,cv.height);
    cx.drawImage(im,0,0,cv.width,cv.height); await raf2(); cx.drawImage(im,0,0,cv.width,cv.height);
    if (typeof createImageBitmap === 'function') return await createImageBitmap(cv);
    cv.__pdfRasterCanvas = true;
    return cv;
  } finally {
    try { if (im) im.removeAttribute('src'); } catch(_){ }
    if (url) try { URL.revokeObjectURL(url); } catch(_){ }
    if (cv && !cv.__pdfRasterCanvas) cv.width = cv.height = 1;
  }
}
export async function rasterizeSvgIsolated(svg, w, h, scale){
  /* CP126-DIAG2：舊版把 XML SVG 直接塞進 FileReader data URL；使用者 Chrome 150
     在第一頁即觸發 Image 解碼失敗。新版先在主頁做 XML parser 預檢，CSS 由
     renderPageJpeg 以 CDATA 包裝；隔離 realm 依序嘗試 Blob URL / Data URL，
     真正 draw 到 canvas 並轉成 PNG bytes 才算成功。跨 iframe 不再傳 ImageBitmap，
     避免 frame 銷毀後 drawable 失效。若隔離 realm 仍失敗，再以主頁 Blob realm
     做一次獨立備援，錯誤訊息保留每條路徑的具體原因。 */
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const pe = parsed.querySelector('parsererror');
  if (pe) throw new Error('SVG XML 解析失敗：' + String(pe.textContent || '').trim().slice(0, 240));
  const fr = document.createElement('iframe');
  fr.setAttribute('aria-hidden','true'); fr.tabIndex = -1;
  fr.style.cssText = 'position:fixed;left:-10px;top:-10px;width:1px;height:1px;border:0;pointer-events:none';
  fr.srcdoc = `<!doctype html><meta charset="utf-8"><script>
  window.renderSvgPngBytes = async function(svg,w,h,scale){
    const errors=[];
    async function source(mode){
      if(mode==='blob') return {src:URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),object:true};
      const src=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result||''));r.onerror=()=>bad(new Error('FileReader 失敗'));r.readAsDataURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));});
      return {src,object:false};
    }
    for(const mode of ['blob','data']){
      let holder=null,im=null,cv=null;
      try{
        holder=await source(mode); im=new Image();
        await new Promise((ok,bad)=>{let done=false;const finish=f=>{if(done)return;done=true;clearTimeout(tm);f();};const tm=setTimeout(()=>finish(()=>bad(new Error('Image 解碼逾時'))),30000);im.onload=()=>finish(ok);im.onerror=()=>finish(()=>bad(new Error('Image 解碼失敗')));im.src=holder.src;});
        if(im.decode) await im.decode().catch(()=>{});
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        cv=document.createElement('canvas');cv.width=Math.round(w*scale);cv.height=Math.round(h*scale);
        const cx=cv.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,cv.width,cv.height);
        cx.drawImage(im,0,0,cv.width,cv.height);await new Promise(r=>requestAnimationFrame(r));cx.drawImage(im,0,0,cv.width,cv.height);
        const blob=await new Promise((ok,bad)=>cv.toBlob(b=>b?ok(b):bad(new Error('PNG 編碼失敗')),'image/png'));
        return {bytes:await blob.arrayBuffer(),mode};
      }catch(e){errors.push(mode+': '+(e&&e.message?e.message:String(e)));}
      finally{try{if(im)im.removeAttribute('src');}catch(_){} if(holder&&holder.object)try{URL.revokeObjectURL(holder.src);}catch(_){} if(cv)cv.width=cv.height=1;}
    }
    throw new Error(errors.join(' | '));
  };
  <\/script>`;
  let timer=0, isolatedError=null;
  try{
    const ready=new Promise((ok,bad)=>{fr.onload=ok;fr.onerror=()=>bad(new Error('隔離 iframe 載入失敗'));timer=setTimeout(()=>bad(new Error('隔離 iframe 載入逾時')),15000);});
    document.body.appendChild(fr);await ready;clearTimeout(timer);timer=0;
    const fn=fr.contentWindow&&fr.contentWindow.renderSvgPngBytes;
    if(typeof fn!=='function') throw new Error('隔離光柵器未初始化');
    const out=await fn(svg,w,h,scale);
    if(!out||!out.bytes) throw new Error('隔離光柵器沒有回傳 PNG 位元組');
    return await pdfRasterPngDrawable(out.bytes);
  }catch(e){ isolatedError=e; }
  finally{if(timer)clearTimeout(timer);try{fr.remove();}catch(_){} await raf2();}
  try { return await rasterizeSvgMainRealm(svg,w,h,scale); }
  catch(mainError){
    const detail='isolated='+(isolatedError&&isolatedError.message?isolatedError.message:String(isolatedError))+
      '；main='+(mainError&&mainError.message?mainError.message:String(mainError));
    try { window.__pdfRasterFailure={svgLength:svg.length,detail,at:Date.now()}; } catch(_){ }
    throw new Error('SVG 光柵解碼失敗（已嘗試隔離 Blob、隔離 Data URL、主頁 Blob）：'+detail);
  }
}

/* CP103:縮圖墨跡計數 — 頁畫布縮至 384px 寬後統計「任一色版 < 250」的像素數。
   量級參考(A4、SCALE=2、cv≈1587×2245 → 縮圖 384×543):單獨頁碼約 40–150、
   頁碼+頁尾線+直立頁首(最重的 chrome)≲1500、任一整頁文字 >9000。守衛判定
   不用固定閾值,而以 bundle 量到的可見文字面積推算期望值(見 renderPageJpeg)。 */
export function canvasHasPdfSentinel(ctx, pageX, pageY, scale){
  const q = PDF_RASTER_SENTINEL;
  const x = Math.max(0, Math.floor((pageX + 1) * scale));
  const y = Math.max(0, Math.floor((pageY + 1) * scale));
  const w = Math.max(1, Math.floor((q.size - 2) * scale));
  const h = Math.max(1, Math.floor((q.size - 2) * scale));
  let d;
  try { d = ctx.getImageData(x, y, w, h).data; } catch(_){ return false; }
  let hit = 0, total = 0;
  for (let i = 0; i < d.length; i += 4){
    total++;
    if (Math.abs(d[i] - q.r) <= 28 && Math.abs(d[i + 1] - q.g) <= 28 &&
        Math.abs(d[i + 2] - q.b) <= 28 && d[i + 3] >= 180) hit++;
  }
  return hit >= Math.max(4, Math.floor(total * 0.45));
}
export function clearPdfSentinel(ctx, pageX, pageY, scale){
  const q = PDF_RASTER_SENTINEL;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(Math.floor((pageX - 1) * scale), Math.floor((pageY - 1) * scale),
               Math.ceil((q.size + 2) * scale), Math.ceil((q.size + 2) * scale));
  ctx.restore();
}

export function canvasInkCount(cv){
  const tw = 384, th = Math.max(1, Math.round(cv.height * tw / cv.width));
  const t = document.createElement('canvas');
  t.width = tw; t.height = th;
  const tx = t.getContext('2d', { willReadFrequently: true });
  tx.fillStyle = '#ffffff'; tx.fillRect(0, 0, tw, th);
  tx.drawImage(cv, 0, 0, tw, th);
  const d = tx.getImageData(0, 0, tw, th).data;
  let ink = 0;
  for (let i = 0; i < d.length; i += 4){
    if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) ink++;
  }
  t.width = t.height = 1;
  return ink;
}
export async function renderPageJpeg(cloneHTML, css, n, jobs, meta, extraHTML, guard){
  const mmv = mmPx();
  /* CP13:幾何全程浮點,與複本的 CSS-mm 排版同格;只有畫布像素尺寸最後取整 */
  const W = paperPageWidthMM() * mmv, H = paperPageHeightMM() * mmv;
  const twthesisEnglish = document.body.classList.contains('twthesis-en-thesis');
  const chineseTwThesis = document.body.classList.contains('twthesis-thesis') && !twthesisEnglish;
  const oldTwThesisPrint = document.body.classList.contains('twthesis-print') && chineseTwThesis;
  const chineseDigital = chineseTwThesis && !document.body.classList.contains('twthesis-print');
  const chineseDigitalBook = chineseDigital && document.body.classList.contains('twthesis-digital-book');
  const englishPrint = twthesisEnglish && document.body.classList.contains('twthesis-print');
  const twthesis2Thesis = document.body.classList.contains('twthesis2-thesis');
  const twthesis2Print = twthesis2Thesis && document.body.classList.contains('twthesis2-print');
  const printBook = oldTwThesisPrint || englishPrint || twthesis2Print;
  const centeredSheet = !!(meta && (meta.style === 'none' || meta.style === 'approval' ||
                                    meta.style === 'blank' || meta.style === 'empty'));
  const pageGeom = twthesis2Print ? TW_THESIS2_PRINT : TW_THESIS_PRINT;
  const left = printBook
    ? (centeredSheet ? pageGeom.center * mmv
       : (meta && meta.side === 'even' ? pageGeom.outer : pageGeom.inner) * mmv)
    : (twthesis2Thesis ? TW_THESIS2_PRINT.center : 27) * mmv;
  const sheetLabel = (document.querySelectorAll('#paper-bg .sheet')[n] as HTMLElement)?.dataset.n;
  const lbl = (meta == null) ? String(sheetLabel ?? (n + 1)) : String(meta.n ?? '');
  const folioNumerals = englishPrint ? 'lining-nums tabular-nums' : 'oldstyle-nums';
  const runningHeadNumericCss = englishPrint
    ? "font-variant-numeric:lining-nums proportional-nums;font-feature-settings:'lnum' 1,'onum' 0;"
    : 'font-variant-numeric:oldstyle-nums;';
  let numDiv = '';
  if ((oldTwThesisPrint || englishPrint) && meta){
    /* CP132:正文前（含審定書）頁碼固定頁底置中；正文維持外側 folio。 */
    if (meta.front && lbl){
      numDiv = `<div style="position:absolute;left:0;right:0;bottom:${10 * mmv}px;` +
        `text-align:center;font:400 12pt/1 var(--twthesis-font,serif);font-variant-numeric:lining-nums tabular-nums;color:#1a1a1a">${lbl}</div>`;
    } else if ((meta.style === 'plain' || meta.style === 'headings') && lbl){
      const sideCss = meta.side === 'even'
        ? `left:${TW_THESIS_PRINT.outer * mmv}px;text-align:left`
        : `right:${TW_THESIS_PRINT.outer * mmv}px;text-align:right`;
      numDiv = `<div style="position:absolute;${sideCss};bottom:${26.3 * mmv}px;` +
        `font:400 12pt/1 var(--twthesis-font,serif);font-variant-numeric:${folioNumerals};` +
        `color:#1a1a1a">${lbl}</div>`;
    }
    if ((oldTwThesisPrint || englishPrint) && meta.style === 'headings'){
      const hl = (meta.side === 'even' ? TW_THESIS_PRINT.outer : TW_THESIS_PRINT.inner) * mmv;
      const ta = meta.side === 'even' ? 'left' : 'right';
      numDiv += `<div style="position:absolute;top:${24.75 * mmv}px;left:${hl}px;` +
        `width:${TW_THESIS_PRINT.width * mmv}px;height:${6.4 * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:italic 400 10.95pt/${8.2 * mmv}px var(--twthesis-font,serif);` +
        `${runningHeadNumericCss}color:#1a1a1a;white-space:nowrap;` +
        `overflow:hidden;text-align:${ta}">${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (chineseDigitalBook && meta){
    if ((meta.style === 'plain' || meta.style === 'headings' || meta.style === 'approval') && lbl){
      const nums = meta.front ? 'lining-nums tabular-nums' : 'oldstyle-nums';
      numDiv = `<div style="position:absolute;left:0;right:0;bottom:${TW_THESIS_DIGITAL.folioBottom * mmv}px;` +
        `text-align:center;font:400 12pt/1 var(--twthesis-font,serif);` +
        `font-variant-numeric:${nums};color:#1a1a1a">${lbl}</div>`;
    }
    if (meta.style === 'headings'){
      const ta = meta.side === 'even' ? 'left' : 'right';
      numDiv += `<div style="position:absolute;top:${TW_THESIS_DIGITAL.headTop * mmv}px;` +
        `left:${TW_THESIS_DIGITAL.left * mmv}px;width:${TW_THESIS_DIGITAL.width * mmv}px;` +
        `height:${TW_THESIS_DIGITAL.headHeight * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:italic 400 10.95pt/${8.2 * mmv}px var(--twthesis-font,serif);` +
        `font-variant-numeric:oldstyle-nums;color:#1a1a1a;white-space:nowrap;` +
        `overflow:hidden;text-align:${ta}">${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (twthesis2Thesis && meta){
    if (meta.style === 'plain' || meta.style === 'headings'){
      const lineLeftMm = twthesis2Print
        ? (meta.side === 'even' ? TW_THESIS2_PRINT.outer : TW_THESIS2_PRINT.inner)
        : TW_THESIS2_PRINT.center;
      numDiv += `<div style="position:absolute;left:${lineLeftMm * mmv}px;` +
        `top:${TW_THESIS2_PRINT.footerLine * mmv}px;width:${TW_THESIS2_PRINT.width * mmv}px;height:.4pt;` +
        `background:#1a1a1a"></div>`;
      if (lbl){
        numDiv += `<div style="position:absolute;left:0;right:0;bottom:${TW_THESIS2_PRINT.folioBottom * mmv}px;` +
          `text-align:center;font:400 ${TW_THESIS2_PRINT.bodyPt}pt/1 var(--twthesis-font,serif);` +
          `font-variant-numeric:oldstyle-nums;color:#111">${lbl}</div>`;
      }
    }
    if (twthesis2Print && meta.style === 'headings'){
      const hl = (meta.side === 'even' ? TW_THESIS2_PRINT.outer : TW_THESIS2_PRINT.inner) * mmv;
      const ta = meta.side === 'even' ? 'left' : 'right';
      numDiv += `<div style="position:absolute;top:${TW_THESIS2_PRINT.headTop * mmv}px;left:${hl}px;` +
        `width:${TW_THESIS2_PRINT.width * mmv}px;height:${(TW_THESIS2_PRINT.headLine-TW_THESIS2_PRINT.headTop) * mmv}px;box-sizing:border-box;` +
        `border-bottom:.4pt solid #1a1a1a;` +
        `font:normal 400 ${TW_THESIS2_PRINT.bodyPt}pt/${(TW_THESIS2_PRINT.headLine-TW_THESIS2_PRINT.headTop) * mmv}px var(--twthesis-font,serif);` +
        `color:#111;white-space:nowrap;overflow:hidden;text-align:${ta}">` +
        `${escapeHtml(meta.mark || '')}</div>`;
    }
  } else if (lbl){
    numDiv = `<div style="position:absolute;left:0;right:0;bottom:${10 * mmv}px;` +
      `text-align:center;font:700 10.5px Georgia,'EKdelta Book',serif;color:#3c3c3c">${lbl}</div>`;
  }
  const svgCSS = css.replace(/]]>/g, ']]]]><![CDATA[>');
  let svg =
    `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="PRT papermode${settings.paperNum !== false ? ' papernum' : ''}${document.body.classList.contains('twthesis-thesis') ? ' twthesis-thesis' : ''}${document.body.classList.contains('twthesis-en-thesis') ? ' twthesis-en-thesis' : ''}${document.body.classList.contains('twthesis-digital-compact') ? ' twthesis-digital-compact' : ''}${document.body.classList.contains('twthesis-digital-book') ? ' twthesis-digital-book' : ''}${document.body.classList.contains('twthesis2-thesis') ? ' twthesis2-thesis' : ''}${document.body.classList.contains('twthesis-print') ? ' twthesis-print' : ''}${document.body.classList.contains('twthesis2-print') ? ' twthesis2-print' : ''}"` +
    ` style="width:${W}px;height:${H}px;position:relative;overflow:hidden;background:#ffffff;margin:0;padding:0">` +
    `<style type="text/css"><![CDATA[${svgCSS.replace(/<\/style>/gi, '')}]]></style>` +
    `<div style="position:absolute;left:${left}px;top:${-n * H}px">${cloneHTML}${extraHTML || ''}</div>` +
    numDiv +
    `</div></foreignObject></svg>`;
  const SCALE = 2;
  let bmp = null, cv = null;
  try {
    /* Chromium 在連續建立大量 SVG Image realm 時，極少數頁可能出現一次性解碼
       卡住；CP87 為每次解碼設 30 秒硬逾時並最多重試兩次，避免整份長論文永遠
       停在某一頁。每次失敗後 iframe 已由 rasterizeSvgIsolated finally 銷毀。
       CP103(墨跡守衛):使用者實機樣本顯示另一型「無例外的失敗」——SVG 正常
       解碼、drawImage 正常返回,但 foreignObject 內容子樹整棵沒被繪出:結果頁
       只有 numDiv 頁碼/頁尾線,正文全白(Chromium foreignObject 首繪競態的已知
       型態,發生與否取決於當下引擎狀態,故「多印幾次有時成功」)。這種失敗
       drawImage 不會拋錯,舊的 3 次重試(只包 rasterize 例外)完全抓不到。
       故重構:光柵化「與繪製、墨跡判定」同納入重試迴圈——繪完立刻以縮圖統計
       非白像素;凡本頁 bundle 有可見文字(guard.textPx>0)而墨量低於期望下限,
       視同失敗:清畫布、退避(120ms×attempt)後以全新隔離 iframe 重光柵。
       期望下限 = max(80, 可見文字面積換算至縮圖後 × 2%):2% 遠低於任何真實
       文字的著墨密度(實測 8–15%),整頁文字卻只剩頁碼/頁尾線的災難頁必被抓;
       單行殘尾頁期望值自然縮小、不誤殺。三次仍空白 → 拋出含頁碼的明確錯誤
       (寧可響亮失敗讓使用者改走向量匯出,不可無聲交付空白 PDF)。 */
    const guardOn = !!(guard && guard.hasText && guard.textPx > 0);
    const sentinelOn = !!(guard && guard.sentinel);
    const pageNo = (guard && guard.page != null) ? guard.page + 1 : n + 1;
    const sentinelX = left + PDF_RASTER_SENTINEL.x;
    const sentinelY = PDF_RASTER_SENTINEL.y - n * H;
    cv = document.createElement('canvas');
    cv.width = Math.round(W * SCALE); cv.height = Math.round(H * SCALE);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const inkMin = guardOn
      ? Math.max(80, guard.textPx * Math.pow(384 / W, 2) * 0.02) : 0;
    const HARD_MIN = 120;
    let lastRasterErr = null, inked = false, lastInk = -1, prevInk = -2,
        suspect = false, sentinelSeen = !sentinelOn, accepted = false,
        lastFailure = sentinelOn ? 'content-sentinel' : 'text-ink';
    for (let attempt = 1; attempt <= 3; attempt++){
      try { bmp = await rasterizeSvgIsolated(svg, W, H, SCALE); lastRasterErr = null; }
      catch (e){
        lastRasterErr = e; bmp = null;
        if (attempt < 3){ console.warn('[PDF raster retry]', pageNo, attempt, e && e.message); await raf2(); continue; }
        throw e;
      }
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      disposePdfRasterDrawable(bmp);
      bmp = null;

      if (sentinelOn){
        const seen = canvasHasPdfSentinel(ctx, sentinelX, sentinelY, SCALE);
        if (!seen){
          lastFailure = 'content-sentinel';
          console.warn(`[PDF 內容層哨兵] 第 ${pageNo} 頁未繪出內容層(attempt ${attempt})`);
          try { window.__pdfBlankSVG = { page:pageNo, attempt, reason:'content-sentinel', svg }; } catch(_){ }
          if (attempt < 3) await new Promise(r => setTimeout(r, 120 * attempt));
          continue;
        }
        sentinelSeen = true;
        clearPdfSentinel(ctx, sentinelX, sentinelY, SCALE);
      }
      if (!guardOn){ inked = accepted = true; break; }
      lastFailure = 'text-ink';
      prevInk = lastInk;
      lastInk = canvasInkCount(cv);
      if (lastInk >= inkMin){ inked = accepted = true; break; }
      console.warn(`[PDF 墨跡守衛] 第 ${pageNo} 頁墨量低於期望(attempt ${attempt}, ink=${lastInk} < ${Math.round(inkMin)})`);
      try { window.__pdfBlankSVG = { page:pageNo, attempt, reason:'text-ink', ink:lastInk, inkMin, svg }; } catch(_){ }
      /* 可疑頁只能接受「本次」已通過內容層哨兵的畫布。舊碼在第一次有哨兵、
         後兩次哨兵消失時，會沿用第一次 lastInk，卻把第三次空白 canvas 編碼。
         現在僅在當次畫布墨量達硬下限，且結果穩定或已到最後一次時接受。 */
      if (lastInk >= HARD_MIN && (lastInk === prevInk || attempt === 3)){
        suspect = accepted = true;
        break;
      }
      if (attempt < 3) await new Promise(r => setTimeout(r, 120 * attempt));
    }
    if (!accepted && (lastFailure === 'content-sentinel' || !sentinelSeen))
      throw new Error(`第 ${pageNo} 頁連續 3 次繪製未完成，已停止以免產生空白頁。` +
        "已停止匯出且不改開系統列印，請重試或改用「匯出 PDF（向量／可搜尋）」");
    if (suspect){
      console.warn(`[PDF 墨跡守衛] 第 ${pageNo} 頁以「可疑但接受」收尾(ink=${lastInk};內容層哨兵已通過)`);
      try { (window.__pdfSuspectPages = window.__pdfSuspectPages || []).push(pageNo); } catch(_){ }
    } else if (!accepted || !inked)
      throw new Error(`第 ${pageNo} 頁文字層連續 3 次光柵化皆無墨跡(ink=${lastInk} < 硬下限 ${HARD_MIN};` +
        `內容層哨兵存在但正文墨量異常)。請重試匯出；` +
        `若持續發生，請改用「匯出 PDF(向量／可搜尋)」`);
    svg = '';
    /* —— 疊繪層:把真實圖片(或佔位框)畫回本頁對應位置,跨頁自動裁切 —— */
    let renderedJobs = 0;
    for (const jb of (jobs || [])){
      const sl = pageSlice(jb.y, jb.h, n, H);
      if (!sl) continue;
      renderedJobs++;
      const jx = jb.xEd + left;               // 每頁依版心左緣對齊文字層
      if (jb.bmp){
        const natW = jb.bmp.width || jb.bmp.naturalWidth || 1;
        const natH = jb.bmp.height || jb.bmp.naturalHeight || 1;
        const kY = natH / jb.h;                          // 顯示px → 原生px
        ctx.drawImage(jb.bmp,
          0, sl.sy * kY, natW, sl.dh * kY,
          jx * SCALE, sl.dy * SCALE, jb.w * SCALE, sl.dh * SCALE);
      } else {
        setPdfPlaceholders(pdfPlaceholders + 1);
        ctx.save();
        ctx.scale(SCALE, SCALE);
        ctx.fillStyle = '#efefec';
        ctx.fillRect(jx, sl.dy, jb.w, sl.dh);
        ctx.strokeStyle = '#bbbbbb';
        ctx.strokeRect(jx + .5, sl.dy + .5, jb.w - 1, sl.dh - 1);
        if (sl.sy === 0 && sl.dh > 22){
          ctx.fillStyle = '#666';
          ctx.textAlign = 'center';
          ctx.font = Math.min(14, jb.h / 6) + 'px sans-serif';
          const cy = sl.dy + Math.min(jb.h / 2, sl.dh / 2);
          ctx.fillText('（圖片無法嵌入 PDF）', jx + jb.w / 2, cy);
          if (jb.alt) ctx.fillText(jb.alt.slice(0, 40), jx + jb.w / 2, cy + 16);
        }
        ctx.restore();
      }
    }
    if (guard && guard.imageCount != null && renderedJobs !== guard.imageCount)
      throw new Error(`第 ${pageNo} 頁圖片疊繪數量不一致(${renderedJobs}/${guard.imageCount})`);
    /* JPEG 不再建立 dataURL / atob 複本，直接取得壓縮位元組；PDF 陣列只保留
       每頁 JPEG bytes，未壓縮 SVG／canvas／iframe 都在進入下一頁前釋放。 */
    const jpegBlob: any = await new Promise((ok, bad) => cv.toBlob(
      b => b ? ok(b) : bad(new Error('JPEG 編碼失敗')), 'image/jpeg', 0.92));
    /* 保留 Blob 而非立刻轉 Uint8Array：Blob 可由瀏覽器的 blob backing store
       管理，buildPDF 直接將它當 BlobPart 組裝；長文件不再把每頁壓縮 JPEG
       全部複製進 JS ArrayBuffer heap。 */
    return { blob: jpegBlob, bytesLength: jpegBlob.size, w: cv.width, h: cv.height };
  } catch (e){
    const pn = (guard && guard.page != null) ? guard.page + 1 : n + 1;
    /* CP103:守衛/內部拋錯已含頁碼與指引時不再包裹,避免「第 1 頁繪製失敗:第 37 頁…」
       的雙重前綴(舊碼 n 由 CP85 起恆傳 0,訊息永遠說第 1 頁 — 一併修正)。 */
    if (e && e.message && (e.message.indexOf('文字層連續') >= 0 ||
        e.message.indexOf('內容層連續') >= 0 || e.message.indexOf('圖片疊繪數量') >= 0)) throw e;
    throw new Error('第 ' + pn + ' 頁繪製失敗:' + (e && e.message ? e.message : e));
  } finally {
    svg = '';
    disposePdfRasterDrawable(bmp);
    if (cv) cv.width = cv.height = 1;
  }
}
/* 手寫最小 PDF:Catalog / Pages / 每頁 Page + Content + JPEG XObject + xref */
export function pdfNum(v){
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  const s = n.toFixed(3).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return s === '-0' ? '0' : s;
}
export function normalizePdfNavAnnotations(links, pageCount, wPt, hPt){
  const W = +wPt, H = +hPt;
  return (Array.isArray(links) ? links : []).map((row, order) => {
    const src = Math.trunc(+row.sourcePage), dst = Math.trunc(+row.targetPage);
    const r = Array.isArray(row.rect) ? row.rect.map(Number) : [];
    const d = Array.isArray(row.dest) ? row.dest.map(Number) : [];
    if (!(src >= 0 && src < pageCount && dst >= 0 && dst < pageCount) || r.length !== 4 || d.length !== 2 ||
        !r.every(Number.isFinite) || !d.every(Number.isFinite)) return null;
    const rect = [Math.max(0,Math.min(W,r[0])), Math.max(0,Math.min(H,r[1])),
                  Math.max(0,Math.min(W,r[2])), Math.max(0,Math.min(H,r[3]))];
    if (rect[2] - rect[0] < .2 || rect[3] - rect[1] < .2) return null;
    return { sourcePage:src, targetPage:dst, rect,
             dest:[Math.max(0,Math.min(W,d[0])), Math.max(0,Math.min(H,d[1]))], order };
  }).filter(Boolean);
}
/* CP123:點陣頁仍是一張 JPEG，但 PDF 互動層可獨立存在。
   navLinks 由 live A4 DOM 量測，寫成透明 /Subtype /Link + 內部 /Dest；因此
   相容點陣 PDF 仍不可搜尋，卻能從 TOC／LOF／LOT 頁碼跳到正確頁與垂直位置。 */
export function buildPDF(jpegs, wPt, hPt, navLinks){
  const enc = new TextEncoder();
  const parts = [];
  let off = 0;
  const offs = [];
  const push = b => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    const len = u instanceof Blob ? u.size : (u.byteLength ?? u.length);
    parts.push(u); off += len;
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
  const N = jpegs.length;
  const annotations = normalizePdfNavAnnotations(navLinks, N, +wPt, +hPt);
  const annotStart = 3 + 3 * N;
  const pageAnnots = Array.from({ length:N }, () => []);
  annotations.forEach((row, i) => pageAnnots[row.sourcePage].push(annotStart + i));
  offs[1] = off; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = Array.from({ length: N }, (_, i) => `${3 + i} 0 R`).join(' ');
  offs[2] = off; push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${N} >>\nendobj\n`);
  for (let i = 0; i < N; i++){
    offs[3 + i] = off;
    const ann = pageAnnots[i].length ? `/Annots [${pageAnnots[i].map(n => n + ' 0 R').join(' ')}] ` : '';
    push(`${3 + i} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
         `/Resources << /XObject << /Im ${3 + 2 * N + i} 0 R >> >> /Contents ${3 + N + i} 0 R ${ann}>>\nendobj\n`);
  }
  for (let i = 0; i < N; i++){
    const cs = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im Do Q`;
    offs[3 + N + i] = off;
    push(`${3 + N + i} 0 obj\n<< /Length ${cs.length} >>\nstream\n${cs}\nendstream\nendobj\n`);
  }
  for (let i = 0; i < N; i++){
    const { blob, bytes, w, h } = jpegs[i];
    const data = blob || bytes;
    const dataLength = data instanceof Blob ? data.size : (data.byteLength ?? data.length);
    offs[3 + 2 * N + i] = off;
    push(`${3 + 2 * N + i} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ` +
         `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${dataLength} >>\nstream\n`);
    push(data);
    push('\nendstream\nendobj\n');
  }
  annotations.forEach((row, i) => {
    const obj = annotStart + i;
    const targetPageObj = 3 + row.targetPage;
    offs[obj] = off;
    push(`${obj} 0 obj\n<< /Type /Annot /Subtype /Link /Rect [` + row.rect.map(pdfNum).join(' ') +
         `] /Border [0 0 0] /H /I /Dest [${targetPageObj} 0 R /XYZ ${pdfNum(row.dest[0])} ${pdfNum(row.dest[1])} null] >>\nendobj\n`);
  });
  const xrefPos = off;
  const total = 3 + 3 * N + annotations.length;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let nn = 1; nn < total; nn++)
    push(String(offs[nn]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
  try { window.__lastRasterPdfAnnotations = annotations; } catch(_){ }
  return new Blob(parts, { type: 'application/pdf' });
}
