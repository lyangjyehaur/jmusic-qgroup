import { ShieldAlert } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { Button } from './kimi-ui';
import { ActionLink } from './action-link';
import { ErrorNotice } from './notices';
import { loginLink } from './auth-session';
import { uiText } from './language';
import { CONTACT_EMAIL, QQ_GROUP_URL } from './site-links';
import './panel-access.css';

type State = Exclude<NonNullable<Viewer['groupAccess']>['state'], 'allowed'>;
const guidance = {
  login_required: {
    title: uiText('請先登入 QQ'),
    description: uiText('面板僅開放「霧都日音約K」群成員使用，包括活動、成分站及我的同好。'),
    steps: [uiText('加入「霧都日音約K」QQ 群。'), uiText('使用入群的同一個 QQ 帳號登入網站。'), uiText('若登入後仍未放行，在群裡發送任意一條消息，再回來重新核對。')],
  },
  qq_required: {
    title: uiText('請綁定群內的 QQ 帳號'),
    description: uiText('目前的網站帳號尚未綁定 QQ，無法確認群組資格。'),
    steps: [uiText('先確認你的 QQ 帳號已加入「霧都日音約K」群。'), uiText('按「綁定 QQ」，授權入群的同一個 QQ 帳號。'), uiText('若綁定後仍未放行，在群裡發送任意一條消息，再回來重新核對。')],
  },
  pending: {
    title: uiText('群組資格尚未確認'),
    description: uiText('目前尚未確認這個 QQ 帳號的群組資格，暫時無法使用面板。'),
    steps: [uiText('確認目前登入的是已加入「霧都日音約K」群的 QQ 帳號。'), uiText('在群裡發送任意一條消息，讓系統確認你的群組資格。'), uiText('回到本頁，按「重新核對資格」。')],
  },
  removed: {
    title: uiText('已離開群組'),
    description: uiText('退群或被移出群組後，面板存取資格已取消。'),
    steps: [uiText('先重新加入「霧都日音約K」QQ 群。'), uiText('使用重新入群的同一個 QQ 帳號，按「重新核對資格」。'), uiText('若仍未確認，在群裡發送任意一條消息，再回來核對。')],
  },
  unavailable: {
    title: uiText('暫時無法核對群組資格'),
    description: uiText('目前無法讀取群組核對結果，請稍後重新核對。'),
    steps: [],
  },
  conflict: {
    title: uiText('QQ 身分需要核對'),
    description: uiText('QQ 身分資料有衝突，暫時無法確認群組資格。'),
    steps: [uiText('請聯絡群管理員或營運者，提供目前登入的站內稱呼。'), uiText('管理員處理後，回到本頁重新核對資格。')],
  },
} satisfies Record<State, {title: string; description: string; steps: string[]}>;

export default function GroupRestriction({ state, viewer, returnTo, checking, busy, retry, logout, error, checkResult }: {
  state: State; viewer: Viewer; returnTo: string; checking: boolean; busy: boolean;
  retry: () => void; logout: () => void; error: string; checkResult: string;
}) {
  const guide = guidance[state], login = state === 'login_required', bind = state === 'qq_required', join = state === 'removed';
  return <main className="kimi panel-access group-access" aria-labelledby="group-access-title">
    <section className="panel-access-content">
      <ShieldAlert className="panel-access-icon" size={32} aria-hidden="true" />
      <h1 id="group-access-title">{guide.title}</h1>
      <p role="status">{guide.description}</p>
      {viewer.authenticated && <p className="panel-access-help">目前網站帳號：{viewer.nickname}</p>}
      {guide.steps.length > 0 && <ol className="group-access-steps">{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>}
      {state === 'pending' && <p className="panel-access-help">確認後資格會長期保存，退群時收回。</p>}
      {state === 'unavailable' && <p className="panel-access-help">已保存的放行資格會保留，核對恢復後即可繼續使用；不必重新入群或重做 QQ 授權。</p>}
      <div className="panel-access-actions" aria-busy={checking || busy}>
        {login && <ActionLink variant="primary" to={loginLink(returnTo)}>QQ 登入</ActionLink>}
        {bind && <ActionLink variant="primary" to={loginLink(returnTo) + '&mode=bind'}>綁定 QQ</ActionLink>}
        {join && <ActionLink variant="primary" to={QQ_GROUP_URL} target="_blank" rel="noopener noreferrer">重新加入 QQ 群</ActionLink>}
        <Button variant={login || bind || join ? 'secondary' : 'primary'} loading={checking} disabled={busy} onClick={retry}>重新核對資格</Button>
        {(login || bind || state === 'pending') && <ActionLink to={QQ_GROUP_URL} target="_blank" rel="noopener noreferrer">加入 QQ 群</ActionLink>}
        {state === 'conflict' && <ActionLink to={'mailto:' + CONTACT_EMAIL}>聯絡營運者</ActionLink>}
      </div>
      {checkResult && <p className="group-access-result" role="status">{checkResult}</p>}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="group-access-account-actions">
        {viewer.authenticated && <><ActionLink variant="ghost" to={loginLink(returnTo)}>切換 QQ 帳號</ActionLink><Button variant="text" loading={busy} disabled={checking} onClick={logout}>登出</Button></>}
        <ActionLink variant="ghost" to="/admin">管理員入口</ActionLink>
      </div>
    </section>
  </main>;
}
