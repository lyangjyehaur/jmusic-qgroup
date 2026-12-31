import { useContext, useEffect, useRef, useState } from 'react';
import { Menu } from '@base-ui/react/menu';
import { Link, useLocation } from './router';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, LogOut, Music2, UserRound, ArrowLeftRight } from 'lucide-react';
import { uiVersionSwitch } from './ui-version-preference';
import { useSession } from './shared';
import { authHttp, useAccountChange } from './auth-session';
import { announceAccountChange, clearDeviceDrafts } from './account-session';
import { errorText } from './language';
import { Avatar } from './beta-avatar';
import { BetaDialog, BetaSurface } from './beta-dialog';
import { BetaButton } from './beta-ui';
import { betaLoginLink } from './beta-navigation';
import { betaMe, betaMyMusic } from './beta-personal-navigation';
import { useManagementMode } from './beta-management-mode';
import './beta-personal.css';

export function BetaAccountMenu({ disabled = false, legacy }: { disabled?: boolean; legacy?: string }) {
  const session = useSession(), location = useLocation(), client = useQueryClient(), changed = useAccountChange();
  const container = useContext(BetaSurface), trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [cleanup, setCleanup] = useState(false);
  const viewer = session.data, from = location.pathname + location.search + location.hash;
  const mode=useManagementMode(viewer);
  useEffect(() => { setOpen(false); }, [location.key, viewer?.scope]);
  async function logout() {
    if (!viewer || busy) return;
    setBusy(true); setError(''); let committed = cleanup;
    try {
      if (!cleanup) { await authHttp(viewer).requestContract('POST /api/v2/auth/logout', { body: { confirm: true } }); committed = true; }
      mode.setEnabled(false);
      try { await clearDeviceDrafts(); } finally { announceAccountChange(true); }
      await changed('/beta/activities', true); setConfirm(false); setCleanup(false);
    } catch (failure) {
      if (committed) { setCleanup(true); void client.invalidateQueries({ queryKey: ['session'] }); }
      setError(committed ? '此裝置已登出，請重試清除本機原稿並讀取帳號。' : errorText(failure instanceof Error ? failure : Error('登出失敗，請重試。')));
    } finally { setBusy(false); }
  }
  const dialog = confirm && <BetaDialog title="登出此裝置" closeLabel="取消登出" locked={busy} returnFocus={trigger}
    onClose={() => { setConfirm(false); setError(''); }} footer={<>
      <BetaButton variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>取消</BetaButton>
      <BetaButton disabled={busy} onClick={() => void logout()}>{busy ? '正在登出…' : cleanup ? '重試清除並完成登出' : '確認登出'}</BetaButton>
    </>}><p>登出會撤銷此裝置的全部帳號授權，並清除本機草稿。其他裝置不受影響。</p>{error && <p role="alert">{error}</p>}</BetaDialog>;
  if (!viewer?.authenticated) return <>
    {session.isPending ? <BetaButton variant="icon" className="beta-account-trigger" disabled aria-label="正在確認帳號"><UserRound className="icon"/></BetaButton> :
      session.isError ? <BetaButton variant="quiet" onClick={() => void session.refetch()}>重試帳號</BetaButton> :
      <Link className="quiet beta-login-link" to={betaLoginLink(from)}>登入</Link>}{dialog}
  </>;
  return <><Menu.Root open={open} onOpenChange={setOpen}>
    <Menu.Trigger ref={trigger} className="quiet circle beta-account-trigger" disabled={disabled || busy} aria-label="我的選單" data-managing={mode.enabled||undefined} title={mode.enabled?'管理模式已開啟':undefined}>
      <Avatar name={viewer.nickname} url={viewer.qq.avatarUrl} size={30}/>
      {mode.enabled&&<ShieldCheck className="mode-badge" aria-hidden="true"/>}
    </Menu.Trigger>
    <Menu.Portal container={container}>
      <Menu.Positioner className="beta-positioner" sideOffset={8} align="end" collisionPadding={12}>
        <Menu.Popup className="beta-account-popup" finalFocus={closeType => closeType === 'keyboard' ? trigger.current : false}>
          <div className="beta-account-name">{viewer.nickname}</div>
          <Menu.Item render={<Link to={betaMe} state={{ betaFrom: from === betaMe ? '/beta/activities' : from }}/> }><UserRound className="icon"/>我的</Menu.Item>
          <Menu.Item render={<Link to={betaMyMusic} state={{ betaFrom: from === betaMyMusic ? betaMe : from }}/> }><Music2 className="icon"/>我的成分</Menu.Item>
          {mode.admin&&<Menu.CheckboxItem checked={mode.enabled} onCheckedChange={mode.setEnabled} closeOnClick={false}>
            <ShieldCheck className="icon" aria-hidden="true"/>管理模式
            <span aria-hidden="true" className="mode-track"/>
          </Menu.CheckboxItem>}
          {legacy&&<Menu.Item render={<Link to={legacy} onClick={uiVersionSwitch('legacy')} onAuxClick={uiVersionSwitch('legacy')}/>}>
            <ArrowLeftRight className="icon"/>切換至舊版
          </Menu.Item>}
          <Menu.Separator className="beta-account-separator"/>
          <Menu.Item onClick={() => { setError(''); setConfirm(true); }}><LogOut className="icon"/>登出</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>{dialog}</>;
}
