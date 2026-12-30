import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Check, Copy, ChevronDown, Ellipsis, ListFilter, ListChecks, Rows3, Mic2, Plus, Search, Settings2, Upload, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { scopedHttp } from './http';
import { duets, roomSingers } from './beta-duets';
import { useSongPhase, useWorkspaceSelf, WorkspaceAvatar } from './beta-workspace-loader';
import { BetaDialog } from './beta-dialog';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { BetaActions, Tabs, PopupMenu } from './beta-compatible-workspace';
import { EmptyNotice, WarningNotice } from './shared';
import { Link,useLocation,useSearchParams } from './router';
import { betaLoginLink } from './beta-navigation';
import type { Viewer, ActivityPlaylist, PlaylistCommand, SongLevel } from '@qgroup/contracts';
import type { z } from 'zod';

type Data=z.infer<typeof ActivityPlaylist>;
type Song=Data['songs'][number];
type Level=z.infer<typeof SongLevel>;
type Person=Data['people'][number];
const levels:readonly [Level,string][]=[['yes','會唱'],['partial','會部分'],['no','不會'],['unknown','未填']];
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().trim();
const status=(person:Person)=>person.status==='waiting'?'候補':person.status==='tentative'?'待確認':'';

function ReplyChoices({song,person,disabled,busy,onReply}:{song:Song;person:Person;disabled:boolean;busy:boolean;onReply:(level:Level)=>void}){
  const level=song.replies.find(r=>r.attendeeId===person.id)?.level??'unknown';
  return <div id={'reply-'+song.id} className="beta-song-choices" role="group" aria-label={'填寫 '+song.title+' 的會唱程度'}>
    {levels.slice(0,3).map(([value,text])=><BetaButton key={value} variant="plain" data-level={value} aria-pressed={value===level}
      disabled={disabled} focusableWhenDisabled={busy} title={value===level?'取消回覆，改為未填':text}
      onClick={()=>onReply(value===level?'unknown':value)}>{text}</BetaButton>)}
  </div>;
}

function Chorus({song,people}:{song:Song;people:Map<string,Person>}){
  const faces:Person[]=[];
  for(const r of song.replies){
    const person=people.get(r.attendeeId);
    if(person?.status==='confirmed'&&(r.wants||r.level==='yes'||r.level==='partial'))faces.push(person);
    if(faces.length===3)break;
  }
  const c=song.counts;
  return <>
    {!!faces.length&&<span className="faces">{faces.map(p=><WorkspaceAvatar key={p.id} person={p} size={20}/>)}</span>}
    {c.yes+c.partial+c.wants>0?<>{c.yes>0&&<span>{c.yes} 人會唱</span>}{c.partial>0&&<span>{c.partial} 人會部分</span>}{c.wants>0&&<span>{c.wants} 人想唱</span>}</>:
      <span>{c.no>0?c.no+' 人不會':'查看回覆'}</span>}
  </>;
}

function ReplyGroup({text,people,fold}:{text:string;people:Person[];fold:boolean}){
  const location=useLocation();
  const [open,setOpen]=useState(false);
  if(!people.length)return null;
  const collapsible=fold&&people.length>3;
  return <section aria-label={text+'的人員'}>
    <h4>{text}</h4>
    <div>
      {collapsible&&<BetaButton variant="quiet" aria-expanded={open} onClick={()=>setOpen(!open)}>
        {open?'收起':'查看 '+people.length+' 人'}<ChevronDown className="icon"/>
      </BetaButton>}
      {(!collapsible||open)&&<ul>{people.map(p=><li key={p.id}>
        <Link to={location.pathname+'#participant-'+encodeURIComponent(p.id)} state={{betaFrom:location.pathname+location.search}}>
          <WorkspaceAvatar person={p} size={22}/>{p.name}{status(p)&&<small>{status(p)}</small>}
        </Link>
      </li>)}</ul>}
    </div>
  </section>;
}

function Replies({song,people}:{song:Song;people:Person[]}){
  const replies=new Map(song.replies.map(r=>[r.attendeeId,r]));
  const wants=people.filter(p=>replies.get(p.id)?.wants);
  return <div className="beta-song-details" id={'song-detail-'+song.id}>
    <div className="beta-reply-totals">{levels.map(([level,text])=><span key={level}>{text}<b>{song.counts[level]}</b></span>)}<span>想唱<b>{song.counts.wants}</b></span></div>
    {song.counts.waitingYes+song.counts.waitingWants>0&&<p className="beta-workspace-note">候補：{song.counts.waitingYes} 人會唱 · {song.counts.waitingWants} 人想唱</p>}
    {people.length>0&&<div className="beta-reply-groups">
      <ReplyGroup text="想唱" people={wants} fold={false}/>
      {levels.map(([level,text])=><ReplyGroup key={level} text={text} fold={level==='no'||level==='unknown'}
        people={people.filter(p=>(replies.get(p.id)?.level??'unknown')===level)}/>)}
    </div>}
  </div>;
}

function PlaylistSections({mode,count,children,onChange}:{mode:string;count:number;children:ReactNode;onChange:(value:string)=>void}){
  if(!count&&mode!=='proposals')return <>{children}</>;
  return <Tabs label="歌單檢視" listClassName="beta-playlist-sections" value={mode==='proposals'?'proposals':'songs'} onChange={onChange}
    items={[{value:'songs',label:'歌曲'},{value:'proposals',label:'候選投稿',count}]}>{children}</Tabs>;
}

export function BetaPlaylistView({viewer,data,authenticated,own,person,mode,setMode,personId,setPersonId,filter:initialFilter,setFilter:resetFilter,disabled,locked,busy,dirty,feedback,cover,openEditor,openImport,openSettings,openCopy,action,reply,edit}:{
  viewer:Viewer;data:Data;authenticated:boolean;own:Person[];person?:Person;mode:string;setMode:(value:string)=>void;personId:string;setPersonId:(value:string)=>void;
  filter:string;setFilter:(value:string)=>void;disabled:boolean;locked:boolean;busy:boolean;dirty:boolean;feedback:ReactNode;cover:(song:Song)=>ReactNode;
  openEditor:()=>void;openImport:()=>void;openSettings:()=>void;openCopy:()=>void;action:(input:z.infer<typeof PlaylistCommand>)=>void;
  reply:(song:Song,patch:{level?:Level;wants?:boolean})=>void;edit:(song:Song)=>void;
}){
  const [arranging,setArranging]=useState(false),[removing,setRemoving]=useState<Song|null>(null);
  const location=useLocation(),[params,setParams]=useSearchParams(),self=useWorkspaceSelf();
  const pair=params.get('pair'),expanded=params.get('track'),mix=params.get('mix');
  const rooms=useQuery({queryKey:['private',viewer.scope,'room-overview',data.id],
    enabled:!!self&&authenticated&&data.enabled&&person?.id===self&&!pair,
    retry:false,refetchOnMount:'always',refetchInterval:60000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id:data.id},signal})});
  const room=authenticated&&self&&person?.id===self&&rooms.isSuccess&&rooms.isFetchedAfterMount?roomSingers(data,rooms.data,self):null;
  const filter=pair?'pair':mix&&['room','together','mine','known','unanswered','nobody'].includes(mix)?mix:initialFilter;
  const [query,setQuery]=useState(()=>params.get('songq')??''),[searching,setSearching]=useState(()=>!!params.get('songq'));
  const sameRoom=filter==='room',duet=filter==='together'||filter==='pair'||sameRoom;
  const compact=!arranging&&mode==='mine'&&(duet||params.get('density')==='compact'||
    (!params.has('density')&&filter==='all'&&data.songs.filter(s=>s.status==='selected').length>10));
  function toggleLayout(){
    const next=new URLSearchParams(params);
    next.set('density',compact?'full':'compact');
    replace(next);
  }
  function clearQuery(){
    setQuery('');
    if(params.has('songq')){const next=new URLSearchParams(params);next.delete('songq');replace(next);}
  }
  const songTrigger=useRef<HTMLElement|null>(null);
  function replace(next:URLSearchParams){setParams(next,{replace:true,state:location.state,preventScrollReset:true});}
  function setExpanded(id:string|null){
    const next=new URLSearchParams(params);
    if(id)next.set('track',id);else next.delete('track');
    if(query)next.set('songq',query);else next.delete('songq');
    replace(next);
  }
  function setFilter(value:string,clear=false){
    const next=new URLSearchParams(params);
    next.delete('pair');next.delete('track');if(value==='unanswered'&&params.get('density')==='compact')next.delete('density');if(clear)next.delete('songq');
    if(value==='all')next.delete('mix');else next.set('mix',value);
    resetFilter('all');replace(next);
  }
  const removeTrigger=useRef<HTMLElement|null>(null);
  const heading=useRef<HTMLHeadingElement|null>(null);
  const selected=data.songs.filter(s=>s.status==='selected'),proposed=data.songs.filter(s=>s.status==='proposed');
  const activeMode=mode==='mine'&&!person?'stats':mode;
  const people=new Map(data.people.map(p=>[p.id,p]));
  const replied=(song:Song)=>song.replies.find(r=>r.attendeeId===person?.id);
  const answered=selected.filter(s=>replied(s)?.level&&replied(s)?.level!=='unknown').length;
  const partner=pair?people.get(pair):null;
  const matched=sameRoom?(room?.songs??[]):pair?duets(data,self,pair):filter==='together'?duets(data,person?.id):selected;
  const track=expanded&&data.enabled?selected.find(s=>s.id===expanded):undefined;
  const canAnswer=person&&(!(pair||sameRoom)||person.id===self);
  const displayed=matched.map((song,index)=>({song,index})).filter(({song:s})=>(filter==='nobody'?s.counts.yes+s.counts.partial===0:filter==='known'?replied(s)?.level==='yes':filter==='mine'?!!replied(s)?.wants:filter==='unanswered'?(!replied(s)||replied(s)?.level==='unknown'):true)
    &&normalize(s.title+' '+s.artist+' '+s.version).includes(normalize(query)));
  const nextTrack=track&&displayed.find(row=>row.index>matched.indexOf(track))?.song;
  const jump=useRef<{id:string;index:number}|null>(null);
  useEffect(()=>{
    if(!jump.current||busy||disabled)return;
    if(filter!=='unanswered'){jump.current=null;return;}
    const {id,index}=jump.current;
    if(displayed.some(item=>item.song.id===id))return;
    jump.current=null;
    const target=displayed[Math.min(index,displayed.length-1)];
    const button=target&&document.getElementById('reply-'+target.song.id)?.querySelector('button');
    (button||heading.current)?.focus({preventScroll:true});
    button?.scrollIntoView({block:'nearest'});
  },[displayed,busy,disabled,filter]);
  const phase=useSongPhase(), live=phase==='ongoing', finished=phase==='ended';
  const filters:readonly (readonly [string,string])[]=[['all','全部'],...(person?[['unanswered','待填'],['mine','想唱'],['together','一起唱'],['known','會唱']] as const:[]),['nobody','沒人會唱']];
  useEffect(()=>{if(removing&&!data.songs.some(s=>s.id===removing.id)){removeTrigger.current=heading.current;setRemoving(null);}},[data.songs,removing]);
  function changeMode(value:string){
    if(value==='proposals'||activeMode==='proposals')setFilter('all');
    setMode(value);setArranging(false);
  }
  return <>
    <header className="beta-playlist-header">
      <h2 ref={heading} tabIndex={-1}>
        {arranging?'編排歌單':person&&activeMode==='mine'&&data.enabled&&selected.length>0?
          <span className="beta-song-progress" role="status">
            <svg viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="11" stroke="var(--line)"/>
              <circle cx="14" cy="14" r="11" pathLength="1" stroke="var(--active)" strokeDasharray="1" strokeDashoffset={1-answered/selected.length} transform="rotate(-90 14 14)"/>
            </svg>
            {answered===selected.length&&<Check className="icon"/>}
            <span>已填 <strong>{answered} / {selected.length}</strong> 首</span>
          </span>:<>歌單 <small>{selected.length} 首</small></>}
      </h2>
      <div className="beta-workspace-actions">
        {data.enabled&&selected.length>0&&activeMode!=='proposals'&&!arranging&&<BetaButton variant="icon" aria-label="搜尋歌單" aria-expanded={searching} onClick={()=>{setSearching(!searching);clearQuery();}}><Search className="icon"/></BetaButton>}
        {arranging?<BetaButton onClick={()=>setArranging(false)}>完成編排</BetaButton>:<>
          {!data.enabled&&data.canManage&&<BetaButton disabled={locked||!!data.blocker} onClick={()=>action({command:'settings',revision:data.revision,enabled:true,locked:data.locked})}>啟用歌單</BetaButton>}
          {data.enabled&&(data.canManage||data.canSuggest)&&<BetaButton disabled={disabled} onClick={openEditor}><Plus className="icon"/>{dirty?'繼續草稿':data.canManage?'新增歌曲':'投稿歌曲'}</BetaButton>}
          {(data.canManage||(data.enabled&&data.canSuggest))&&<BetaActions label="更多歌單操作">
            {data.enabled&&(data.canManage||data.canSuggest)&&<BetaButton variant="quiet" disabled={disabled} onClick={openImport}><Upload className="icon"/>匯入歌單</BetaButton>}
            {data.canManage&&data.enabled&&selected.length>0&&activeMode!=='proposals'&&<BetaButton variant="quiet" disabled={disabled} onClick={()=>{setArranging(true);setFilter('all',true);setSearching(false);setQuery('');}}><ListFilter className="icon"/>編排歌單</BetaButton>}
            {data.canManage&&data.enabled&&<BetaButton variant="quiet" disabled={disabled} onClick={openCopy}><Copy className="icon"/>複製歌單</BetaButton>}
            {data.canManage&&<BetaButton variant="quiet" onClick={openSettings}><Settings2 className="icon"/>歌單設定</BetaButton>}
          </BetaActions>}
        </>}
      </div>
    </header>
    {!removing&&!track&&feedback}
    {data.blocker&&<WarningNotice>{data.blocker}</WarningNotice>}
    {data.enabled&&data.locked&&!data.blocker&&<WarningNotice>歌單已鎖定，暫停投稿與回覆。</WarningNotice>}
    {!data.enabled?<EmptyNotice>這場活動尚未啟用歌單。</EmptyNotice>:<>
      {!authenticated&&<WarningNotice><Link to={betaLoginLink('/beta/activities/'+encodeURIComponent(data.id)+'?view=songs')}>登入</Link>並報名後可投稿與填寫會唱程度。</WarningNotice>}
      {authenticated&&!own.length&&!data.canManage&&<WarningNotice>本人或同行報名後可投稿與填寫回覆。</WarningNotice>}
      <PlaylistSections mode={activeMode} count={proposed.length} onChange={value=>changeMode(value==='songs'?(person?'mine':'stats'):'proposals')}>
        {activeMode==='proposals'?<section className="beta-song-proposals" aria-label="候選投稿">
          {!proposed.length?<EmptyNotice>暫無投稿。{data.canManage?'報名者投稿後，可在這裡採納。':'投稿歌曲後，等待發起者採納。'}</EmptyNotice>:proposed.map(s=><article className="beta-song-row" key={s.id}>
            <div className="beta-song-identity">{cover(s)}<div><h3>{s.title}</h3>{(s.artist||s.version)&&<p>{[s.artist,s.version].filter(Boolean).join(' · ')}</p>}{s.submittedBy&&<small>{s.submittedBy} 投稿</small>}</div></div>
            <div className="beta-song-proposal-actions">{data.canManage&&<BetaButton disabled={disabled} onClick={()=>action({command:'decide',revision:data.revision,songId:s.id,selected:true})}>採納</BetaButton>}
              {s.canRemove&&<BetaButton variant="quiet" disabled={disabled} onClick={()=>action({command:'remove',revision:data.revision,songId:s.id})}>{data.canManage?'略過':'撤回'}</BetaButton>}</div>
          </article>)}
        </section>:<>
          {!arranging&&selected.length>0&&<>
            {!pair&&!sameRoom&&person&&activeMode==='mine'&&own.length>1&&<BetaSelect label="替誰填寫" value={personId||person.id} disabled={locked} options={own.map(p=>[p.id,p.name+(status(p)?'（'+status(p)+'）':'')] as const)} onChange={setPersonId}/>}
            {searching&&<div className="beta-song-search"><Search className="icon"/><BetaInput aria-label="在歌單中搜尋" placeholder="歌名或歌手" autoFocus value={query} onChange={e=>setQuery(e.target.value)}/><BetaButton variant="icon" aria-label="清除歌單搜尋" onClick={clearQuery}><X className="icon"/></BetaButton></div>}
            <div className="beta-song-toolbar">
              {pair?<BetaButton variant="quiet" className="duet-chip" onClick={()=>setFilter('all')} aria-label="取消兩人篩選">
                {partner&&<WorkspaceAvatar person={partner} size={24}/>}{partner?'和'+partner.name+'都會唱':'兩人都會唱'} · {matched.length} 首<X className="icon"/>
              </BetaButton>:<div className="beta-song-filters"  role="group" aria-label="篩選歌曲">
                {filters.filter(([value])=>!person||value===filter||value==='all'||value==='mine'||value==='together'||value===(finished?'known':'unanswered')).sort(([a],[b])=>live?Number(b==='mine')-Number(a==='mine'):0).map(([value,text])=><BetaButton key={value} variant="plain" aria-label={value==='known'?'我會唱':undefined} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{text}{value==='unanswered'&&selected.length>answered&&<small aria-hidden="true"> {selected.length-answered}</small>}</BetaButton>)}
                {person&&<PopupMenu title={<Ellipsis className="icon"/>} label="更多歌曲篩選"><div className="beta-song-menu">
                  {filters.filter(([value])=>value==='nobody'||value===(finished?'unanswered':'known')).map(([value,text])=>
                    <BetaButton key={value} variant="quiet" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{value==='known'?'我會唱':text}</BetaButton>)}
                </div></PopupMenu>}
              </div>}
              <div className="song-layout">
              {!pair&&(room||sameRoom)&&<BetaButton variant="quiet" className="song-room-toggle" data-live={live||undefined} aria-pressed={sameRoom}
                onClick={()=>{if(!sameRoom)setMode('mine');setFilter(sameRoom?'all':'room');}}>同房一起唱{room&&<small aria-hidden="true">{room.songs.length}</small>}</BetaButton>}
              {person&&!duet&&activeMode==='mine'&&<BetaButton variant="quiet" className="beta-song-stats-toggle" aria-label="精簡歌曲列表" aria-pressed={compact} title={compact?'逐首填寫':'精簡歌曲列表'} onClick={toggleLayout}>
                {compact?<ListChecks className="icon"/>:<Rows3 className="icon"/>}<span>{compact?'逐首填寫':'精簡'}</span></BetaButton>}
              {person&&!sameRoom&&<BetaButton variant="quiet" className="beta-song-stats-toggle" aria-label="回覆統計" title="回覆統計" aria-pressed={activeMode==='stats'}
                onClick={()=>changeMode(activeMode==='stats'?'mine':'stats')}><ChartNoAxesColumn className="icon"/><span>統計</span></BetaButton>}</div>
            </div>
            {sameRoom&&room&&matched.length>0&&<p className="duet-tip">{room.name} · {room.ids.size} 人 · 同房有人會唱，也在你的想唱或會唱清單裡</p>}
            {filter==='together'&&<p className="duet-tip">依想唱、會唱、會部分排列，只顯示另有正式參加者會唱的歌曲。</p>}
          </>}
          {!selected.length?<EmptyNotice>尚無歌曲。{data.canManage?'新增歌曲或採納投稿後即可填寫回覆。':'可先投稿想唱的歌曲。'}</EmptyNotice>:sameRoom&&!room?<EmptyNotice>{rooms.isFetching?'正在核對包間…':rooms.isError?<BetaButton variant="quiet" onClick={()=>void rooms.refetch()}>重新讀取包間</BetaButton>:'目前沒有可用的本人分房資料。'}</EmptyNotice>:!displayed.length?<EmptyNotice>{query?'沒有符合篩選條件的歌曲。':pair?'目前沒有兩人都會唱的歌。':sameRoom?<>{room?.name}還沒有能一起唱的歌。
            <BetaButton variant="quiet" onClick={()=>setFilter(answered<selected.length&&!disabled?'unanswered':'all')}>
              {answered<selected.length&&!disabled?'填寫剩下 '+(selected.length-answered)+' 首':'查看全部歌曲'}
            </BetaButton></>:filter==='together'?'暫時沒有共同曲目。填寫會唱程度後，再回來看看。':filter==='unanswered'?'都填好了。':filter==='mine'?'點歌曲旁的麥克風，標記你想唱的歌。':'沒有符合篩選條件的歌曲。'}</EmptyNotice>:<div className="sheet beta-song-list">{displayed.map(({song,index})=>{
            const mine=replied(song),counts=song.counts,isExpanded=expanded===song.id;
            const openTrack=(button:HTMLElement)=>{songTrigger.current=button;setExpanded(song.id);};
            return <article data-compact={compact&&activeMode==='mine'||undefined} className="beta-song-row"  key={song.id} aria-busy={busy}>
              <div className="beta-song-identity">
                {arranging&&<span className="beta-song-position" aria-label={'第 '+(index+1)+' 首'}>{String(index+1).padStart(2,'0')}</span>}
                {cover(song)}
                <div><h3>{arranging?song.title:<BetaButton variant="plain" id={'song-title-'+song.id} aria-haspopup="dialog" onClick={e=>openTrack(e.currentTarget)}>{song.title}</BetaButton>}</h3>
                  {(compact||song.artist||song.version||song.durationMs!=null)&&<p>{[song.artist,song.version,sameRoom?'同房 '+song.replies.filter(r=>room?.ids.has(r.attendeeId)&&r.attendeeId!==self&&r.level==='yes').length+' 人會唱':compact?counts.yes+' 人會唱':song.durationMs==null?'':Math.floor(song.durationMs/60000)+':'+String(Math.floor(song.durationMs/1000)%60).padStart(2,'0')].filter(Boolean).join(' · ')}</p>}
                </div>
              </div>
              {data.canManage&&<PopupMenu key={song.id+':'+data.revision} title={<Ellipsis className="icon"/>} label={'管理 '+song.title}><div className="beta-song-menu">
                <BetaButton variant="quiet" disabled={disabled} onClick={()=>edit(song)}>修正資料</BetaButton>
                <BetaButton variant="quiet" disabled={disabled} onClick={e=>{removeTrigger.current=e.currentTarget;setRemoving(song);}}>移除歌曲</BetaButton>
              </div></PopupMenu>}
              {arranging?<div className="beta-song-row-actions">
                <BetaButton variant="icon" aria-label={'上移 '+song.title} disabled={disabled||index===0||filter!=='all'||!!query} onClick={()=>action({command:'move',revision:data.revision,songId:song.id,direction:'up'})}><ArrowUp className="icon"/></BetaButton>
                <BetaButton variant="icon" aria-label={'下移 '+song.title} disabled={disabled||index===selected.length-1||filter!=='all'||!!query} onClick={()=>action({command:'move',revision:data.revision,songId:song.id,direction:'down'})}><ArrowDown className="icon"/></BetaButton>
              </div>:<>
                <BetaButton variant="plain" className="beta-song-summary" aria-label={'查看 '+song.title+' 的回覆'} aria-expanded={isExpanded}
                  aria-controls={isExpanded?'song-detail-'+song.id:undefined} aria-haspopup="dialog" onClick={e=>openTrack(e.currentTarget)}>
                  {compact&&activeMode==='mine'?<>
                    <span className="faces">{song.replies.filter(r=>r.level==='yes'&&(!sameRoom||r.attendeeId!==self&&room?.ids.has(r.attendeeId))&&people.get(r.attendeeId)?.status==='confirmed').slice(0,3).map(r=><WorkspaceAvatar key={r.attendeeId} person={people.get(r.attendeeId)!} size={21}/>)}</span>
                    {mine?.wants?'想唱':!mine||mine.level==='unknown'?'待填':levels.find(([level])=>level===mine.level)?.[1]}
                  </>:activeMode==='mine'?<Chorus song={song} people={people}/>:<>
                    <span><b>{counts.yes}</b> 會唱</span><span><b>{counts.partial}</b> 會部分</span><span><b>{counts.wants}</b> 想唱</span>
                  </>}<ChevronDown className="icon"/>
                </BetaButton>
                {activeMode==='mine'&&canAnswer&&<div className="beta-song-row-actions">
                  {!compact&&<ReplyChoices song={song} person={person} disabled={disabled} busy={busy} onReply={level=>{
                    if(filter==='unanswered')jump.current={id:song.id,index:displayed.findIndex(item=>item.song.id===song.id)};
                    reply(song,{level});
                  }}/> }
                  <BetaButton variant="plain" className="beta-song-wants" aria-label={'想唱 '+song.title} aria-pressed={mine?.wants??false}
                    disabled={disabled} focusableWhenDisabled={busy} onClick={()=>reply(song,{wants:!mine?.wants})}><Mic2 className="icon"/>{!compact&&'想唱'}</BetaButton>
                </div>}
              </>}

            </article>;
          })}</div>}
        </>}
      </PlaylistSections>
    </>}
    {track&&<BetaDialog className="song-popup" title={track.title} closeLabel="關閉歌曲回覆" locked={busy} returnFocus={songTrigger} onClose={()=>setExpanded(null)}
      footer={<>{nextTrack&&<BetaButton variant="quiet" disabled={busy} onClick={()=>{
          const button=document.getElementById('song-title-'+nextTrack.id);
          if(button)songTrigger.current=button;
          setExpanded(nextTrack.id);
        }}>下一首</BetaButton>}
        <BetaButton disabled={busy} onClick={()=>setExpanded(null)}>完成</BetaButton></>}>
      <div className="beta-song-identity">{cover(track)}<div>{[track.artist,track.version].filter(Boolean).join(' · ')}</div></div>
      {feedback}
      {(data.blocker||data.locked)&&<WarningNotice>{data.blocker||'歌單已鎖定，暫停投稿與回覆。'}</WarningNotice>}
      {canAnswer&&<><div className="row"><h3>{person.id===self?'我的回覆':person.name+'的回覆'}</h3>
        <BetaButton variant="plain" className="beta-song-wants" aria-pressed={!!replied(track)?.wants} disabled={disabled} onClick={()=>reply(track,{wants:!replied(track)?.wants})}>
          <Mic2 className="icon"/>{replied(track)?.wants?'已標記想唱':'想唱'}
        </BetaButton></div>
        <div className="beta-song-choices" role="group" aria-label="會唱程度">
          {[...levels].reverse().map(([value,label])=><BetaButton variant="plain" key={value} disabled={disabled}
            aria-pressed={(replied(track)?.level??'unknown')===value} onClick={()=>reply(track,{level:value})}>{value==='unknown'?'待填':label}</BetaButton>)}
        </div></>}
      {finished&&authenticated&&!busy&&<Link className="quiet save-track" state={{betaFrom:location.pathname+location.search}} to={'/beta/me/songs?'+new URLSearchParams({event:data.id,track:track.id})}><Plus className="icon"/>加入我的歌單</Link>}
      <Replies song={track} people={data.people}/>
    </BetaDialog>}
    {removing&&<BetaDialog title="移除歌曲" closeLabel="關閉移除歌曲" locked={busy} returnFocus={removeTrigger} onClose={()=>setRemoving(null)}>
      <p><strong>{removing.title}</strong>將不再列於歌單。</p>{feedback}<div className="beta-workspace-actions"><BetaButton variant="quiet" disabled={busy} onClick={()=>setRemoving(null)}>取消</BetaButton><BetaButton disabled={disabled} onClick={()=>action({command:'remove',revision:data.revision,songId:removing.id})}>確認移除</BetaButton></div>
    </BetaDialog>}
  </>;
}
