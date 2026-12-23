import { $, $$ } from '../core/state.ts';
import { menuDefs } from './mode.ts';

/* CP17:toggleMenu 接受選單索引(而非建立時擷取的 def)。病因 — 舊版把 def 在
   buildMenubar 當下擷取進閉包,check 布林值也在那一刻定死;之後 setTheme /
   toggleDark / 恢復原廠都沒有重建選單 → 下拉的勾選永遠停在啟動時的狀態。
   改為每次開啟即時 menuDefs()[idx],勾選一律反映當前 settings。 */
export function toggleMenu(item, idx){
  const wasOpen = item.classList.contains('open');
  closeMenus();
  if (wasOpen) return;
  const def = menuDefs()[idx];
  item.classList.add('open');
  setOpenMenuEl(item);
  const dd = document.createElement('div');
  dd.className = 'dropdown';
  dd.addEventListener('mousedown', e => e.preventDefault());
  def.items.forEach(it => {
    if (it.sep){ dd.appendChild(Object.assign(document.createElement('div'), { className:'dd-sep' })); return; }
    const row = document.createElement('div');
    row.className = 'dd-item';
    row.innerHTML = (it.check ? '<span class="dd-check">✓</span>' : '') +
                    `<span>${it.t}</span>` + (it.key ? `<span class="dd-key">${it.key}</span>` : '');
    row.addEventListener('click', () => { closeMenus(); it.cmd(); });
    dd.appendChild(row);
  });
  document.body.appendChild(dd);
  const r = item.getBoundingClientRect();
  dd.style.left = Math.min(r.left, innerWidth - dd.offsetWidth - 8) + 'px';
  dd.style.top = r.bottom + 4 + 'px';
}
export function closeMenus(){
  $$('.dropdown').forEach(d => d.remove());
  $$('.mb-item.open').forEach(m => m.classList.remove('open'));
  setOpenMenuEl(null);
}
export let openMenuEl = null;

export function buildMenubar(){
  const bar = $('#menubar');
  bar.querySelectorAll('.mb-item').forEach(el => el.remove());
  const right = $('#mb-right');
  menuDefs().forEach((def, i) => {
    const item = document.createElement('div');
    item.className = 'mb-item' + (def.app ? ' appname' : '');
    item.textContent = def.label;
    item.addEventListener('mousedown', e => e.preventDefault());   // 保留編輯器 selection
    item.addEventListener('click', e => { e.stopPropagation(); toggleMenu(item, i); });
    item.addEventListener('mouseenter', () => { if (openMenuEl && openMenuEl !== item) toggleMenu(item, i); });
    bar.insertBefore(item, right);
  });
}

/* 其他模組不能直接改這裡的變數；要改就呼叫下面的函式，方便查出是誰改的。 */
export function setOpenMenuEl(value) { openMenuEl = value; return value; }

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#menubar')) closeMenus(); });
}
