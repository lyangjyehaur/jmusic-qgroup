import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { RegisterName, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { authHttp, localReturn, useAccountChange } from './auth-session';
import { stampQQReminder } from './qq-profile';
import { useOperationMessage } from './operation-message';
import { Failure, LoadingNotice, sessionQuery } from './shared';
import { errorText, uiText } from './language';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaCheckbox } from './beta-fields';
import {
  activityTask,
  betaActivities,
  betaLogin,
  betaLoginLink,
  betaRegisterLink,
  clearBetaAuthReturn,
  markBetaAuthReturn,
} from './beta-navigation';
import './beta-access.css';

function betaReturn(raw: string | null) {
  return raw ? localReturn(raw) : betaActivities;
}

export function BetaLogin({task}:{task?:string}) {
  const session = useQuery(sessionQuery);
  const [params] = useSearchParams();
  const location = useLocation();
  const [acceptedFor, setAcceptedFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mode = !task && params.get('mode') === 'bind' ? 'bind' : 'login';
  const consentTarget = session.data ? session.data.scope + ':' + session.data.privacyVersion + ':' + mode : '';
  const accepted = !!consentTarget && acceptedFor === consentTarget;
  const join = !!task;
  const returnTo = join ? location.pathname + location.search : betaReturn(params.get('returnTo'));

  async function start() {
    if (!session.data) return;
    setBusy(true); setError('');
    try {
      if (session.data.authenticated && session.data.qq.needsReauth) stampQQReminder(session.data.scope);
      markBetaAuthReturn();
      const result = await authHttp(session.data).requestContract('POST /api/v2/auth/qq/start', {
        body: { mode, confirm: true, returnTo, acceptPrivacy: accepted, privacyVersion: session.data.privacyVersion },
      });
      window.location.assign(result.authorizeUrl);
    } catch (failure) {
      clearBetaAuthReturn();
      setError(failure instanceof Error ? errorText(failure) : uiText('無法開始授權'));
      setBusy(false);
    }
  }

  const needsConsent = !!session.data && (mode === 'login' || !session.data.privacyAccepted);
  return <BetaShell focusPage hideAccount={join} legacy={join ? '/login?returnTo=' + encodeURIComponent(returnTo) : '/login' + location.search}>
    {!join && <BetaBack to={returnTo} label={mode === 'bind' ? '綁定 QQ' : '帳號登入'}>返回</BetaBack>}
    <div className="beta-gate-wrap">
      {session.isPending ? <section className="sheet beta-gate"><LoadingNotice>正在確認帳號…</LoadingNotice></section> :
        session.error ? <section className="sheet beta-gate"><Failure error={session.error} retry={() => void session.refetch()}/></section> :
        <section className="sheet beta-gate" aria-labelledby="beta-login-title">
          <div className="beta-gate-head">
            <span className="beta-gate-icon" aria-hidden="true"><KeyRound className="icon"/></span>
            <h1 id="beta-login-title">{join ? '登入後繼續'+task : mode === 'bind' ? '綁定 QQ' : '登入'}</h1>
            {session.data.qqEnabled && <p className="beta-gate-lead">
              {mode === 'bind'
                ? `${uiText('綁定目前帳號「')}${session.data.authenticated ? session.data.nickname : ''}${uiText('」，不搬移報名或款項。')}`
                : join ? '請使用入群的 QQ 帳號。授權後確認帳號，首次登入會建立帳號。' : 'QQ 授權後仍需確認帳號；首次登入會在確認後建立帳號。'}
            </p>}
          </div>
          {session.data.qqEnabled ? <>
            {needsConsent && <BetaCheckbox value={accepted} disabled={busy}
              onChange={value=>setAcceptedFor(value?consentTarget:null)}
              label={<>我已閱讀並同意<Link to="/privacy" target="_blank" rel="noreferrer">隱私政策</Link></>}/>}
            {mode === 'bind' && !session.data.authenticated && <p className="beta-gate-notice" data-tone="warn" role="status">請先登入後再綁定 QQ。</p>}
            <div className="beta-gate-actions">
              <BetaButton disabled={busy || (needsConsent && !accepted) || (mode === 'bind' && !session.data.authenticated)} onClick={() => void start()}>
                {busy ? '正在前往 QQ…' : mode === 'bind' ? '前往 QQ 授權綁定' : '前往 QQ 登入'}
              </BetaButton>
            </div>
          </> : <p className="beta-gate-notice" data-tone="warn" role="status">QQ 登入尚未配置。</p>}
          {error && <p className="beta-gate-notice" data-tone="error" role="alert">{error}</p>}
          {(!join||session.data.nameRegistrationEnabled)&&<div className="beta-gate-footer">
            {mode === 'login' && !session.data.authenticated && session.data.nameRegistrationEnabled
              ? <Link to={betaRegisterLink(returnTo)}>使用名稱註冊</Link>
              : <span/>}
            {!join && <Link to={returnTo}>返回原頁面</Link>}
          </div>}
        </section>}
    </div>
  </BetaShell>;
}

export function BetaAuthConfirm() {
  const session = useQuery(sessionQuery);
  const viewer = session.data;
  const [params] = useSearchParams();
  const location = useLocation();
  const changed = useAccountChange();
  const [, setMessage] = useOperationMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => { clearBetaAuthReturn(); }, []);

  const status = useQuery({
    queryKey: ['private', viewer?.scope, 'qq-status'],
    enabled: !!viewer?.qqEnabled && !params.has('status'),
    queryFn: () => createWebHttpClient({ context: () => ({ scope: viewer!.scope }) }).requestContract('GET /api/v2/auth/qq/status', {}),
  });
  const result = status.data;

  async function finish() {
    if (!viewer || result?.status !== 'verified') return;
    setBusy(true); setError(''); let completed = false;
    const completion = result.mode === 'bind' ? uiText('QQ 授權已完成。') : uiText('登入已完成。');
    try {
      const done = await authHttp(viewer).requestContract('POST /api/v2/auth/qq/finish', { body: { confirm: true, attemptId: result.attemptId } });
      completed = true;
      const message = result.mode === 'bind' && viewer.authenticated && viewer.qq.needsReauth
        ? done.qqUnionidBound ? uiText('QQ 資料已更新；bot 個人功能仍依實際開放狀態。') : uiText('尚未取得 UnionID，可在帳號頁重新授權。')
        : undefined;
      // Defer optional onboarding for a direct activity task. The normal group and
      // music access boundaries still decide whether registration is allowed.
      const destination = new URL(localReturn(done.returnTo), window.location.origin);
      const refreshing = changed(done.returnTo, false, message, result.mode === 'login' && done.newAccount && !activityTask(destination));
      setMessage(completion, 'success');
      await refreshing;
    } catch (failure) {
      const unknown = !(failure instanceof ApiError) || failure.status >= 500;
      setUncertain(completed || unknown);
      if (completed) setMessage(completion + uiText('畫面載入失敗，請查看目前帳號。'), 'success');
      setError(completed ? '' : failure instanceof ApiError ? errorText(failure) : unknown ? uiText('未收到登入回覆。請查看目前帳號。') : errorText(failure));
      setBusy(false);
    }
  }

  async function cancel() {
    if (!viewer) return;
    setBusy(true); setError(''); let completed = false;
    try {
      const done = await authHttp(viewer).requestContract('POST /api/v2/auth/qq/cancel', { body: { confirm: true } });
      completed = true;
      const refreshing = changed(done.returnTo);
      setMessage(uiText('授權已取消。'), 'success');
      await refreshing;
    } catch (failure) {
      if (completed) { setUncertain(true); setMessage(uiText('授權已取消。畫面載入失敗，請重新載入頁面。'), 'success'); }
      else setError(failure instanceof Error ? errorText(failure) : uiText('取消失敗'));
      setBusy(false);
    }
  }

  const statusText = {
    expired: uiText('授權已過期，請重新登入。'),
    pending: uiText('QQ 授權尚未完成。'),
    exchanging: uiText('正在確認 QQ 授權，請稍後重新讀取。'),
    failed: uiText('QQ 授權未完成或已取消，請重新登入。'),
    used: uiText('此授權已使用，請查看目前帳號。'),
  };

  return <BetaShell focusPage legacy={'/auth/confirm' + location.search}>
    <div className="beta-gate-wrap">
      {session.isPending ? <section className="sheet beta-gate"><LoadingNotice>正在確認帳號…</LoadingNotice></section> :
        session.error ? <section className="sheet beta-gate"><Failure error={session.error} retry={() => void session.refetch()}/></section> :
        params.has('status') ? <section className="sheet beta-gate" aria-labelledby="beta-confirm-title">
          <div className="beta-gate-head">
            <span className="beta-gate-icon" data-tone="warn" aria-hidden="true"><ShieldCheck className="icon"/></span>
            <h1 id="beta-confirm-title">確認 QQ 授權</h1>
            <p className="beta-gate-notice" data-tone="warn" role="status">授權已失效或瀏覽器帳號已變更，請重新登入。</p>
          </div>
          <div className="beta-gate-actions">
            <Link className="btn" to={betaLogin}>重新登入</Link>
          </div>
        </section> :
        !viewer?.qqEnabled ? <section className="sheet beta-gate"><h1 id="beta-confirm-title">確認 QQ 授權</h1><p className="beta-gate-notice" data-tone="warn">QQ 登入尚未配置。</p></section> :
        status.isPending || !result ? <section className="sheet beta-gate"><LoadingNotice>正在讀取授權結果…</LoadingNotice></section> :
        status.error ? <section className="sheet beta-gate"><Failure error={status.error} retry={() => void status.refetch()}/></section> :
        <section className="sheet beta-gate" aria-labelledby="beta-confirm-title">
          <div className="beta-gate-head">
            <span className="beta-gate-icon" data-tone={result.status === 'verified' && !result.conflict ? 'ok' : 'warn'} aria-hidden="true"><ShieldCheck className="icon"/></span>
            <h1 id="beta-confirm-title">確認 QQ 授權</h1>
          </div>
          {result.status === 'verified' ? <>
            <dl className="beta-auth-dl">
              <div><dt>QQ 暱稱</dt><dd>{result.qqNickname}</dd></div>
              <div><dt>操作</dt><dd>{result.mode === 'bind'
                ? `${uiText('綁定目前帳號「')}${result.currentNickname}${uiText('」')}`
                : result.existingAccount
                  ? `${uiText('登入既有帳號「')}${result.targetNickname}${uiText('」')}`
                  : '建立帳號並登入'}</dd></div>
            </dl>
            {result.mode === 'login' && result.currentNickname && <p className="beta-gate-help">目前帳號「{result.currentNickname}」的授權會保留，報名與款項分開。</p>}
            {result.conflict && <p className="beta-gate-notice" data-tone="warn" role="status">目前帳號已綁定另一個 QQ，或此 QQ 已綁定其他帳號；不能直接替換或合併。</p>}
            <div className="beta-gate-actions">
              {result.conflict
                ? <Link className="btn" to={result.returnTo === '/me/music/recover' ? result.returnTo : betaLoginLink(result.returnTo)}>
                    {result.returnTo === '/me/music/recover' ? '返回找回流程' : '改用 QQ 登入'}
                  </Link>
                : <BetaButton disabled={busy || uncertain} onClick={() => void finish()}>
                    {busy ? '正在確認…' : result.mode === 'bind' ? '確認綁定' : '確認登入'}
                  </BetaButton>}
              <BetaButton variant="secondary" disabled={busy || uncertain} onClick={() => void cancel()}>取消並返回</BetaButton>
            </div>
          </> : <>
            <p className="beta-gate-notice" data-tone={result.status === 'failed' ? 'error' : result.status === 'expired' ? 'warn' : undefined} role="status">
              {statusText[result.status]}
            </p>
            <div className="beta-gate-actions">
              <Link className="btn" to={result.returnTo === '/me/music/recover' ? result.returnTo : betaLoginLink(result.returnTo)}>
                {result.returnTo === '/me/music/recover' ? '返回找回流程' : '重新登入'}
              </Link>
              <BetaButton variant="secondary" disabled={busy || uncertain} onClick={() => void cancel()}>取消並返回</BetaButton>
            </div>
          </>}
          {error && <p className="beta-gate-notice" data-tone="error" role="alert">{error}</p>}
          {uncertain && <div className="beta-gate-footer">
            <a href={result.returnTo === '/me/music/recover' ? result.returnTo : '/me/accounts?returnTo=' + encodeURIComponent(result.returnTo)}>
              {result.returnTo === '/me/music/recover' ? '核對找回狀態' : '核對目前帳號'}
            </a>
          </div>}
        </section>}
    </div>
  </BetaShell>;
}

export function BetaRegister() {
  const session = useQuery(sessionQuery);
  const [params] = useSearchParams();
  const location = useLocation();
  const returnTo = betaReturn(params.get('returnTo'));
  return <BetaShell focusPage legacy={'/register' + location.search}>
    <BetaBack to={returnTo} label="名稱註冊">返回</BetaBack>
    <div className="beta-gate-wrap">
      {session.isPending ? <section className="sheet beta-gate"><LoadingNotice>正在確認帳號…</LoadingNotice></section> :
        session.error ? <section className="sheet beta-gate"><Failure error={session.error} retry={() => void session.refetch()}/></section> :
        session.data.authenticated ? <section className="sheet beta-gate" aria-labelledby="beta-register-title">
          <div className="beta-gate-head">
            <h1 id="beta-register-title">名稱註冊</h1>
            <p className="beta-gate-lead">目前已登入「{session.data.nickname}」。</p>
          </div>
          <div className="beta-gate-actions">
            <Link className="btn" to={returnTo}>回到原任務</Link>
            <Link className="btn secondary" to="/me/accounts">查看帳號</Link>
          </div>
        </section> :
        !session.data.nameRegistrationEnabled ? <section className="sheet beta-gate" aria-labelledby="beta-register-title">
          <div className="beta-gate-head">
            <h1 id="beta-register-title">名稱註冊</h1>
            <p className="beta-gate-lead">名稱註冊尚未開放。</p>
          </div>
          <div className="beta-gate-actions">
            <Link className="btn" to={betaLoginLink(returnTo)}>使用 QQ 登入</Link>
            <Link className="btn secondary" to={returnTo}>返回原頁面</Link>
          </div>
        </section> :
        <BetaNameForm key={session.data.scope} viewer={session.data} returnTo={returnTo}/>}
    </div>
  </BetaShell>;
}

function BetaNameForm({ viewer, returnTo }: { viewer: Viewer; returnTo: string }) {
  const changed = useAccountChange();
  const [, setMessage] = useOperationMessage();
  const [nickname, setNickname] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const input = { nickname, confirm: confirmed, acceptPrivacy: accepted, privacyVersion: viewer.privacyVersion, returnTo };

  async function register() {
    const parsed = RegisterName.safeParse(input);
    if (!parsed.success || busy || uncertain) return;
    setBusy(true); setError(''); let completed = false;
    try {
      const done = await authHttp(viewer).requestContract('POST /api/v2/auth/register-name', { body: parsed.data });
      completed = true;
      const refreshing = changed(done.returnTo, false, undefined, true);
      setMessage(uiText('帳號已建立。'), 'success');
      await refreshing;
    } catch (failure) {
      const unknown = !(failure instanceof ApiError) || failure.status >= 500;
      setUncertain(completed || unknown); setBusy(false);
      if (completed) setMessage(uiText('帳號已建立。畫面載入失敗，請查看目前帳號。'), 'success');
      setError(completed ? '' : failure instanceof ApiError ? errorText(failure) : unknown ? uiText('未收到註冊回覆。請查看目前帳號後再建立帳號。') : errorText(failure));
    }
  }

  return <section className="sheet beta-gate" aria-labelledby="beta-register-title">
    <div className="beta-gate-head">
      <span className="beta-gate-icon" aria-hidden="true"><UserPlus className="icon"/></span>
      <h1 id="beta-register-title">名稱註冊</h1>
      <p className="beta-gate-notice" data-tone="warn">尚未綁定 QQ 時，遺失此裝置授權可能無法找回帳號。註冊後可綁定 QQ 或授權自己的另一台裝置。</p>
    </div>
    <form className="beta-gate" onSubmit={event => { event.preventDefault(); void register(); }}>
      <label className="beta-gate-field">
        站內稱呼
        <BetaInput autoComplete="nickname" value={nickname} disabled={busy || uncertain}
          onChange={event => setNickname(event.target.value)} aria-describedby="beta-nickname-limit"/>
        <small id="beta-nickname-limit">1–24 字；稱呼不作登入憑證。</small>
      </label>
      <BetaCheckbox value={accepted} disabled={busy||uncertain} onChange={setAccepted}
        label={<>我已閱讀並同意<Link to="/privacy" target="_blank" rel="noreferrer">隱私政策</Link></>}/>
      <BetaCheckbox value={confirmed} disabled={busy||uncertain} onChange={setConfirmed}
        label="確認建立新的獨立帳號，不找回或合併舊資料"/>
      <div className="beta-gate-actions">
        <BetaButton type="submit" disabled={busy || uncertain || !RegisterName.safeParse(input).success}>
          {busy ? '正在建立…' : '建立帳號'}
        </BetaButton>
      </div>
      {error && <p className="beta-gate-notice" data-tone="error" role="alert">{error}</p>}
      {uncertain && <div className="beta-gate-footer"><a href={'/me/accounts?returnTo=' + encodeURIComponent(returnTo)}>核對目前帳號</a></div>}
    </form>
    <div className="beta-gate-footer">
      <Link to={betaLoginLink(returnTo)}>使用 QQ 登入</Link>
      <Link to={returnTo}>返回原頁面</Link>
    </div>
  </section>;
}
