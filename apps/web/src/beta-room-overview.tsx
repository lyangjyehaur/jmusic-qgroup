import { useState } from 'react';
import { ChevronDown, DoorOpen, Users } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityRoomOverview } from '@qgroup/contracts';
import { BetaButton } from './beta-ui';
import { WorkspaceAvatar, useRemovedWorkspacePeople } from './beta-workspace-loader';
import { EmptyNotice, WarningNotice } from './shared';

type Overview=z.infer<typeof ActivityRoomOverview>;

function Members({people}:{people:Overview['unassigned']}){
  const [expanded,setExpanded]=useState(false);
  const preview=people.slice(0,6);
  const self=people.find(p=>p.is_me);
  if(self&&!preview.includes(self))preview[5]=self;
  return <>
    <ul className="beta-room-members">{(expanded?people:preview).map(p=><li key={p.id}>
      <WorkspaceAvatar person={p} size={30}/>
      <div>{p.name}
        {p.is_me?<small>我</small>:p.managed_guest?<small>我代報</small>:null}
        {['waiting','tentative','withdrawn'].includes(p.status)&&<small>{p.status==='waiting'?'候補':p.status==='tentative'?'待確認':'已退出'}</small>}
      </div>
    </li>)}</ul>
    {people.length>6&&<BetaButton variant="quiet" className="beta-room-expand" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?'收起人員':'查看全部 '+people.length+' 人'}<ChevronDown className="icon"/>
    </BetaButton>}
  </>;
}

function Room({room,mine}:{room:Overview['rooms'][number];mine:boolean}){
  const members=room.people.filter(p=>!p.missing);
  const missing=room.people.length-members.length;
  return <section className="sheet beta-room-card" aria-label={room.name} data-mine={mine||undefined}>
    <header><DoorOpen className="icon"/><h3>{room.name} <small>· {members.length} 人</small></h3>{mine&&<span className="beta-room-self">我的包間</span>}</header>
    {members.length?<Members people={members}/>:<p className="beta-workspace-note">尚無人員</p>}
    <footer>
      <p className="beta-room-payer">店家付款／收款人 <strong>{room.payer_name}</strong></p>
      {missing>0&&<p className="beta-room-missing">另有 {missing} 人已不在名冊，未計入人數。</p>}
    </footer>
  </section>;
}

export function BetaRoomOverview({data}:{data:Overview}){
  const removed=useRemovedWorkspacePeople();
  const unassigned=data.unassigned.filter(person=>!removed.has(person.id));
  const mine=data.rooms.find(r=>r.id===data.my_room_id);
  const ordered=mine?[mine,...data.rooms.filter(room=>room!==mine)]:data.rooms;
  const waiting=data.has_self&&!mine&&data.rooms.length>0;
  const pending=unassigned.length>0&&data.rooms.length>0&&<section className="beta-room-unassigned" aria-label="未分配人員">
    <header><Users className="icon"/><h3>待分配 · {unassigned.length} 人</h3></header>
    <Members people={unassigned}/>
  </section>;
  return <>
    {data.historical&&<WarningNotice>預分歷史的姓名與本人標示依目前名單顯示，結算帳單保留發布時姓名。</WarningNotice>}
    {waiting&&<p className="beta-room-waiting">我的包間尚待分配</p>}
    {data.self_waiting&&data.kind==='plan'&&<p className="beta-room-waiting">候補預分，不代表正式名額。</p>}
    {waiting&&pending}
    {!ordered.length?<EmptyNotice>{data.kind==='actual'?'這版結算沒有按包間分配。':'尚未安排包間。'}</EmptyNotice>:
      <div className="beta-room-grid">{ordered.map(room=><Room key={room.id} room={room} mine={room===mine}/>)}</div>}
    {!waiting&&pending}
    {ordered.length>0&&data.kind==='plan'&&<p className="beta-workspace-note">預分不代表正式名額或已付款，結算以實際包間為準。</p>}
  </>;
}
