import { ShieldBan } from 'lucide-react';
import { Button } from './kimi-ui';
import { ErrorNotice } from './notices';
import './panel-access.css';
export default function PanelRestriction({ busy, checking, canLogout, retry, logout, statusError, logoutError }: {
  busy: boolean; checking: boolean; canLogout: boolean; retry: () => void; logout: () => void; statusError: string; logoutError: string;
}) {
  return <main className="kimi panel-access" aria-labelledby="panel-access-title">
    <section className="panel-access-content">
      <ShieldBan className="panel-access-icon" size={32} aria-hidden="true" />
      <h1 id="panel-access-title">帳號已被拉黑</h1>
      <p role="status">此帳號無法使用看板，包括活動、成分站及我的同好。</p>
      <p className="panel-access-help">如需解除限制，請聯絡管理員。解除後，按「重新確認狀態」即可恢復使用。</p>
      <div className="panel-access-actions" aria-busy={busy || checking}>
        <Button loading={checking} disabled={busy} onClick={retry}>重新確認狀態</Button>
        <Button variant="secondary" loading={busy} disabled={!canLogout || checking} onClick={logout}>登出</Button>
      </div>
      {statusError && <ErrorNotice>{statusError}</ErrorNotice>}
      {logoutError && <ErrorNotice>{logoutError}</ErrorNotice>}
    </section>
  </main>;
}
