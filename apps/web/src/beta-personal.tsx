import { Link, useLocation } from 'react-router-dom';
import { CalendarDays, ChevronRight, Disc3, KeyRound, Palette, UserRound } from 'lucide-react';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton } from './beta-ui';
import { Avatar } from './beta-avatar';
import { useSession } from './shared';
import { errorText } from './language';
import { betaLoginLink, betaActivities, betaDrafts } from './beta-navigation';
import { betaMe, betaMyMusic, betaMyProfile, betaAppearance, betaPersonalReturn } from './beta-personal-navigation';
import './beta-personal.css';
import { useBetaListPosition } from './beta-list-navigation';

const groups = [
  { label: '活動', icon: CalendarDays, links: [
    ['已報名', betaActivities + '?tab=mine'], ['我發起的', betaActivities + '?tab=hosted'], ['活動草稿', betaDrafts],
  ] },
  { label: '喜好', icon: Disc3, links: [
    ['我的成分', betaMyMusic], ['我的番劇', '/me/anime'], ['我的歌單', '/me/songs'],
  ] },
  { label: '帳號與工具', icon: KeyRound, links: [
    ['站內稱呼', betaMyProfile], ['帳號與 QQ 綁定', '/me/accounts'], ['登入裝置', '/me/devices'],
    ['我的收款碼', '/me/payment-codes'], ['收件匣', '/inbox'],
  ] },
  { label: '設定', icon: Palette, links: [
    ['外觀', betaAppearance], ['應用程式', '/me/app'], ['資料與隱私', '/me/privacy'],
  ] },
] as const;

export default function BetaPersonal() {
  const session = useSession(), location = useLocation(), viewer = session.data;
  useBetaListPosition(session.isSuccess, viewer?.scope ?? 'guest');
  const from = betaPersonalReturn(location.state?.betaFrom, betaActivities);
  return <BetaShell legacy="/me"><div className="beta-personal">
    <BetaBack to={from === betaMe ? betaActivities : from} label="我的">返回</BetaBack>
    <h1>我的</h1>
    {session.isPending ? <p role="status">正在確認帳號…</p> : session.isError ? <>
      <p role="alert">{errorText(session.error)}</p><BetaButton variant="secondary" onClick={() => void session.refetch()}>重新讀取</BetaButton>
    </> : viewer?.authenticated ? <>
      <div className="beta-personal-identity"><Avatar name={viewer.nickname} url={viewer.qq.avatarUrl} size={44}/>
        <strong>{viewer.nickname}</strong><Link className="quiet" to={betaMyProfile} state={{betaFrom:betaMe}}>修改稱呼</Link>
      </div>
      <div className="beta-personal-groups">{groups.map(({ label, icon: Icon, links }) => <section key={label}>
        <h2><Icon className="icon"/>{label}</h2>
        <nav aria-label={label}>{links.map(([text, to]) => <Link key={to} to={to} state={to.startsWith('/beta/') ? { betaFrom: betaMe } : undefined} className="beta-personal-link">
          <span>{text}</span><span className="beta-personal-link-tail">{!to.startsWith('/beta/') && <small>舊版</small>}<ChevronRight className="icon"/></span>
        </Link>)}</nav>
      </section>)}</div>
    </> : <div className="beta-personal-guest"><UserRound className="icon"/><p>登入後可查看自己的活動、成分與帳號。</p><Link className="btn" to={betaLoginLink(betaMe)}>登入</Link></div>}
  </div></BetaShell>;
}
