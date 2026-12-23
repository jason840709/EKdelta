/* 標題列右側的按鈕。 */
import { $ } from '../core/state.ts';
import { cmdSidebar, cmdSrcMode } from '../source/source-view.ts';
import { fontZoom } from './font-size.ts';
import { toggleDarkBase } from './theme.ts';

/* 載入時的動作：由 src/main.ts 依固定順序呼叫一次。 */
export function init() {
$('#btn-fz-minus').addEventListener('click', () => fontZoom(-1));
$('#btn-fz-plus').addEventListener('click', () => fontZoom(+1));
$('#btn-fz-reset').addEventListener('click', () => fontZoom(0));

$('#btn-theme').addEventListener('click', toggleDarkBase);   // 純黑暗模式開關(GitHub 與論文模式皆可)
$('#btn-sidebar').addEventListener('click', cmdSidebar);
$('#btn-src').addEventListener('click', cmdSrcMode);
/* 只有 Mac 桌面殼用 typora:／ekdeta: 網址開頁面；以 User-Agent 判斷會把 Claude 等 Electron 瀏覽器也誤判成桌面殼（1.2.7 審查 S13） */
if (/^(ekdeta|typora):$/.test(location.protocol)) document.documentElement.classList.add('ekd-desktop');
}
