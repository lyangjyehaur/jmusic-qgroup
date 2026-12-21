import { BetaButton, BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { Field } from './beta-compatible-controls';
import type { Payer, Room, RosterPerson } from './settlement-controls';

export function BetaRoomFields<T extends Room>({rooms,people,payers,change,create,disabled}:{rooms:T[];people:RosterPerson[];payers:Payer[];change:(rooms:T[])=>void;create:()=>T;disabled:boolean}) {
  const edit=(id:string,patch:Partial<T>)=>change(rooms.map(room=>room.id===id?{...room,...patch}:room));
  const assigned=new Set(rooms.flatMap(room=>room.person_ids));
  return <div className="beta-room-fields">
    <div className="row"><h3>包間</h3><BetaButton variant="quiet" disabled={disabled||rooms.length>=50} onClick={()=>change([...rooms,create()])}>新增包間</BetaButton></div>
    {rooms.map((room,index)=><div className="beta-room-definition" key={room.id}>
      <Field label={'包間 '+(index+1)+' 名稱'}><BetaInput aria-label={'包間 '+(index+1)+' 名稱'} value={room.name} onChange={e=>edit(room.id,{name:e.target.value} as Partial<T>)}/></Field>
      <BetaSelect label={'包間 '+(index+1)+' 付款人'} value={room.payer_id} disabled={disabled}
        options={[["","請選擇付款人"],...payers.map(p=>[p.id,p.label] as const),...(room.payer_id&&!payers.some(p=>p.id===room.payer_id)?[[room.payer_id,'原付款人目前不可選，請核對'] as const]:[])]}
        onChange={payer_id=>edit(room.id,{payer_id} as Partial<T>)}/>
      <BetaButton variant="quiet" aria-label={'移除包間 '+(index+1)} onClick={()=>change(rooms.filter(r=>r.id!==room.id))}>移除</BetaButton>
      {room.person_ids.filter(id=>!people.some(p=>p.id===id)).map(id=><div key={id} role="alert">原人員 {id} 已不在名冊。<BetaButton variant="quiet" onClick={()=>edit(room.id,{person_ids:room.person_ids.filter(p=>p!==id)} as Partial<T>)}>移除原人員</BetaButton></div>)}
    </div>)}
    <section aria-label="人員安排">
      <div className="row"><h3>人員安排</h3><small>待分配 {people.filter(p=>!assigned.has(p.id)).length} 人</small></div>
      {people.length?people.map(person=><div className="beta-room-person" key={person.id}><span>{person.label}</span>
        <BetaSelect label={person.label+'的包間'} value={rooms.find(room=>room.person_ids.includes(person.id))?.id??''} disabled={disabled}
          options={[["","待分配"],...rooms.map((room,index)=>[room.id,room.name||'包間 '+(index+1)] as const)]}
          onChange={roomId=>change(rooms.map(room=>({...room,person_ids:room.id===roomId?[...room.person_ids.filter(id=>id!==person.id),person.id]:room.person_ids.filter(id=>id!==person.id)})))}/>
      </div>):<p>目前名冊沒有可分配人員。</p>}
    </section>
  </div>;
}
