import { inlineSyntax as EKInlineSyntax } from './inline/scanner.ts';
import { escapeHtml } from '../core/settings-rules.ts';

/* ---------- §2a HTML 白名單消毒(規格 §6.7 / §24.3) ---------- */
export const HTML_TAGS = {
  u:[], ins:[], kbd:[], mark:[], sub:[], sup:[], b:[], i:[], em:[], strong:[],
  del:[], s:[], small:[], big:[], br:[], wbr:[], span:[], center:[],
  font:['color','face','size'], abbr:['title'], code:[], samp:[], var:[],
  ruby:[], rt:[], rp:[], a:['href','title','target'],
  img:['src','alt','title','width','height'],
  details:['open'], summary:[],
  video:['src','controls','width','height','loop','muted','poster'],
  audio:['src','controls','loop'],
};
export const HTML_GLOBAL_ATTRS = ['style','class','id','align','dir','lang','title'];

/* 本機圖片路徑正規化:Windows 磁碟路徑轉 file:///;其餘(含 /Users/… 的
   POSIX 絕對路徑與相對路徑)原樣保留 — file:// 開啟本檔時瀏覽器可直接載入,
   相對路徑另有「連結資料夾」解析備援(見 §6 圖片解析)。 */
export function normalizeImgPath(u){
  let s = String(u).trim();
  if (/^&lt;.*&gt;$/.test(s)) s = s.slice(4, -4).trim();   // <路徑> 包裹寫法
  if (/^[A-Za-z]:[\\/]/.test(s)) return 'file:///' + s.replace(/\\/g, '/');
  return s;
}
export function sanitizeURL(u, allowLocalImage){
  const m = String(u).trim().match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!m) return u;                                        // 相對路徑或 #錨點
  const p = m[1].toLowerCase();
  if (p === 'http' || p === 'https' || p === 'mailto') return u;
  if (allowLocalImage && p === 'data' && /^data:image\//i.test(u)) return u;
  if (allowLocalImage && (p === 'file' || p === 'blob')) return u;   // 本機/物件圖片
  return '#';                                              // javascript: 等危險協議
}
export function sanitizeStyle(v){
  if (/expression|javascript:|@import|behaviou?r\s*:/i.test(v)) return null;
  if (/url\s*\(/i.test(v) && !/url\s*\(\s*['"]?(https:|data:image\/)/i.test(v)) return null;
  return v;
}
/* 傳入單一 <tag …> 字串;白名單內回傳消毒後標籤,否則回傳 null(顯示字面) */
export function sanitizeTag(tag){
  const m = tag.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>$/);
  if (!m) return null;
  const name = m[2].toLowerCase();
  if (!(name in HTML_TAGS)) return null;
  if (m[1]) return '</' + name + '>';
  let out = '<' + name;
  const allowed = HTML_TAGS[name];
  const attrRe = /([a-zA-Z-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|[^\s"'>]+))?/g;
  let a;
  while ((a = attrRe.exec(m[3]))){
    const an = a[1].toLowerCase();
    if (an.startsWith('on')) continue;                     // 事件屬性一律剔除
    if (!allowed.includes(an) && !HTML_GLOBAL_ATTRS.includes(an)) continue;
    let av;
    if (a[3] !== undefined) av = a[3];
    else if (a[4] !== undefined) av = a[4];
    else if (a[2] !== undefined) av = a[2];
    if (av === undefined){ out += ' ' + an; continue; }    // 布林屬性
    // HTML attributes are semantic values after one entity decode. Validate
    // that value before escaping it once for output; keep canonical HTML raw.
    const decoded=EKInlineSyntax.decodeEntities(av);
    if(!decoded.ok)return null;
    av=decoded.value;
    if (an === 'style'){ const sv = sanitizeStyle(av); if (sv === null) continue; av = sv; }
    if (an === 'href') av = sanitizeURL(av, false);
    if (an === 'src')  av = sanitizeURL(name === 'img' ? normalizeImgPath(av) : av, name === 'img');
    if (an === 'target' && av !== '_blank') continue;
    out += ' ' + an + '="' + escapeHtml(av) + '"';
  }
  if ((name === 'video' || name === 'audio') && !/ controls\b/.test(out)) out += ' controls';
  return out + '>';
}
