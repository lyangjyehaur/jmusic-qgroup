import 'virtual:qgroup-vendor-pages.css';
import './kimi/generated/workspace.css';
import './kimi/generated/legacy.css';
import { useOperationMessage } from './operation-message';
import { LegacyPersonalRecovery } from './legacy-personal-recovery';
import { LegacyAuthorizationRecovery,legacyAuthorizationDestination } from './legacy-authorization-recovery';
import { legacyPersonalPath } from '@qgroup/contracts';
import { LegacyParticipantRecovery } from './legacy-participant-recovery';
import { legacyParticipantPath } from '@qgroup/contracts';
import { LegacyInvitationRecovery } from './legacy-invitation-recovery';
import { legacyInvitationPath } from '@qgroup/contracts';
import { LegacyRegistrationRecovery } from './legacy-registration-recovery';
import { legacyRegistrationPath } from '@qgroup/contracts';
import { LegacyActivityPatchRecovery } from './legacy-activity-recovery';
import { LegacyActivityCreationRecovery } from './legacy-activity-create-recovery';
import { LegacyPollCreationRecovery } from './legacy-time-poll-create-recovery';
import { errorText, uiText, displayLocale } from './language';
import { useEffect,useId,useRef,useState,type ReactNode } from 'react';
import { Link,useLocation } from './router';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Checkbox, Disclosure } from './kimi-ui';
import { LegacyRequestReceipt } from '@qgroup/contracts';
import { authHttp } from './auth-session';
import { MemberAccess,type Member } from './member-access';
import { Failure,InfoNotice, LoadingNotice, WarningNotice,PageIntro,usePageSessionQuery,useSession } from './shared';
import { describeLegacy,hasLegacyCredentials as hasCredentials,legacyBlocks,legacyCreateIntent } from './legacy-local-record';
import { decodeLegacyDraft,legacyImportMaxBytes } from './legacy-local-import';
import { CreateIntentLookup } from './create-intents';
import { LegacyAuthoringConversion } from './legacy-authoring-conversion';
import { LegacyMoneyConversion } from './legacy-money-conversion';
import { LegacySettlementConversion } from './legacy-settlement-conversion';
import { LegacyFinanceRecovery } from './legacy-finance-recovery';
import { LegacyRoomsRecovery } from './legacy-rooms-recovery';
import { LegacyTimePollRecovery } from './legacy-time-poll-recovery';
import { LegacyDetailedSettlementRecovery } from './legacy-detailed-settlement-recovery';
import { deviceDraftEpoch } from './draft-store';
import { checkLegacySnapshot,discardLegacyDrafts,isLegacyDraftSnapshot,importLegacyDraft,preserveLegacy,type LegacyInventory,type LegacySnapshot } from './legacy-local-store';
const endpoint='/me/local-history';
function useOriginals(viewer:Member){return useQuery({queryKey:['private',viewer.scope,'legacy-local'],queryFn:async()=>{const inventory=await preserveLegacy(viewer.scope),epoch=await deviceDraftEpoch();return {...inventory,mappings:inventory.mappings.filter(m=>m.deviceEpoch===epoch)};},refetchOnWindowFocus:'always',staleTime:0});}
export function LegacyLocalLink(){return <Link to={endpoint}>舊看板本機紀錄</Link>;}
/** A legacy snapshot must be reconciled before its related new editor can create a second action. */
export function LegacyLocalGuard({children}:{children:ReactNode}){
  const session=useSession(),route=useLocation();
  if(session.isPending)return <LoadingNotice>正在確認帳號…</LoadingNotice>;
  if(session.error)return <Failure error={session.error} retry={()=>void session.refetch()}/>;
  if(!session.data.authenticated)return children;
  const path=route.pathname==='/beta/activities/new'?'/activities/new':route.pathname;
  return <Guard key={session.data.scope+':'+path} viewer={session.data} path={path}>{children}</Guard>;
}
function Guard({viewer,path,children}:{viewer:Member;path:string;children:ReactNode}){
  const query=useOriginals(viewer);
  if(query.isPending)return <LoadingNotice>正在核對舊本機紀錄…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const mapped=new Set(query.data.mappings.map(m=>m.id));
  if(query.data.draftCleanupPending||query.data.rows.some(row=>!mapped.has(row.id)&&legacyBlocks(describeLegacy(row.source,viewer.scope),path)))return <WarningNotice announce>{query.data.draftCleanupPending?'舊版草稿清除未完成，請重試。':'此操作仍有舊看板原稿或原請求。請先核對原結果；目前不會轉成另一筆新版操作。'}<LegacyLocalLink/>{(query.data.draftCleanupPending||query.data.rows.some(row=>isLegacyDraftSnapshot(row,viewer.scope)))&&<LegacyDraftCleanup viewer={viewer}/>}</WarningNotice>;
  if(query.isFetching)return <LoadingNotice>正在核對舊本機紀錄…</LoadingNotice>;
  return children;
}
export function LegacyLocalPage(){return <><PageIntro title="舊看板本機紀錄"/><MemberAccess>{viewer=><Inventory key={viewer.scope} viewer={viewer}/>}</MemberAccess></>;}
function LegacyDraftCleanup({viewer}:{viewer:Member}){
  const sessionQuery=usePageSessionQuery();
  const client=useQueryClient(),active=useRef(false),locked=useRef(false),[busy,setBusy]=useState(false),[,setMessage]=useOperationMessage();
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  async function clear(){
    if(locked.current)return;locked.current=true;setBusy(true);setMessage('');
    try{
      const epoch=await deviceDraftEpoch(),fresh=await client.fetchQuery({...sessionQuery,staleTime:0});
      if(!active.current||!fresh.authenticated||fresh.scope!==viewer.scope||await deviceDraftEpoch()!==epoch)throw Error('帳號或本機紀錄已變更，請重新讀取。');
      await discardLegacyDrafts(viewer.scope,()=>active.current);
      if(active.current)await client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']});
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText('舊版草稿清除未完成，請重試。'), 'error');}
    finally{locked.current=false;if(active.current)setBusy(false);}
  }
  return <div className="legacy-conversion"><Text>清除此帳號在本瀏覽器的全部舊版草稿，無法復原。新版草稿保留；已送出的原請求仍須核對。</Text><Button disabled={busy} onClick={()=>void clear()}>{busy?'正在清除舊版草稿…':'清除舊版草稿，重新填寫'}</Button></div>;
}
function Inventory({viewer}:{viewer:Member}){
  const query=useOriginals(viewer);
  return <Surface className="detail"><WarningNotice>原草稿與請求按身份保全，原儲存仍保留。先核對原結果，再帶入新版表單或使用原編號重試；未支援的格式保留原紀錄。</WarningNotice>
    {query.isPending?<LoadingNotice>正在讀取舊紀錄…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>
      {query.data.disabled&&<InfoNotice announce>已登出清除這台裝置的舊紀錄，舊分頁不能自動寫回。</InfoNotice>}
      {!query.data.rows.length?<Text>{query.data.draftCleanupPending?'舊版草稿清除未完成，請重試。':'此帳號在這個瀏覽器沒有舊看板紀錄。'}</Text>:<ul className="inbox-list">{query.data.rows.map(row=><li key={row.id}><Snapshot viewer={viewer} inventory={query.data} row={row}/></li>)}</ul>}
      {(query.data.draftCleanupPending||query.data.rows.some(row=>isLegacyDraftSnapshot(row,viewer.scope)))&&<LegacyDraftCleanup viewer={viewer}/>}
      <ImportDraft viewer={viewer} inventory={query.data}/>
      <Button variant="secondary" disabled={query.isFetching} onClick={()=>void query.refetch()}>重新讀取舊紀錄</Button>
    </>}
  </Surface>;
}
function ImportDraft({viewer,inventory}:{viewer:Member;inventory:LegacyInventory}){
  const sessionQuery=usePageSessionQuery();
  const [plan,setPlan]=useState<{raw:string;source:ReturnType<typeof decodeLegacyDraft>;epoch:number;deviceEpoch:number}|null>(null),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[,setMessage]=useOperationMessage();
  const client=useQueryClient(),active=useRef(false),locked=useRef(false),help=useId();
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  async function validate(deviceEpoch:number){
    const current=await client.fetchQuery({...sessionQuery,staleTime:0});
    if(!active.current||!current.authenticated||current.scope!==viewer.scope)throw Error('帳號或頁面已變更，請重新選擇保全檔。');
    if(await deviceDraftEpoch()!==deviceEpoch)throw Error('本機紀錄已因登出清除，請重新選擇保全檔。');
  }
  async function choose(file:File){
    if(locked.current)return;locked.current=true;setBusy(true);setMessage('');setPlan(null);setConfirm(false);
    try{
      if(file.size>legacyImportMaxBytes)throw Error('保全檔超過 128 MiB，請保留原檔並分別處理草稿。');
      const deviceEpoch=await deviceDraftEpoch();await validate(deviceEpoch);
      let raw:string;try{raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}catch{throw Error('保全檔不是有效的 UTF-8，請保留原檔。');}
      const source=decodeLegacyDraft(raw,viewer.scope);await validate(deviceEpoch);
      if(active.current)setPlan({raw,source,epoch:inventory.epoch,deviceEpoch});
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText('無法讀取保全檔，請保留原檔。'), 'error');}
    finally{locked.current=false;if(active.current)setBusy(false);}
  }
  async function restore(){
    if(locked.current||!plan||!confirm)return;locked.current=true;setBusy(true);setMessage('');
    try{
      await validate(plan.deviceEpoch);
      const result=await importLegacyDraft(viewer.scope,plan.epoch,plan.raw,()=>validate(plan.deviceEpoch),()=>active.current);
      await validate(plan.deviceEpoch);
      if(active.current){setPlan(null);setConfirm(false);setMessage(result.added?uiText('已匯入本機。請核對原結果，再帶入新版表單。'):uiText('這份原稿已在本機，未新增副本。'));await client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']});}
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText('匯入失敗，請重試。'), 'error');}
    finally{locked.current=false;if(active.current)setBusy(false);}
  }
  return <div className="legacy-conversion"><Field className="account-field" label={<>舊草稿保全檔</>}><input type="file" accept="application/json,.json" disabled={busy} aria-describedby={help} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void choose(file);}}/></Field>
    <Text id={help}>限此帳號下載的草稿，最多 128 MiB。匯入只保全本機內容，原結果與權限仍須核對。</Text>
    {plan&&<><Heading level={3}>{describeLegacy(plan.source,viewer.scope).label} · 待匯入</Heading><DraftContents data={plan.source.data}/><Checkbox className="checkbox" checked={confirm} disabled={busy} onChange={event=>setConfirm(event.target.checked)} label={<>已核對原稿屬於目前帳號；只匯入本機，不送出</>} /><Button disabled={busy||!confirm} onClick={()=>void restore()}>匯入此舊草稿</Button></>}

  </div>;
}
function visibleData(value:unknown):ReactNode{
  if(value===null||value===undefined)return <span>未填</span>;
  if(typeof value==='string')return <span className="preserve-lines">{value}</span>;
  if(typeof value==='number'||typeof value==='boolean')return <span>{String(value)}</span>;
  if(Array.isArray(value))return <ol>{value.map((item,i)=><li key={i}>{visibleData(item)}</li>)}</ol>;
  if(typeof value==='object')return <dl>{Object.entries(value).filter(([key])=>!/token|pin|csrf|cookie|secret|oauth|authorization/i.test(key)).map(([key,item])=><div key={key}><dt>{key}</dt><dd>{visibleData(item)}</dd></div>)}</dl>;
  return null;
}
function imageSource(value:string){const source=value.startsWith('data:image/png;base64,')?value.slice(22):value;return /^[A-Za-z0-9+/]+={0,2}$/.test(source)&&source.startsWith('iVBOR')?'data:image/png;base64,'+source:null;}
function DraftContents({data}:{data:Record<string,unknown>}){
  const labels:Record<string,string>={fields:uiText("表單內容"),dataset:uiText("原稿狀態"),slots:uiText("候選時段"),rooms:uiText("包廂"),people:uiText("結算人員"),items:uiText("費用與憑證"),custom:uiText("自訂付款人"),paymentCodes:uiText("收款碼"),qr:uiText("舊收款碼"),revision:uiText("原版本"),_revision:uiText("原版本"),_intent:uiText("原建立識別"),client_intent:uiText("原建立識別"),_lifecycle:uiText("原活動狀態"),capacity_unlimited:uiText("不限人數"),exact_time:uiText("精確時間"),deadline_date:uiText("截止日期"),deadline_time:uiText("截止時間"),deadlineTouched:uiText("已修改截止時間"),codes:uiText("收款碼"),edit:uiText("原款項操作"),id:uiText("原編號"),name:uiText("名稱"),title:uiText("名稱"),value:uiText("原值"),checked:uiText("原勾選狀態"),intent:uiText("原建立識別"),lifecycle:uiText("原活動狀態"),amount:uiText("金額"),receipt:uiText("消費憑證"),image:uiText("圖片"),kind:uiText("類型"),share:uiText("份數"),reason:uiText("原因"),person_ids:uiText("人員編號"),payer_id:uiText("付款人編號"),date:uiText("日期"),time:uiText("時間"),recordId:uiText("原款項編號"),command:uiText("原操作"),preview:uiText("原預覽"),description:uiText("內容"),capacity:uiText("人數上限"),event_date:uiText("活動日期"),start_time:uiText("開始時間"),deadline:uiText("截止時間"),timezone:uiText("時區"),fee_policy:uiText("費用約定"),start_day_offset:uiText("開始日期偏移"),duration_hours:uiText("時長"),location:uiText("地點"),minimum_participants:uiText("成團人數"),visibility:uiText("可見性"),bot_enabled:uiText("群同步"),withdrawal_deadline:uiText("退出截止時間")};
  const label=(key:string)=>labels[key]??key;
  const image=(value:unknown):ReactNode=>{
    if(typeof value==='string'){const src=imageSource(value);return src?<img src={src} alt="舊草稿圖片" style={{maxWidth:'100%'}}/>:visibleData(value);}
    if(Array.isArray(value))return <ol>{value.map((item,i)=><li key={i}>{image(item)}</li>)}</ol>;
    if(value&&typeof value==='object')return <dl>{Object.entries(value).filter(([key])=>!/token|pin|csrf|cookie|secret|oauth|authorization/i.test(key)).map(([key,item])=><div key={key}><dt>{label(key)}</dt><dd>{key==='name'&&'value' in value&&typeof item==='string'?label(item):image(item)}</dd></div>)}</dl>;
    return visibleData(value);
  };
  return <div className="legacy-local-data">{['fields','value','dataset','slots','rooms','people','items','custom','paymentCodes','qr','revision','edit'].filter(key=>data[key]!==undefined).map(key=><Disclosure key={key}  title={<>{key==='value'&&data.react===1?'表單內容':label(key)}</>}>{image(data[key])}</Disclosure>)}</div>;
}
function Snapshot({viewer,inventory,row}:{viewer:Member;inventory:LegacyInventory;row:LegacySnapshot}){
  const sessionQuery=usePageSessionQuery();
  const description=describeLegacy(row.source,viewer.scope),intent=legacyCreateIntent(description),[busy,setBusy]=useState(false),[,setMessage]=useOperationMessage(),[receipt,setReceipt]=useState<ReturnType<typeof LegacyRequestReceipt.parse>|null>(null),active=useRef(false),client=useQueryClient();
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  async function original(){
    const fresh=await client.fetchQuery({...sessionQuery,staleTime:0});
    if(!fresh.authenticated||fresh.scope!==viewer.scope)throw Error('帳號已變更，請重新讀取目前帳號。');
    await checkLegacySnapshot(viewer.scope,inventory.epoch,row);return fresh;
  }
  async function check(){
    if(busy||!description.request)return;setBusy(true);setMessage('');setReceipt(null);
    try{
      const fresh=await original();if(!active.current)return;
      const result=await authHttp(fresh).requestContract('POST /api/v2/me/legacy-requests/check', { body: description.request });
      await original();if(active.current){setReceipt(result);setMessage(result.committed?uiText("操作成功，請查看目前資料。"):uiText("尚未查到完成紀錄，請稍後再查詢。"));}
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("操作結果讀取失敗，請重試查詢。"), 'error');}
    finally{if(active.current)setBusy(false);}
  }
  async function download(){
    if(busy||description.kind!=='draft'||hasCredentials(row.source))return;setBusy(true);setMessage('');
    try{await original();if(!active.current)return;const url=URL.createObjectURL(new Blob([row.raw],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='kanban-local-draft-'+row.id.slice(0,12)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);setMessage(uiText("已下載原草稿保全檔；包含本機資料與圖片，請自行保管。"));}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("無法下載原稿。"), 'error');}finally{if(active.current)setBusy(false);}
  }
  return <><Heading level={3}>{description.label}</Heading><Text>原保存時間：{typeof (row.source as {at?:unknown}).at==='number'?new Date((row.source as {at:number}).at).toLocaleString(displayLocale()):'未記錄'}</Text>
    {description.kind==='unknown'?<WarningNotice>原紀錄已保全，但格式尚未完成映射，不能轉換或重送。</WarningNotice>:description.kind==='request'?<><Text>原編號：{description.request!.requestKey}</Text><Text>方法：{description.request!.method}</Text>{!legacyAuthorizationDestination(description.request!)&&<Button variant="secondary" disabled={busy} onClick={()=>void check()}>核對原請求結果</Button>}</>:hasCredentials(row.source)?<WarningNotice>原稿含授權資料，保留在本機；不能展示或匯出。</WarningNotice>:<><DraftContents data={description.data!}/><Button variant="secondary" disabled={busy} onClick={()=>void download()}>下載此舊草稿</Button></>}
    {receipt?.target&&<Link to={(receipt.target.kind==='activity'?'/activities/':'/time-polls/')+encodeURIComponent(receipt.target.id)}>查看原{receipt.target.kind==='activity'?'活動':'時間投票'}</Link>}
    {description.request?.method==='POST'&&description.request.path==='/api/time-polls'&&<LegacyPollCreationRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request?.method==='POST'&&description.request.path==='/api/events'&&<LegacyActivityCreationRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request&&<LegacyAuthorizationRecovery input={description.request}/> }
    {description.request&&supportsPersonal(description.request)&&<LegacyPersonalRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request&&supportsParticipants(description.request)&&<LegacyParticipantRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request&&supportsInvitations(description.request)&&<LegacyInvitationRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request&&supportsRegistration(description.request)&&<LegacyRegistrationRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request?.method==='PATCH'&&/^\/api\/events\/[A-Za-z0-9_-]{1,80}$/.test(description.request.path)&&<LegacyActivityPatchRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/> }
    {description.request?.method==='POST'&&/^\/api\/events\/[A-Za-z0-9_-]{1,80}\/finance$/.test(description.request.path)&&<LegacyFinanceRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {description.request?.method==='PUT'&&/^\/api\/events\/[A-Za-z0-9_-]{1,80}\/settlement\/detailed$/.test(description.request.path)&&<LegacyDetailedSettlementRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {description.request&&((description.request.method==='PUT'&&/^\/api\/time-polls\/[A-Za-z0-9_-]{1,80}\/votes$/.test(description.request.path))||(description.request.method==='PATCH'&&/^\/api\/time-polls\/[A-Za-z0-9_-]{1,80}$/.test(description.request.path)))&&<LegacyTimePollRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {description.request?.method==='PUT'&&/^\/api\/events\/[A-Za-z0-9_-]{1,80}\/rooms$/.test(description.request.path)&&<LegacyRoomsRecovery viewer={viewer} inventory={inventory} row={row} request={description.request} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {intent&&!hasCredentials(row.source)&&<CreateIntentLookup key={row.id} viewer={viewer} {...intent} disabled={busy} validate={async()=>{await original();}}/>}
    {description.kind==='draft'&&['舊包廂草稿','舊款項草稿'].includes(description.label)&&!hasCredentials(row.source)&&<LegacyMoneyConversion viewer={viewer} inventory={inventory} row={row} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {description.kind==='draft'&&description.label==='舊結算草稿'&&!hasCredentials(row.source)&&<LegacySettlementConversion viewer={viewer} inventory={inventory} row={row} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
    {description.kind==='draft'&&['舊活動草稿','舊時間投票草稿'].includes(description.label)&&!hasCredentials(row.source)&&<LegacyAuthoringConversion viewer={viewer} inventory={inventory} row={row} validate={original} refresh={()=>client.invalidateQueries({queryKey:['private',viewer.scope,'legacy-local']})}/>}
  </>;
}

function supportsRegistration(input:Parameters<typeof legacyRegistrationPath>[0]){try{legacyRegistrationPath(input);return true;}catch{return false;}}

function supportsInvitations(input:Parameters<typeof legacyInvitationPath>[0]){try{legacyInvitationPath(input);return true;}catch{return false;}}

function supportsParticipants(input:Parameters<typeof legacyParticipantPath>[0]){try{legacyParticipantPath(input);return true;}catch{return false;}}

function supportsPersonal(input:Parameters<typeof legacyPersonalPath>[0]){try{legacyPersonalPath(input);return true;}catch{return false;}}
