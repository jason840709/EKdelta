/* 把一段 Markdown 畫成 HTML 的最外層入口。 */
import { settings } from '../core/state.ts';
import { inlineMD } from './composite-containers.ts';
import { setMathSeq, setStyleSeq } from './math-render.ts';
import { revtexFence } from './revtex/blocks.ts';
import { isRevtexTheme } from './revtex/options.ts';
import { cp168Frontmatter, revtexRenderInner } from './revtex/render.ts';
import { renderBlockHTMLLayer5 } from './smart-typography.ts';

export function renderBlockHTML(src){
  if(src===''){setMathSeq(0);setStyleSeq(0);return '<p class="md-p md-empty"><br></p>';} // 一半的段落是空行，任何模式都畫成這樣
  if(isRevtexTheme()){
    const f=revtexFence(src);
    if(f&&f.lang==='revtex-abstract'){
      const m=cp168Frontmatter||{};
      const apsPreprint=settings.revtexSociety==='aps'&&!['reprint','galley'].includes(settings.revtexMode);
      const label=settings.revtexSociety==='sor'?'Synopsis':(apsPreprint?'Abstract':'');
      let meta='';
      if(settings.revtexSociety==='aps'&&settings.revtexShowPacs&&m.pacs)meta+='<div class="revtex-abstract-meta"><b>PACS numbers:</b> '+inlineMD(m.pacs)+'</div>';
      if(settings.revtexShowKeys&&m.keywords)meta+='<div class="revtex-abstract-meta"><b>Keywords:</b> '+inlineMD(m.keywords)+'</div>';
      return '<section class="revtex-abstract">'+(label?'<span class="revtex-abstract-title">'+label+'</span>':'<span class="revtex-abstract-title"></span>')+revtexRenderInner(f.body)+meta+'</section>';
    }
    if(f&&f.lang==='revtex-acknowledgments')return '<section class="revtex-acknowledgments"><span class="revtex-acknowledgments-title">Acknowledgments.</span> '+revtexRenderInner(f.body)+'</section>';
  }
  return renderBlockHTMLLayer5(src);
}
