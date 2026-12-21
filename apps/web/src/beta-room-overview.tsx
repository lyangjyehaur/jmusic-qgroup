import { useState } from 'react';
import { DoorOpen, UserRound, Users } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityRoomOverview } from '@qgroup/contracts';
import { BetaButton } from './beta-ui';
import { EmptyNotice, WarningNotice } from './shared';

type Overview=z.infer<typeof ActivityRoomOverview>;
function Members({people}:{people:Overview['unassigned']}){
  return <ul className="beta-room-members">{people.map(p=><li key={p.id} data-self={p.is_me||undefined}><span>{p.name}</span>
    {p.is_me?<small>我</small>:p.managed_guest?<small>我代報</small>:null}
    {['waiting','tentative','withdrawn'].includes(p.status)&&<small>{p.status==='waiting'?'候補':p.status==='tentative'?'待確認':'已退出'}</small>}
  </li>)}</ul>;
}
function Room({room,mine}:{room:Overview['rooms'][number];mine:boolean}){
  const [expanded,setExpanded]=useState(false);
  const members=room.people.filter(p=>!p.missing);
  const missing=room.people.length-members.length;
  const visible=expanded?members:members.slice(0,6);
  return <section className="beta-room-card" aria-label={room.name} data-mine={mine||undefined}>
    <header><DoorOpen className="icon"/><h3>{room.name} · {members.length} 人</h3>{mine&&<span className="beta-room-self">我的包間</span>}</header>
    <p className="beta-room-payer"><UserRound className="icon"/><span>店家付款／收款人：{room.payer_name}</span></p>
    {missing>0&&<p className="beta-room-missing">另有 {missing} 人已不在名冊，未計入人數。</p>}
    {members.length?<Members people={visible}/>:<p className="beta-workspace-note">尚無人員</p>}
    {members.length>6&&<BetaButton variant="quiet" className="beta-room-expand" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起人員':'查看全部 '+members.length+' 人'}</BetaButton>}
  </section>;
}
export function BetaRoomOverview({data}:{data:Overview}){
  const mine=data.rooms.find(r=>r.id===data.my_room_id);
  return <>
    {data.historical&&<WarningNotice>預分歷史的姓名與本人標示依目前名單顯示；已退出者顯示「名單已變更」。結算帳單保留發布時姓名。</WarningNotice>}
    {data.has_self&&data.rooms.length>0&&<div className="beta-my-room"><DoorOpen className="icon"/><div><small>我的包間</small><strong>{mine?.name??'待分配'}</strong></div>
      {data.self_waiting&&data.kind==='plan'&&<span>候補預分，不代表正式名額</span>}
    </div>}
    {!data.rooms.length?<EmptyNotice>{data.kind==='actual'?'這版結算沒有按包間分配。':'尚未安排包間。'}</EmptyNotice>:<div className="beta-room-grid">{data.rooms.map(room=><Room key={room.id} room={room} mine={room.id===data.my_room_id}/>)}</div>}
    {data.rooms.length>0&&data.unassigned.length>0&&<section className="beta-room-unassigned" aria-label="未分配人員"><h3><Users className="icon"/>待分配 · {data.unassigned.length} 人</h3><Members people={data.unassigned}/></section>}
    {data.rooms.length>0&&<p className="beta-workspace-note">{data.kind==='actual'?'以上是本版結算確認的實際包間。':'預分安排不代表正式名額或已經付款，最終按核對後的實際包間結算。'}</p>}
  </>;
}
