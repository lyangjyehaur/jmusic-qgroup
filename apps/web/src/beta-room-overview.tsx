import { useState } from 'react';
import { ChevronDown, DoorOpen, Users, ListMusic, Search, X } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityRoomOverview } from '@qgroup/contracts';
import { Link, useLocation } from './router';
import { songLink } from './beta-duets';
import { BetaButton, BetaInput } from './beta-ui';
import { WorkspaceAvatar, useRoomPeers, useRemovedWorkspacePeople } from './beta-workspace-loader';
import { EmptyNotice, WarningNotice } from './shared';

type Overview=z.infer<typeof ActivityRoomOverview>;

function Members({people,compact,connect,query=''}:{compact?:boolean;connect?:boolean;people:Overview['unassigned'];query?:string}){
  const [expanded,setExpanded]=useState(false);
  const limit=compact?3:6;
  const location=useLocation(),peers=useRoomPeers();
  const preview=people.slice(0,limit);
  const match=(p:Overview['unassigned'][number])=>!!query&&normalize(p.name).includes(query);
  const self=people.find(p=>p.is_me);
  if(self&&!preview.includes(self))preview[limit-1]=self;
  return <>
    <ul className="beta-room-members">{(expanded||query?people:preview).map(p=>{const peer=connect&&peers.get(p.id);return <li key={p.id} data-match={match(p)||undefined}>
      <WorkspaceAvatar person={p} size={30}/>
      <div>{peer?<Link className="room-peer" to={'/beta/people/'+encodeURIComponent(peer.profileId)} state={{betaFrom:location.pathname+location.search}}>
        <b>{p.name}</b><span>{peer.shared.slice(0,2).join(' · ')}</span></Link>:p.name}
        {p.is_me?<small>我</small>:p.managed_guest?<small>我代報</small>:null}
        {['waiting','tentative','withdrawn'].includes(p.status)&&<small>{p.status==='waiting'?'候補':p.status==='tentative'?'待確認':'已退出'}</small>}
      </div>
    </li>})}</ul>
    {!query&&people.length>limit&&<BetaButton variant="quiet" className="beta-room-expand" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?'收起人員':'查看全部 '+people.length+' 人'}<ChevronDown className="icon"/>
    </BetaButton>}
  </>;
}

const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().trim();

function Room({room,mine,query,songs,compact,connect}:{compact:boolean;connect:boolean;room:Overview['rooms'][number];mine:boolean;query:string;songs?:string}){
  const location=useLocation();
  const members=room.people.filter(p=>!p.missing);
  const missing=room.people.length-members.length;
  return <section className="sheet beta-room-card" aria-label={room.name} data-mine={mine||undefined}>
    <header><DoorOpen className="icon"/><h3>{room.name} <small>· {members.length} 人</small></h3>{mine&&<span className="beta-room-self">我的包間</span>}</header>
    {members.length?<Members people={members} compact={compact} connect={connect} query={query}/>:<p className="beta-workspace-note">尚無人員</p>}
    {songs&&<Link className="room-songs" to={songs} state={location.state}><ListMusic className="icon"/>同房一起唱</Link>}
    <footer>
      <p className="beta-room-payer">店家付款／收款人 <strong>{room.payer_name}</strong></p>
      {missing>0&&<p className="beta-room-missing">另有 {missing} 人已不在名冊，未計入人數。</p>}
    </footer>
  </section>;
}

export function BetaRoomOverview({data,hasPlaylist}:{data:Overview;hasPlaylist?:boolean}){
  const [search,setSearch]=useState('');
  const query=normalize(search);
  const removed=useRemovedWorkspacePeople();
  const unassigned=data.unassigned.filter(person=>!removed.has(person.id));
  const mine=data.rooms.find(r=>r.id===data.my_room_id);
  const ordered=mine?[mine,...data.rooms.filter(room=>room!==mine)]:data.rooms;
  const visible=ordered.filter(r=>normalize(r.name).includes(query)||r.people.some(p=>!p.missing&&normalize(p.name).includes(query)));
  const showPending=unassigned.some(person=>normalize(person.name).includes(query));
  const waiting=data.has_self&&!mine&&data.rooms.length>0;
  const pending=showPending&&unassigned.length>0&&data.rooms.length>0&&<section className="beta-room-unassigned" aria-label="未分配人員">
    <header><Users className="icon"/><h3>待分配 · {unassigned.length} 人</h3></header>
    <Members people={unassigned} query={query}/>
  </section>;
  return <>
    {data.historical&&<WarningNotice>預分歷史的姓名與本人標示依目前名單顯示，結算帳單保留發布時姓名。</WarningNotice>}
    {waiting&&<p className="beta-room-waiting">我的包間尚待分配</p>}
    {data.self_waiting&&data.kind==='plan'&&<p className="beta-room-waiting">候補預分，不代表正式名額。</p>}
    {(ordered.length>1||!!search||ordered.some(r=>r.people.length>6))&&<div className="beta-room-search room-lookup">
      <Search className="icon"/><BetaInput aria-label="找人或包間" placeholder="找人或包間" value={search} onChange={e=>setSearch(e.target.value)}/>
      {search&&<BetaButton variant="icon" aria-label="清除搜尋" onClick={()=>setSearch('')}><X className="icon"/></BetaButton>}
    </div>}
    {query&&!visible.length&&!pending&&<p role="status">沒有符合的人員或包間。</p>}
    {waiting&&pending}
    {!ordered.length?<EmptyNotice>{data.kind==='actual'?'這版結算沒有按包間分配。':'尚未安排包間。'}</EmptyNotice>:
      <div className="beta-room-grid">{visible.map(room=><Room key={room.id} room={room} compact={!!mine&&room!==mine} connect={room===mine&&!data.historical&&data.has_self&&room.people.some(p=>p.is_me&&!p.missing&&p.status==="confirmed")} mine={room===mine} query={query}
        songs={room===mine&&hasPlaylist&&data.has_self&&!data.historical&&room.people.some(p=>p.is_me&&!p.missing&&p.status==='confirmed')?songLink(data.id)+'&mix=room':undefined}/>)}</div>}
    {!waiting&&pending}
    {ordered.length>0&&data.kind==='plan'&&<p className="beta-workspace-note">預分不代表正式名額或已付款，結算以實際包間為準。</p>}
  </>;
}
