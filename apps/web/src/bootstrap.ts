import './initial-styles';
import { createRoot } from 'react-dom/client';
import { redirectPreferredUi } from './ui-version-preference';

// The renderer and application each initialize in their own task. The shell
// remains visible, and the browser can process input between those tasks.
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));
async function start() {
  if (redirectPreferredUi()) return;
  await yieldToBrowser();
  const { interfaceRuntime } = await import('./interface-runtime');
  if (Object.keys(interfaceRuntime).length !== 4) throw Error('Incomplete interface runtime');
  await yieldToBrowser();
  const { validationRuntime } = await import('./validation-runtime');
  if (typeof validationRuntime.SearchQuery.safeParse !== 'function') throw Error('Incomplete validation runtime');
  await yieldToBrowser();
  const { mountApp } = await import('./main');
  await yieldToBrowser();
  mountApp(createRoot(document.getElementById('root')!));
}
void start().catch(() => {
  const status = document.querySelector('#initial-shell ' + (document.documentElement.dataset.initialBeta==='true'?'.initial-beta':'.initial-legacy') + ' .page-loading-status');
  if (!status) return;
  status.setAttribute('role', 'alert');
  const hans = document.documentElement.lang === 'zh-Hans';
  status.textContent = hans ? '页面未能载入。' : '頁面未能載入。';
  const retry = document.createElement('a');
  retry.href = location.pathname + location.search + location.hash;
  retry.textContent = hans ? '重新载入' : '重新載入';
  retry.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); location.reload();
  });
  status.append(' ', retry);
});
