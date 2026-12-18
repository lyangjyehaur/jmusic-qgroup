import { Link } from 'react-router-dom';
import { Music2, ShieldAlert, ShieldBan } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { BetaButton } from './beta-ui';
import { BetaShell } from './beta-shell';
import { betaLoginLink } from './beta-navigation';
import { onboardingPath } from './onboarding-path';
import { uiText } from './language';
import { CONTACT_EMAIL } from './site-links';
import './beta-shell.css';
import './beta-access.css';

type GroupState = Exclude<NonNullable<Viewer['groupAccess']>['state'], 'allowed'>;

const groupGuidance = {
  login_required: {
    title: uiText('請先登入 QQ'),
    description: uiText('看板僅開放「霧都日音約K」群成員使用，包括活動、成分站及我的同好。'),
    steps: [
      uiText('加入「霧都日音約K」QQ 群。'),
      uiText('使用入群的同一個 QQ 帳號登入網站。'),
      uiText('若登入後仍未放行，在群裡發送任意一條消息，再回來重新核對。'),
    ],
  },
  qq_required: {
    title: uiText('請綁定群內的 QQ 帳號'),
    description: uiText('目前的網站帳號尚未綁定 QQ，無法確認群組資格。'),
    steps: [
      uiText('先確認你的 QQ 帳號已加入「霧都日音約K」群。'),
      uiText('按「綁定 QQ」，授權入群的同一個 QQ 帳號。'),
      uiText('若綁定後仍未放行，在群裡發送任意一條消息，再回來重新核對。'),
    ],
  },
  pending: {
    title: uiText('群組資格尚未確認'),
    description: uiText('目前尚未確認這個 QQ 帳號的群組資格，暫時無法使用看板。'),
    steps: [
      uiText('確認目前登入的是已加入「霧都日音約K」群的 QQ 帳號。'),
      uiText('在群裡發送任意一條消息，讓系統確認你的群組資格。'),
      uiText('回到本頁，按「重新核對資格」。'),
    ],
  },
  removed: {
    title: uiText('已離開群組'),
    description: uiText('退群或被移出群組後，看板存取資格已取消。'),
    steps: [
      uiText('先重新加入「霧都日音約K」QQ 群。'),
      uiText('使用重新入群的同一個 QQ 帳號，按「重新核對資格」。'),
      uiText('若仍未確認，在群裡發送任意一條消息，再回來核對。'),
    ],
  },
  unavailable: {
    title: uiText('暫時無法核對群組資格'),
    description: uiText('目前無法讀取群組核對結果，請稍後重新核對。'),
    steps: [],
  },
  conflict: {
    title: uiText('QQ 身分需要核對'),
    description: uiText('QQ 身分資料有衝突，暫時無法確認群組資格。'),
    steps: [
      uiText('請聯絡群管理員或營運者，提供目前登入的站內稱呼。'),
      uiText('管理員處理後，回到本頁重新核對資格。'),
    ],
  },
} satisfies Record<GroupState, { title: string; description: string; steps: string[] }>;

function BrandWordmark() {
  return <span className="beta-brand">
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <g transform="rotate(-14 16 16)" fill="currentColor">
        <rect x="2" y="11" width="4.2" height="11" rx="2.1"/>
        <rect x="8" y="5" width="4.2" height="23" rx="2.1"/>
        <rect x="14" y="1" width="4.2" height="30" rx="2.1"/>
        <rect x="20" y="7" width="4.2" height="19" rx="2.1"/>
        <rect x="26" y="12" width="4.2" height="9" rx="2.1"/>
      </g>
    </svg>
    群聚
  </span>;
}

export function BetaPanelRestriction({ busy, checking, canLogout, retry, logout, statusError, logoutError }: {
  busy: boolean; checking: boolean; canLogout: boolean; retry: () => void; logout: () => void; statusError: string; logoutError: string;
}) {
  return <div className="beta-app">
    <header className="row beta-header">
      <div className="flex"><BrandWordmark/><span className="tag">Beta</span></div>
    </header>
    <main id="main" tabIndex={-1} aria-labelledby="panel-access-title">
      <div className="beta-gate-wrap">
        <section className="sheet beta-gate">
          <div className="beta-gate-head">
            <span className="beta-gate-icon" data-tone="warn" aria-hidden="true"><ShieldBan className="icon"/></span>
            <h1 id="panel-access-title">帳號已被拉黑</h1>
            <p className="beta-gate-lead" role="status">此帳號無法使用看板，包括活動、成分站及我的同好。</p>
            <p className="beta-gate-help">如需解除限制，請聯絡管理員。解除後，按「重新確認狀態」即可恢復使用。</p>
          </div>
          <div className="beta-gate-actions" aria-busy={busy || checking}>
            <BetaButton disabled={busy || checking} onClick={retry}>{checking ? '正在確認…' : '重新確認狀態'}</BetaButton>
            <BetaButton variant="secondary" disabled={!canLogout || busy || checking} onClick={logout}>{busy ? '正在登出…' : '登出'}</BetaButton>
          </div>
          {statusError && <p className="beta-gate-notice" data-tone="error" role="alert">{statusError}</p>}
          {logoutError && <p className="beta-gate-notice" data-tone="error" role="alert">{logoutError}</p>}
        </section>
      </div>
    </main>
  </div>;
}

export function BetaGroupRestriction({ state, viewer, returnTo, checking, busy, retry, logout, error, checkResult }: {
  state: GroupState; viewer: Viewer; returnTo: string; checking: boolean; busy: boolean;
  retry: () => void; logout: () => void; error: string; checkResult: string;
}) {
  const guide = groupGuidance[state];
  const login = state === 'login_required';
  const bind = state === 'qq_required';
  const legacyPath = returnTo.startsWith('/beta/') ? returnTo.slice(5) : '/activities';
  return <div className="beta-app">
    <header className="row beta-header">
      <div className="flex">
        <BrandWordmark/>
        <span className="tag">Beta · <Link title="切換至舊版" to={legacyPath}>舊版</Link></span>
      </div>
    </header>
    <main id="main" tabIndex={-1} aria-labelledby="group-access-title">
      <div className="beta-gate-wrap">
        <section className="sheet beta-gate">
          <div className="beta-gate-head">
            <span className="beta-gate-icon" data-tone="warn" aria-hidden="true"><ShieldAlert className="icon"/></span>
            <h1 id="group-access-title">{guide.title}</h1>
            <p className="beta-gate-lead" role="status">{guide.description}</p>
            {viewer.authenticated && <div className="beta-gate-account">目前網站帳號<b>{viewer.nickname}</b></div>}
          </div>
          {guide.steps.length > 0 && <ol className="beta-gate-steps">{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>}
          {state === 'unavailable' && <p className="beta-gate-help">已保存的放行資格會保留，核對恢復後即可繼續使用；不必重新入群或重做 QQ 授權。</p>}
          <div className="beta-gate-actions" aria-busy={checking || busy}>
            {login && <Link className="btn" to={betaLoginLink(returnTo)}>QQ 登入</Link>}
            {bind && <Link className="btn" to={betaLoginLink(returnTo) + '&mode=bind'}>綁定 QQ</Link>}
            <BetaButton variant={login || bind ? 'secondary' : 'primary'} disabled={busy || checking} onClick={retry}>
              {checking ? '正在核對…' : '重新核對資格'}
            </BetaButton>
            {state === 'conflict' && <a className="btn secondary" href={'mailto:' + CONTACT_EMAIL}>聯絡營運者</a>}
          </div>
          {checkResult && <p className="beta-gate-notice" role="status">{checkResult}</p>}
          {error && <p className="beta-gate-notice" data-tone="error" role="alert">{error}</p>}
          {viewer.authenticated && <div className="beta-gate-footer">
            <span>需要改用其他帳號？</span>
            <BetaButton variant="quiet" disabled={busy || checking} onClick={logout}>{busy ? '正在登出…' : '登出'}</BetaButton>
          </div>}
        </section>
      </div>
    </main>
  </div>;
}

export function BetaMusicGate({ authenticated, returnTo }: { authenticated: boolean; returnTo: string }) {
  const welcome = onboardingPath(returnTo);
  const legacyPath = returnTo.startsWith('/beta/') ? returnTo.slice(5) : '/activities';
  return <BetaShell focusPage legacy={legacyPath}>
    <div className="beta-gate-wrap">
      <section className="sheet beta-gate" aria-label="成分門檻引導">
        <div className="beta-gate-head">
          <span className="beta-gate-icon" aria-hidden="true"><Music2 className="icon"/></span>
          <h1>先填寫成分</h1>
          <p className="beta-gate-lead">為減少無關人員打擾、維持日音交流與活動秩序，保存至少一個成分詞條後即可查看活動、報名及同好資料。</p>
        </div>
        <ol className="beta-gate-steps" aria-label="填寫步驟">
          <li>登入帳號</li>
          <li>選擇成分詞條</li>
          <li>保存並返回原頁面</li>
        </ol>
        <div className="beta-gate-actions">
          <Link className="btn" to={authenticated ? welcome : betaLoginLink(welcome)}>
            {authenticated ? '開始填寫成分' : '登入並填寫成分'}
          </Link>
          {authenticated && <Link className="btn secondary" to={'/me/music/recover?' + new URLSearchParams({ from: welcome })}>找回舊成分</Link>}
        </div>
        <p className="beta-gate-help">QQ 與性別可不填；已有成分可找回並沿用。</p>
        <div className="beta-gate-footer">
          <Link to="/contact">填寫或找回有問題，聯絡管理員</Link>
        </div>
      </section>
    </div>
  </BetaShell>;
}
