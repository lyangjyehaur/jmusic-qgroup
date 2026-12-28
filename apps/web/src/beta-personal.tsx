import { useGroupPage } from './group-page-context';
import { Link, useLocation, useSearchParams } from './router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, CalendarPlus, ChevronRight, Disc3, FilePenLine, KeyRound, ListMusic, MonitorPlay, Palette, Pencil, QrCode, ShieldCheck, Smartphone, UserRound, Wallpaper } from 'lucide-react';
import { useBetaActivityFeed,attending } from './beta-activity-feed';
import { PersonalHistory } from './beta-personal-history';
import { MyEventSongs } from './beta-event-connections';
import type { Member } from './member-access';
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
import './beta-home.css';

const activities = [
  ['已報名', betaActivities + '?tab=mine', CalendarCheck],
  ['我發起的', betaActivities + '?tab=hosted', CalendarPlus],
  ['活動草稿', betaDrafts, FilePenLine],
] as const;
const groups = [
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
  const from = betaPersonalReturn(location.state?.betaFrom, betaActivities);
  return <BetaShell legacy="/me"><div className="beta-personal beta-home">
    <BetaBack to={from === betaMe ? betaActivities : from} label={<h1>我的</h1>}>返回</BetaBack>
    {session.isPending ? <p role="status">正在確認帳號…</p> : session.isError ? <>
      <p role="alert">{errorText(session.error)}</p><BetaButton variant="secondary" onClick={() => void session.refetch()}>重新讀取</BetaButton>
    </> : viewer?.authenticated ? <Home viewer={viewer} key={viewer.scope} nicknameLabel={nicknameLabel}/> : <div className="beta-personal-guest"><UserRound className="icon"/><p>登入後可查看自己的活動、成分與帳號。</p><Link className="btn" to={betaLoginLink(betaMe)}>登入</Link></div>}
  </div></BetaShell>;
}

function AnimeSummary({viewer}:{viewer:Member}){
  const own=useQuery({queryKey:['private',viewer.scope,'anime'],staleTime:30000,retry:false,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/anime',{signal})});
  if(!own.isSuccess)return null;
  const entries=own.data.preferences.filter(p=>p.status!=='unknown'||p.liking>0||p.progress!==null);
  const watching=entries.filter(p=>p.status==='watching').length;
  return entries.length?<small>已標記 {entries.length} 部{watching>0&&' · 在看 '+watching+' 部'}</small>:null;
}

function SongSummary({viewer}:{viewer:Member}){
  const library=useQuery({queryKey:['private',viewer.scope,'personal-songs'],staleTime:30000,retry:false,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/songs',{signal})});
  if(!library.isSuccess||!library.data.songs.length)return null;
  const yes=library.data.songs.filter(s=>s.level==='yes').length;
  const partial=library.data.songs.length-yes;
  return <small>會唱 {yes} 首{partial>0&&' · 會部分 '+partial+' 首'}</small>;
}

function Home({viewer,nicknameLabel}:{viewer:Member;nicknameLabel:string}){
  const [params]=useSearchParams();
  const limit=Math.min(10000,Math.max(3,Number.parseInt(params.get('past')??'',10)||3));
  const feed=useBetaActivityFeed(viewer,1,'','all',limit);
  const first=feed.data?.pages[0];
  const ready=!!first?.agenda||!!first&&!feed.hasNextPage;
  const events=ready?feed.data!.pages.flatMap(p=>p.events):[];
  const upcoming=(first?.agenda??events).filter(attending).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const musicEvents=upcoming.filter(event=>event.myRegistration==='confirmed').slice(0,3);
  const source={betaFrom:betaMe};
  return <div className="beta-personal-groups">
      <div className="beta-personal-identity">
        <Avatar name={viewer.nickname} url={viewer.qq.avatarUrl} size={48}/>
        <div className="beta-identity-name"><strong>{viewer.nickname}</strong>
        <Link className="quiet" aria-label={nicknameLabel} to={betaMyProfile} state={{betaFrom:betaMe}}><Pencil className="icon"/>{nicknameLabel}</Link></div>
        <PersonalInbox viewer={viewer}/>
      </div>
      <div className="home-column">
      <div className="home-agenda">
      <PersonalAgenda viewer={viewer} feed={feed} upcoming={upcoming} ready={ready}/>
      <nav className="sheet beta-my-activities" aria-label="活動">
        {activities.map(([text,to,Icon])=><Link key={to} to={to} state={{betaFrom:betaMe}}><Icon className="icon"/>{text}</Link>)}
      </nav>
      </div>
      <PersonalHistory viewer={viewer} events={events} requested={limit} total={first?.agenda?first.total:undefined}
        ready={feed.isError||ready&&(!feed.hasNextPage||events.length>=limit)}
        retry={ready&&feed.isFetchNextPageError?()=>void feed.fetchNextPage():undefined}/>
      </div>
      <div className="home-column">
      <div className="home-likes">
        <section className="sheet home-interests" aria-label="我的喜好">
          <Link to={betaMyMusic} aria-label="我的成分" state={source}>
            <span className="home-art record-art"><Disc3 className="icon"/></span>
            <span><b>音樂</b>{viewer.musicAccess?.ready?<Favorites viewer={viewer}/>:<small>設定我的成分</small>}</span>
            <ChevronRight className="icon"/>
          </Link>
          <Link to={betaMyAnime} aria-label="我的番劇" state={source}>
            <span className="home-art anime-art"><MonitorPlay className="icon"/></span>
            <span><b>番劇</b><AnimeSummary viewer={viewer}/></span><ChevronRight className="icon"/>
          </Link>
        </section>
        <section className="sheet home-songs">
          <Link to="/beta/me/songs" aria-label="我的歌單" state={source}>
            <span className="home-art song-art"><ListMusic className="icon"/></span>
            <span><b>我的歌單</b><SongSummary viewer={viewer}/></span><ChevronRight className="icon"/>
          </Link>
          {musicEvents.map(event=><MyEventSongs key={event.id} viewer={viewer} id={event.id} title={event.title}/>)}
        </section>
      </div>
      <div className="home-settings">
      {groups.map(({ label, links }) => <section key={label}>
        <h2>{label}</h2>
        <nav className="sheet" aria-label={label}>{links.map(([text,to,Icon])=>
          <Link key={to} to={to} aria-label={text+(to.startsWith('/beta/')?'':'（舊版）')}
            state={to.startsWith('/beta/') ? { betaFrom: betaMe } : undefined} className="beta-personal-link">
            <Icon className="icon"/>
            <span className="beta-personal-copy">{text}</span>
            <span className="beta-personal-link-tail">{!to.startsWith('/beta/')&&<small>舊版</small>}<ChevronRight className="icon"/></span>
          </Link>)}</nav>
      </section>)}
      </div>
      </div>
    </div>;
}
