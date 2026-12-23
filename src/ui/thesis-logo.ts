/* 論文封面標誌的大小。 */
import { normalizeTwThesisLogoScale } from '../core/settings-schema.ts';
import { editor, settings } from '../core/state.ts';
import { schedulePaginate } from '../layout/schedule.ts';

export function applyTwThesisLogoScale(schedule = true){
  normalizeTwThesisLogoScale();
  const value = (settings.twthesisLogoScale / 100).toFixed(2);
  document.body.style.setProperty('--twthesis-logo-scale', value);
  editor.style.setProperty('--twthesis-logo-scale', value);  /* PDF clone 會帶走 editor inline 變數 */
  if (schedule) schedulePaginate();
}
