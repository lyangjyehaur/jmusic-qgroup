import { useEffect, useState } from 'react';
import { Check, ChevronDown, Plus, Search, Trash2, Users, Undo2 } from 'lucide-react';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaCheckbox, BetaSelect } from './beta-fields';
import { WorkspaceAvatar, useRemovedWorkspacePeople } from './beta-workspace-loader';
import { Field } from './beta-compatible-controls';
import type { Payer, Room, RosterPerson } from './settlement-controls';

export function BetaRoomFields<T extends Room>({rooms,people,payers,change,create,disabled}:{rooms:T[];people:RosterPerson[];payers:Payer[];change:(rooms:T[])=>void;create:()=>T;disabled:boolean}) {
  const removed=useRemovedWorkspacePeople();
  const [activeId,setActiveId]=useState(rooms[0]?.id??''),[filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[selected,setSelected]=useState<string[]>([]),[destination,setDestination]=useState(''),[removing,setRemoving]=useState('');
  const [lastMove,setLastMove]=useState<{before:string[][];after:string;count:number;to:string}|null>(null);
  const layout=JSON.stringify(rooms.map(r=>[r.id,r.person_ids]));
  const [batch,setBatch]=useState(false);
  const [settingsOpen,setSettingsOpen]=useState(()=>!window.matchMedia('(max-width:730px)').matches);
  const active=rooms.find(room=>room.id===activeId)??rooms[0],activeIndex=active?rooms.indexOf(active):-1;
  const roster=new Set(people.map(person=>person.id));
  const count=(room:Room)=>room.person_ids.filter(id=>roster.has(id)).length;
  const assigned=new Set(rooms.flatMap(room=>room.person_ids));
  // Start with unassigned people, but keep each row in place while editing.
  const [initiallyAssigned]=useState(()=>assigned);
  // Keep existing assignments and the full roster for room/payer reconciliation.
  const candidates=people.filter(p=>!removed.has(p.id)||assigned.has(p.id));
  const candidateIds=new Set(candidates.map(p=>p.id)),chosen=selected.filter(id=>candidateIds.has(id));
  const pending=candidates.filter(p=>!assigned.has(p.id)).length;
  const roomFor=(id:string)=>rooms.find(room=>room.person_ids.includes(id));
  const edit=(id:string,patch:Partial<T>)=>change(rooms.map(room=>room.id===id?{...room,...patch}:room));
  function assign(ids:string[],roomId:string){
    const allowed=ids.filter(id=>candidateIds.has(id)&&(roomFor(id)?.id??'')!==roomId);
    if(!allowed.length||roomId&&!rooms.some(r=>r.id===roomId))return;
    const next=rooms.map(room=>({...room,person_ids:[...room.person_ids.filter(id=>!allowed.includes(id)),...(room.id===roomId?allowed:[])]}));
    setLastMove({before:rooms.map(r=>r.person_ids),after:JSON.stringify(next.map(r=>[r.id,r.person_ids])),count:allowed.length,to:roomId});
    change(next);
  }
  const visible=candidates.filter(person=>(filter==='all'?true:filter==='unassigned'?!roomFor(person.id):roomFor(person.id)?.id===filter)&&person.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).sort((a,b)=>Number(initiallyAssigned.has(a.id))-Number(initiallyAssigned.has(b.id)));
  const options:readonly (readonly [string,string])[]=[['','待分配'],...rooms.map((room,index)=>[room.id,room.name||'包間 '+(index+1)] as const)];
  // Only show direct choices when the room names fit alongside the person's name.
  const direct=rooms.length>0&&rooms.length<=2&&rooms.every(r=>r.name.trim()&&Array.from(r.name).length<=3)
    &&new Set(rooms.map(r=>r.name)).size===rooms.length;
  useEffect(()=>{setSelected(ids=>{const next=ids.filter(id=>people.some(p=>p.id===id&&(!removed.has(id)||rooms.some(r=>r.person_ids.includes(id)))));return next.length===ids.length?ids:next;});},[people,removed,rooms]);
  useEffect(()=>{if(filter!=='all'&&filter!=='unassigned'&&!rooms.some(r=>r.id===filter))setFilter('all');},[filter,rooms]);
  useEffect(()=>{if(destination&&!rooms.some(room=>room.id===destination))setDestination('');},[rooms,destination]);
  function add(){const room=create();change([...rooms,room]);setActiveId(room.id);setRemoving('');setSettingsOpen(true);}
  return <div className="beta-room-fields">
    <div className="beta-room-editor-summary"><span><Users className="icon"/>已分配 <strong>{candidates.length-pending} / {candidates.length}</strong> 人</span><BetaButton variant="quiet" aria-pressed={filter==='unassigned'} disabled={disabled} onClick={()=>{setQuery('');setFilter(filter==='unassigned'?'all':'unassigned');}}>待分配 <strong>{pending}</strong> 人</BetaButton></div>
    <div className="beta-room-editor-layout">
      <section className="beta-room-settings" aria-label="包間設定">
        <div className="row"><h3>包間</h3><BetaButton variant="quiet" disabled={disabled||rooms.length>=50} onClick={add}><Plus className="icon"/>新增包間</BetaButton></div>
        <div className="beta-room-choices" role="group" aria-label="編輯包間">{rooms.map((room,index)=><BetaButton key={room.id} variant="plain" aria-pressed={active?.id===room.id} onClick={()=>{setActiveId(room.id);setRemoving('');}}>
          <span>{room.name||'包間 '+(index+1)}</span><small>{count(room)} 人{count(room)<room.person_ids.length&&" · 待核對"}</small>
        </BetaButton>)}</div>
        {active&&<div className="beta-room-config-toggle">{!settingsOpen&&<small>付款人：{payers.find(p=>p.id===active.payer_id)?.label??'未設定'}</small>}<BetaButton variant="quiet" aria-expanded={settingsOpen} disabled={disabled} onClick={()=>setSettingsOpen(!settingsOpen)}>{settingsOpen?'收起包間設定':'展開包間設定'}<ChevronDown className="icon"/></BetaButton></div>}
        {active&&!settingsOpen&&active.person_ids.length>count(active)&&<p className="beta-room-missing">另有 {active.person_ids.length-count(active)} 人已不在名冊，請展開設定核對。</p>}
        {active?<div className="beta-room-definition"  hidden={!settingsOpen}>
          <Field label={'包間 '+(activeIndex+1)+' 名稱'}><BetaInput aria-label={'包間 '+(activeIndex+1)+' 名稱'} value={active.name} disabled={disabled} onChange={e=>edit(active.id,{name:e.target.value} as Partial<T>)}/></Field>
          <div><label>付款人</label><BetaSelect label={'包間 '+(activeIndex+1)+' 付款人'} value={active.payer_id} disabled={disabled}
            options={[["","請選擇付款人"],...payers.map(p=>[p.id,p.label] as const),...(active.payer_id&&!payers.some(p=>p.id===active.payer_id)?[[active.payer_id,'原付款人目前不可選，請核對'] as const]:[])]}
            onChange={payer_id=>edit(active.id,{payer_id} as Partial<T>)}/></div>
          {active.person_ids.filter(id=>!people.some(p=>p.id===id)).map(id=><div key={id} role="alert">原分配有一人已不在名冊。<BetaButton variant="quiet" disabled={disabled} onClick={()=>edit(active.id,{person_ids:active.person_ids.filter(p=>p!==id)} as Partial<T>)}>移除原人員</BetaButton></div>)}
          {removing===active.id?<div className="beta-room-remove"><p>移除包間後，{count(active)} 人回到待分配。</p><div className="beta-workspace-actions"><BetaButton variant="quiet" disabled={disabled} onClick={()=>setRemoving('')}>取消</BetaButton><BetaButton disabled={disabled} onClick={()=>{change(rooms.filter(room=>room.id!==active.id));setRemoving('');}}>確認移除包間</BetaButton></div></div>:
            <BetaButton variant="quiet" className="beta-room-remove-trigger" aria-label={'移除包間 '+(activeIndex+1)} disabled={disabled} onClick={()=>setRemoving(active.id)}><Trash2 className="icon"/>移除包間</BetaButton>}
        </div>:<p className="beta-workspace-note">先新增包間，再安排人員。</p>}
      </section>
      <section className="beta-room-assignments" aria-label="人員安排">
        <div className="row">
          <div className="beta-room-search"><Search className="icon"/><BetaInput aria-label="搜尋分房人員" placeholder="搜尋人員" value={query} onChange={e=>setQuery(e.target.value)}/></div>
          <BetaSelect label="顯示人員" value={filter} disabled={disabled} options={[["all","全部人員"],["unassigned","待分配"],...rooms.map((room,index)=>[room.id,room.name||'包間 '+(index+1)] as const)]} onChange={setFilter}/>
        </div>
        <div className="row">
          {batch?<BetaCheckbox label={'選取目前顯示的 '+visible.length+' 人'} value={!!visible.length&&visible.every(p=>selected.includes(p.id))} disabled={disabled||!visible.length} onChange={checked=>setSelected(ids=>checked?[...new Set([...ids,...visible.map(p=>p.id)])]:ids.filter(id=>!visible.some(p=>p.id===id)))}/>:<h3>人員安排</h3>}
          <BetaButton variant="quiet" disabled={disabled||!candidates.length} onClick={()=>{setBatch(!batch);setSelected([]);setDestination('');}}>{batch?'取消多選':'多選'}</BetaButton>
        </div>
        {batch&&!!chosen.length&&(rooms.length<=4?<div className="room-batch" role="group" aria-label={'分配 '+chosen.length+' 人'}>
          <strong>將 {chosen.length} 人移至</strong>
          {options.map(([id,label])=><BetaButton key={id} variant="quiet" disabled={disabled||chosen.every(p=>(roomFor(p)?.id??'')===id)}
            onClick={()=>{assign(chosen,id);setSelected([]);setBatch(false);}}>{label}</BetaButton>)}
        </div>:<div className="beta-room-bulk-actions">
          <BetaSelect label="將選取人員分配到" value={destination} options={options} disabled={disabled} onChange={setDestination}/>
          <BetaButton disabled={disabled} onClick={()=>{assign(chosen,destination);setSelected([]);setBatch(false);}}><Check className="icon"/>分配 {chosen.length} 人</BetaButton>
        </div>)}
        {lastMove&&layout===lastMove.after&&<div className="room-undo" role="status">
          <span>{lastMove.count} 人已移至{options.find(([id])=>id===lastMove.to)?.[1]}</span>
          <BetaButton variant="quiet" disabled={disabled} onClick={()=>{
            change(rooms.map((room,index)=>({...room,person_ids:lastMove.before[index]!})));setLastMove(null);
          }}><Undo2 className="icon"/>復原</BetaButton>
        </div>}
        <div className="beta-room-person-list">{visible.map(person=>{
          const current=roomFor(person.id);
          const name=<span className="beta-room-name"><WorkspaceAvatar person={{id:person.id,name:person.label}} size={30}/><span>{person.label}</span></span>;
          return <div className="beta-room-person" key={person.id} data-selected={selected.includes(person.id)||undefined}>
            {batch?<><BetaCheckbox label={name} value={selected.includes(person.id)} disabled={disabled} onChange={checked=>setSelected(ids=>checked?[...ids,person.id]:ids.filter(id=>id!==person.id))}/>
              <small>{options.find(([id])=>id===(current?.id??''))?.[1]}</small></>:<>
              {name}
              {direct?<div role="group" className="beta-room-destinations" aria-label={person.label+'的包間'}>
                {options.map(([id,title])=><BetaButton key={id} variant="plain" disabled={disabled} aria-pressed={(current?.id??'')===id}
                  onClick={()=>{if((current?.id??'')!==id)assign([person.id],id);}}>{title}</BetaButton>)}
              </div>:<BetaSelect label={person.label+'的包間'} value={current?.id??''} options={options} disabled={disabled||!rooms.length} onChange={roomId=>assign([person.id],roomId)}/>}
            </>}
          </div>;
        })}</div>
        {!visible.length&&<p className="beta-workspace-note">{!candidates.length?'目前名冊沒有可分配人員。':query?'沒有符合搜尋的人員。':filter==='unassigned'?'所有人員已分配。':'這個包間尚無人員。'}</p>}
      </section>
    </div>
  </div>;
}
