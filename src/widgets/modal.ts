/* 對話視窗的開與關。 */
import { TT } from '../core/i18n.ts';
import { $ } from '../core/state.ts';

/* ---------- 彈窗 ---------- */
export function showModal(html){
  try { const sp = document.getElementById('cp171-s-pop'); if (sp) sp.hidden = true; } catch(_){}
  const modal = $('#modal');
  modal.classList.remove('preferences-modal', 'shortcut-modal', 'ekp-modal');
  modal.removeAttribute('role'); modal.removeAttribute('aria-modal'); modal.removeAttribute('aria-labelledby');
  modal.innerHTML = html + `<button id="modal-close">${TT('好','OK')}</button>`;
  modal.scrollTop = 0;
  $('#modal-overlay').classList.add('show');
  $('#modal-close').onclick = hideModal;
}
/* 其他功能要在視窗關閉時收尾，就在這裡登記；傳回的函式會等視窗關掉之後才執行。 */
const modalClosing=[];
export function onModalClosing(prepare){ modalClosing.push(prepare); }
export function hideModal(){
  const finish=modalClosing.map(prepare=>prepare());
  hideModalBase();
  for(const run of finish)run?.();
}
export function hideModalBase(){ $('#modal-overlay').classList.remove('show'); $('#modal').classList.remove('preferences-modal', 'shortcut-modal', 'ekp-modal'); document.body.classList.remove('pdf-diag-open'); }
