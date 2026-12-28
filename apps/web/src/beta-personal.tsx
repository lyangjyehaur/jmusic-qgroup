import { useGroupPage } from './group-page-context';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, CalendarPlus, ChevronRight, Disc3, FilePenLine, KeyRound, ListMusic, MonitorPlay, Palette, Pencil, QrCode, ShieldCheck, Smartphone, UserRound, Wallpaper } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton } from './beta-ui';
import { Avatar } from './beta-avatar';
import { useSession } from './shared';
import { errorText } from './language';
import { useMusicCatalogQuery } from './music-catalog-query';
import { scopedHttp } from './http';
import { betaLoginLink, betaActivities, betaDrafts } from './beta-navigation';
import { betaMe, betaMyMusic, betaMyAnime, betaMyProfile, betaAppearance, betaPaymentCodes, betaPersonalReturn } from './beta-personal-navigation';
import { PersonalAgenda, PersonalInbox } from './beta-personal-agenda';
import './beta-personal.css';
import './beta-personal-agenda.css';
import { useBetaListPosition } from './beta-list-navigation';

const activities = [
  ['已報名', betaActivities + '?tab=mine', CalendarCheck],
  ['我發起的', betaActivities + '?tab=hosted', CalendarPlus],
  ['活動草稿', betaDrafts, FilePenLine],
] as const;
const groups = [
  { label: '喜好', links: [
    ['我的成分', betaMyMusic, Disc3], ['我的番劇', betaMyAnime, MonitorPlay], ['我的歌單', '/beta/me/songs', ListMusic],
  ] },
  { label: '收款與帳號', links: [
    ['我的收款碼', betaPaymentCodes, QrCode],
    ['帳號與 QQ 綁定', '/me/accounts', KeyRound], ['登入裝置', '/beta/me/devices', Smartphone],
  ] },
  { label: '設定', links: [
    ['外觀', betaAppearance, Palette], ['應用程式', '/me/app', Wallpaper], ['資料與隱私', '/me/privacy', ShieldCheck],
  ] },
] as const;

// Read only saved preferences. The user's unsaved selections stay in the editor.
function Favorites({viewer}:{viewer:Extract<Viewer,{authenticated:true}>}) {
  const profile=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],staleTime:30000,retry:false,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal})});
  const catalog=useQuery({...useMusicCatalogQuery(),enabled:!!profile.data?.selections.length,retry:false});
  if(!profile.data||!catalog.data||profile.error||catalog.error)return null;
  const names=new Map(catalog.data.entries.map(entry=>[entry.id,entry.name]));
  const favorites=[...profile.data.selections].sort((a,b)=>b.level-a.level)
    .map(pick=>names.get(pick.entryId)).filter(Boolean).slice(0,3);
  return favorites.length?<small className="beta-favorites">{favorites.join(' · ')}</small>:null;
}

export default function BetaPersonal() {
  const nicknameLabel=useGroupPage()?'本群稱呼':'站內稱呼';
  const session = useSession(), location = useLocation(), viewer = session.data;
  useBetaListPosition(session.isSuccess, viewer?.scope ?? 'guest');
  const from = betaPersonalReturn(location.state?.betaFrom, betaActivities);
  return <BetaShell legacy="/me"><div className="beta-personal beta-home">
    <BetaBack to={from === betaMe ? betaActivities : from} label={<h1>我的</h1>}>返回</BetaBack>
    {session.isPending ? <p role="status">正在確認帳號…</p> : session.isError ? <>
      <p role="alert">{errorText(session.error)}</p><BetaButton variant="secondary" onClick={() => void session.refetch()}>重新讀取</BetaButton>
    </> : viewer?.authenticated ? <div className="beta-personal-groups">
      <div className="beta-personal-identity">
        <Avatar name={viewer.nickname} url={viewer.qq.avatarUrl} size={48}/>
        <div className="beta-identity-name"><strong>{viewer.nickname}</strong>
        <Link className="quiet" aria-label={nicknameLabel} to={betaMyProfile} state={{betaFrom:betaMe}}><Pencil className="icon"/>{nicknameLabel}</Link></div>
        <PersonalInbox viewer={viewer}/>
      </div>
      <PersonalAgenda key={viewer.scope} viewer={viewer}/>
      <nav className="sheet beta-my-activities" aria-label="活動">
        {activities.map(([text,to,Icon])=><Link key={to} to={to} state={{betaFrom:betaMe}}><Icon className="icon"/>{text}</Link>)}
      </nav>
      {groups.map(({ label, links }) => <section key={label}>
        <h2>{label}</h2>
        <nav className="sheet" aria-label={label}>{links.map(([text,to,Icon])=>
          <Link key={to} to={to} aria-label={text+(to.startsWith('/beta/')?'':'（舊版）')}
            state={to.startsWith('/beta/') ? { betaFrom: betaMe } : undefined} className="beta-personal-link">
            <Icon className="icon"/>
            <span className="beta-personal-copy">{text}{to===betaMyMusic&&viewer.musicAccess?.ready&&<Favorites viewer={viewer}/>}</span>
            <span className="beta-personal-link-tail">{!to.startsWith('/beta/')&&<small>舊版</small>}<ChevronRight className="icon"/></span>
          </Link>)}</nav>
      </section>)}
    </div> : <div className="beta-personal-guest"><UserRound className="icon"/><p>登入後可查看自己的活動、成分與帳號。</p><Link className="btn" to={betaLoginLink(betaMe)}>登入</Link></div>}
  </div></BetaShell>;
}
