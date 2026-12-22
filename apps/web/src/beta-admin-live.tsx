import { useState } from 'react';
import { Bell, ChevronDown, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { BetaSwitch, BetaCount } from './beta-fields';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { AddLiveRoom, DeleteLiveRoom, SetLiveRoom, SetLiveNotifications, type Viewer } from '@qgroup/contracts';
import { AdminGate, adminHttp, adminReadHttp, type Access } from './admin';
import { ApiError } from './api';
import { BetaShell, BetaBack } from './beta-shell';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaDialog } from './beta-dialog';
import { Failure, LoadingNotice } from './shared';
import { errorText } from './language';
import { LiveCover, liveRoomLink, type Room } from './beta-live';
import './beta-live.css';

const Pending=z.discriminatedUnion('command',[
  z.object({command:z.literal('add'),key:z.string().uuid(),body:AddLiveRoom}),
  z.object({command:z.literal('set'),key:z.string().uuid(),roomId:z.number().int().positive(),body:SetLiveRoom}),
  z.object({command:z.literal('delete'),key:z.string().uuid(),roomId:z.number().int().positive(),body:DeleteLiveRoom}),
  z.object({command:z.literal('notifications'),key:z.string().uuid(),body:SetLiveNotifications}),
]);
type Command=z.infer<typeof Pending>;
const statuses={live:'直播中',offline:'未開播',replay:'輪播中',unknown:'狀態未知'};
const connections={connected:'已連線',connecting:'連線中',disconnected:'未連線',disabled:'已停用'};
const errors={unavailable:'暫時無法確認',rate_limited:'Bilibili 限制查詢',authentication:'Bilibili 授權需更新',storage:'儲存失敗'};
function Management({viewer,access}:{viewer:Viewer;access:Access}) {
  const storageKey='qgroup:rebuild:admin-live:v1:'+viewer.scope;
  const [restored]=useState(()=>{try{const value=sessionStorage.getItem(storageKey);return{pending:value?Pending.parse(JSON.parse(value)):undefined,error:''};}catch{return{pending:null,error:'無法讀取保存的原操作，請重新載入；若仍失敗請聯絡維護者。'};}});
  const [storageError,setStorageError]=useState(restored.error);
  const [pending,setPending]=useState<Command|null|undefined>(restored.pending);
  const [room,setRoom]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[remove,setRemove]=useState<Room>();
  const list=useQuery({queryKey:['private',viewer.scope,'admin-live'],queryFn:({signal})=>adminReadHttp(viewer).requestContract('GET /api/v2/admin/live-rooms',{signal}),refetchInterval:15000,staleTime:0});
  const notifications=useQuery({queryKey:['private',viewer.scope,'admin-live-notifications'],queryFn:({signal})=>adminReadHttp(viewer).requestContract('GET /api/v2/admin/live-notifications',{signal}),refetchInterval:15000,staleTime:0});
  async function run(command:Command) {
    if(busy)return;
    try { sessionStorage.setItem(storageKey,JSON.stringify(command)); } catch { setStorageError('無法保存原操作，請允許本機儲存後重試。'); return; }
    setPending(command);setBusy(true);setMessage('');setStorageError('');
    try {
      const http=adminHttp(viewer,access),signal=AbortSignal.timeout(20000);
      if(command.command==='add')await http.requestContract('POST /api/v2/admin/live-rooms',{body:command.body,requestId:command.key,requestScope:viewer.scope,signal});
      else if(command.command==='set')await http.requestContract('POST /api/v2/admin/live-rooms/:roomId/settings',{params:{roomId:String(command.roomId)},body:command.body,requestId:command.key,requestScope:viewer.scope,signal});
      else if(command.command==='notifications')await http.requestContract('POST /api/v2/admin/live-notifications',{body:command.body,requestId:command.key,requestScope:viewer.scope,signal});
      else await http.requestContract('POST /api/v2/admin/live-rooms/:roomId/delete',{params:{roomId:String(command.roomId)},body:command.body,requestId:command.key,requestScope:viewer.scope,signal});
      sessionStorage.removeItem(storageKey);setPending(undefined);setRemove(undefined);if(command.command==='add')setRoom('');
      const result=command.command==='notifications'?await notifications.refetch():await list.refetch();setMessage(result.error?'操作已完成；更新失敗，請重新讀取。':'操作已完成。');
    } catch(error) {
      setRemove(undefined);
      if(error instanceof ApiError&&error.status<500){try{sessionStorage.removeItem(storageKey);setPending(undefined);}catch{setStorageError('原操作保存清除失敗，可重試原操作。');}setMessage(errorText(error));void list.refetch();void notifications.refetch();}
      else setMessage('未確認操作結果，請重試原操作。'+(error instanceof Error?' '+errorText(error):''));
    } finally {setBusy(false);}
  }
  const locked=busy||pending!==undefined;
  async function refresh(id:number) {setBusy(true);setMessage('');try{await adminHttp(viewer,access).requestContract('POST /api/v2/admin/live-rooms/:roomId/refresh',{params:{roomId:String(id)},body:{confirm:true}});setMessage('已排入更新，請稍候。');}catch(error){setMessage(error instanceof Error?errorText(error):'更新失敗，請重試。');}finally{setBusy(false);}}
  return <>
    <BetaBack to="/beta/live" label="Bilibili">查看直播</BetaBack>
    <div className="row live-heading"><h1>直播間監控</h1></div>
    {storageError&&<p role="alert">{storageError}</p>}{message&&<p role="status">{message}</p>}
    {pending&&<div className="live-recovery"><p>有一筆{pending.command==='add'?'新增':pending.command==='set'?'設定':pending.command==='notifications'?'通知設定':'移除'}操作尚未確認結果。</p><BetaButton disabled={busy} onClick={()=>void run(pending)}>重試原操作</BetaButton></div>}
    <div className="sheet live-controls">
      <form className="live-add" onSubmit={event=>{event.preventDefault();if(!locked&&room.trim())void run({command:'add',key:crypto.randomUUID(),body:{room:room.trim()}});}}>
        <BetaInput id="live-room-input" aria-label="直播間 ID 或網址" value={room} maxLength={2048} disabled={locked} onChange={event=>setRoom(event.target.value)} placeholder="直播間 ID 或網址"/>
        <BetaButton type="submit" disabled={locked||!room.trim()}><Plus className="icon"/>加入監控</BetaButton>
      </form>
      {notifications.error?<Failure error={notifications.error} retry={()=>void notifications.refetch()}/>:notifications.data&&<div className="live-notification-settings">
        <div className="row"><span className="flex"><Bell className="icon"/>開播時通知群組</span>
          <BetaSwitch label="開播時通知群組" value={notifications.data.enabled} disabled={locked} onChange={enabled=>void run({command:'notifications',key:crypto.randomUUID(),body:{enabled,revision:notifications.data!.revision}})}/>
        </div>
        <p>沿用 bot 目標群、限流與勿擾設定。已開播的房間不補發，群內可用 /直播 查詢。</p>
      </div>}
    </div>
    {list.isPending?<LoadingNotice>正在讀取監控名單…</LoadingNotice>:list.error?<Failure error={list.error} retry={()=>void list.refetch()}/>:<>
      {!list.data.monitoring&&list.data.items.some(item=>item.enabled)&&<p role="status">監控程序暫時未連線，直播狀態待確認。</p>}
      {!list.data.items.length?<p>尚未加入直播間。</p>:<div className="sheet live-admin-list">{list.data.items.map(item=><RoomSettings key={item.roomId} item={item} viewer={viewer} locked={locked}
        save={(enabled,position)=>void run({command:'set',key:crypto.randomUUID(),roomId:item.roomId,body:{revision:item.revision,enabled,position}})} remove={()=>setRemove(item)} refresh={()=>void refresh(item.roomId)}/>)}</div>}
    </>}
    {remove&&<BetaDialog title="移除直播間" closeLabel="取消移除" onClose={()=>setRemove(undefined)} locked={busy||!!pending} footer={<><BetaButton variant="secondary" disabled={locked} onClick={()=>setRemove(undefined)}>取消</BetaButton><BetaButton disabled={locked} onClick={()=>void run({command:'delete',key:crypto.randomUUID(),roomId:remove.roomId,body:{revision:remove.revision,confirm:true}})}>確認移除</BetaButton></>}><p>移除 {remove.name||remove.roomId}（{remove.roomId}）的監控？</p></BetaDialog>}
  </>;
}
function RoomSettings({item,viewer,locked,save,remove,refresh}:{item:Room;viewer:Viewer;locked:boolean;save:(enabled:boolean,position:number)=>void;remove:()=>void;refresh:()=>void}) {
  const [open,setOpen]=useState(false);
  const label=item.name||'直播間 '+item.roomId;
  return <article className="live-admin-room">
    <div className="live-admin-overview">
      <LiveCover room={item} viewer={viewer} admin/>
      <div className="live-admin-info">
        <a href={liveRoomLink(item.roomId)} target="_blank" rel="noopener noreferrer">{label}</a>
        <p className="live-room-state" data-live={item.status==='live'||undefined}>{statuses[item.status]} · {connections[item.connection]}{item.error&&' · '+errors[item.error]}</p>
      </div>
      <BetaButton variant="quiet" className="live-edit" aria-label={'設定 '+item.roomId} aria-expanded={open} aria-controls={'room-'+item.roomId} onClick={()=>setOpen(!open)}>
        設定<ChevronDown className="icon"/>
      </BetaButton>
    </div>
    <div hidden={!open} id={'room-'+item.roomId}>
      <div className="live-room-detail">
        <p>{item.title||'尚未取得標題'}</p>
        <small>房間 {item.roomId} · {item.checkedAt?'最後確認 '+new Date(item.checkedAt).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'尚未確認'}</small>
      </div>
      <EditRoom key={item.revision} item={item} locked={locked} save={save} remove={remove} refresh={refresh}/>
    </div>
  </article>;
}
function EditRoom({item,locked,save,refresh,remove}:Omit<Parameters<typeof RoomSettings>[0],'viewer'>) {
  const [enabled,setEnabled]=useState(item.enabled),[position,setPosition]=useState(String(item.position));
  const valid=/^\d{1,4}$/.test(position),changed=enabled!==item.enabled||Number(position)!==item.position;
  return <div className="live-settings">
    <div className="row">啟用監控<BetaSwitch label="啟用監控" value={enabled} disabled={locked} onChange={setEnabled}/></div>
    <div className="row">排序<BetaCount label={'排序 '+item.roomId} value={position} max={9999} disabled={locked} onChange={setPosition}/></div>
    {!valid&&<p role="alert">請輸入 0 到 9999 的整數。</p>}
    <div className="live-tools">
      <BetaButton variant="quiet" disabled={locked||!item.enabled} onClick={refresh}><RefreshCw className="icon"/>更新資訊</BetaButton>
      <BetaButton variant="quiet" disabled={locked} onClick={remove}><Trash2 className="icon"/>移除</BetaButton>
      <BetaButton disabled={locked||!valid||!changed} onClick={()=>save(enabled,Number(position))}>儲存</BetaButton>
    </div>
  </div>;
}
export default function BetaAdminLive() {return <BetaShell focusPage legacy="/admin"><div className="live-page"><AdminGate>{(viewer,access)=><Management key={viewer.scope+':'+access.scope} viewer={viewer} access={access}/>}</AdminGate></div></BetaShell>;}
