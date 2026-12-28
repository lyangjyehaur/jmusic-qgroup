import './kimi/generated/activity.css';
import { uiText, displayLocale } from './language';
import { Fragment } from 'react';
import { historyDays, historySubject } from './beta-history';
import { Avatar } from './beta-avatar';
import { Link, useLocation, useParams } from './router';
import { betaChildState } from './beta-navigation';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Disclosure } from './kimi-ui';
import { Button } from './beta-compatible-button';
import { type ActivityHistoryEntry, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { Failure, EmptyNotice, InfoNotice, LoadingNotice, PageIntro, useSession } from './shared';
const actions:Record<string,string>={claim_invited:uiText("邀請本人認領"),claim_requested:uiText("申請認領"),claim_approved:uiText("核對通過認領"),claim_reject:uiText("拒絕認領"),claim_revoke:uiText("撤銷認領"),finance_record:uiText("登記款項"),finance_report:uiText("申報款項"),finance_accept:uiText("確認款項申報"),finance_reject:uiText("暫不確認申報"),finance_withdraw:uiText("撤回款項申報"),finance_reverse:uiText("沖銷款項"),finance_close:uiText("確認帳務結清"),finance_reopen:uiText("重新核對帳務"),event_publish:uiText("發布草稿"),event_pause:uiText("暫停報名"),event_resume:uiText("恢復報名"),event_start:uiText("確認實際開始"),event_finish:uiText("確認實際結束"),event_cancel:uiText("取消活動"),event_auto_cancel:uiText("未成團自動取消"),event_auto_formation:uiText("開始時自動成團"),event_archive:uiText("歸檔"),event_unarchive:uiText("取消歸檔"),event_formation:uiText("確認成團"),conditions_response:uiText("確認新安排"),attendance_updated:uiText("核對出席"),onsite_added:uiText("現場補錄"),management_invited:uiText("發出管理邀請"),management_invitation_revoked:uiText("撤銷管理邀請"),cohost_joined:uiText("接受協辦"),cohost_removed:uiText("撤銷協辦"),ownership_transferred:uiText("轉交發起者"),event_created:uiText("發起活動"),event_updated:uiText("修改活動"),event_admin_updated:uiText("管理員協助修改活動"),signup:uiText("報名"),attendee_edit:uiText("修改報名"),attendee_confirm:uiText("確認參加"),attendee_split:uiText("改為分開排隊"),withdraw:uiText("退出報名"),withdrawal_request:uiText("申請退出"),withdrawal_approve:uiText("同意退出"),withdrawal_reject:uiText("拒絕退出"),invite:uiText("邀請補報名"),invitation_accepted:uiText("接受補報名"),nickname_changed:uiText("修改稱呼"),settlement_saved:uiText("保存結算"),rooms_updated:uiText("調整包間"),bot_delivery_retry:uiText("重試群通知")};
const labels:Record<string,string>={title:uiText("標題"),category:uiText("類型"),location:uiText("地點"),starts_at:uiText("開始時間"),deadline:uiText("報名截止"),capacity:uiText("人數上限"),description:uiText("注意事項"),duration_hours:uiText("持續小時"),status:uiText("狀態"),withdrawal_deadline:uiText("退出期限"),visibility:uiText("可見性"),lifecycle:uiText("活動階段"),registration_open:uiText("報名開關"),actual_started_at:uiText("實際開始"),actual_ended_at:uiText("實際結束"),archived_at:uiText("歸檔時間"),timezone:uiText("活動時區"),minimum_participants:uiText("最低成團人數"),formation_state:uiText("成團狀態"),fee_policy:uiText("費用規則"),conditions_version:uiText("安排版本"),cancellation_reason:uiText("取消原因"),bot_enabled:uiText("群同步"),nickname:uiText("稱呼"),owner_name:uiText("發起者"),target_name:uiText("受邀者"),name:uiText("報名者"),requester_name:uiText("申請人"),confirmation:uiText("安排回覆"),accepted_version:uiText("已接受安排版本"),kind:uiText("邀請類型"),expires_at:uiText("有效期限"),version:uiText("結算版本"),total_amount:uiText("結算金額"),state:uiText("帳務狀態"),mode:uiText("結算方式"),changed_fields:uiText("變更欄位"),draft_join_owner:uiText("草稿本人參加")};
const values:Record<string,string>={confirmed:uiText("正式／已確認"),waiting:uiText("候補"),tentative:uiText("待確認"),withdrawn:uiText("已退出"),invited:uiText("已邀請"),requested:uiText("待核對"),accepted:uiText("已接受"),declined:uiText("暫不同意"),pending:uiText("待確認"),auto_pending:uiText("待確認"),formed:uiText("已成團"),unformed:uiText("未成團"),unknown:uiText("未核對"),present:uiText("在場"),absent:uiText("缺席"),late:uiText("遲到"),left:uiText("已離場"),public:uiText("公開"),invitation:uiText("邀請可見"),draft:uiText("草稿"),scheduled:uiText("尚未開始"),ongoing:uiText("進行中"),ended:uiText("已結束"),cancelled:uiText("已取消"),open:uiText("開放"),closed:uiText("已結清／關閉"),unpublished:uiText("未發布"),collecting:uiText("收付核對中"),transfer:uiText("發起者交接"),cohost:uiText("協辦"),schedule:uiText("修改安排"),roster:uiText("管理報名"),attendance:uiText("核對出席"),settlement:uiText("發布結算"),individual:uiText("分開排隊"),together:uiText("整組排隊"),detailed:uiText("逐人結算")};
type Snapshot=ActivityHistoryEntry['before'];
function object(value:unknown):Snapshot{return value&&typeof value==='object'&&!Array.isArray(value)?value as Snapshot:{};}
const systemFields=new Set(['status','visibility','lifecycle','registration_open','formation_state','confirmation','kind','state','bot_enabled','mode']);
function display(value:unknown,system=false):string {if(value===null||value===undefined||value==='')return uiText('未設定');if(Array.isArray(value))return value.map(item=>display(item,system)).join('、');if(!system)return String(value);if(typeof value==='boolean')return value?uiText('是'):uiText('否');return values[String(value)]??String(value);}
function displayField(value:unknown,key:string){return display(key==='draft_join_owner'&&typeof value==='number'?Boolean(value):value,systemFields.has(key)||key==='draft_join_owner');}
function stamp(value:string){const date=new Date(value);return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat(displayLocale(),{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Taipei'}).format(date)+uiText('（台北）');}
function People({data,label}:{data:Snapshot;label:string}){
  const people=data.people??data.participants??(data.attendee?[data.attendee]:[]),roles=data.roles,rooms=data.rooms;
  if(!Array.isArray(people)||(!people.length&&!Array.isArray(roles)&&!Array.isArray(rooms)))return null;
  return <section aria-label={label}><Heading level={3}>{label}</Heading>{people.map((raw,index)=>{const person=object(raw);return <Text key={index} className="preserve-lines">{[person.nickname??person.name,person.status&&display(person.status,true),person.note,person.manager_name&&uiText('管理人：')+person.manager_name,person.payer_name&&uiText('付款人：')+person.payer_name,person.payer_kind==='manager'?uiText('統一付款'):person.payer_kind==='self'?uiText('個別付款'):'',person.withdrawal_requested?uiText('申請退出'):'',person.withdrawal_reason,person.confirmation_state&&display(person.confirmation_state,true),person.accepted_conditions_version&&uiText('已接受版本 ')+person.accepted_conditions_version,person.attendance&&display(person.attendance,true),person.attendance_note,person.arrived_at&&uiText('到場 ')+stamp(String(person.arrived_at)),person.left_at&&uiText('離場 ')+stamp(String(person.left_at))].filter(Boolean).join(' · ')}</Text>;})}
    {Array.isArray(roles)&&(!roles.length?<Text>沒有協辦</Text>:roles.map((raw,index)=>{const role=object(raw);return <Text key={index}>協辦 {String(role.name??'')} · {Array.isArray(role.permissions)?role.permissions.map(value=>display(value,true)).join('、'):''}</Text>;}))}
    {Array.isArray(rooms)&&(!rooms.length?<Text>沒有包間</Text>:rooms.map((raw,index)=>{const room=object(raw);return <Text key={index}>{String(room.name??'')} · 付款人 {String(room.payer_name??'')} · {Array.isArray(room.person_ids)?room.person_ids.length:0} 人</Text>;}))}
  </section>;
}
function Entry({entry,financeHref,settlementHref,linkState,clock,timestamp}:{entry:ActivityHistoryEntry;clock?:string;timestamp?:string;financeHref?:string;settlementHref?:string;linkState?:ReturnType<typeof betaChildState>}){
  const before={...entry.before,...object(entry.before.event)},after={...entry.after,...object(entry.after.event)};
  const person=entry.action==='conditions_response'?object(entry.after.person_id?entry.after:entry.before):null;
  const subject=clock?historySubject(entry):'';
  const title=clock?<span className="beta-history-line">
    <Avatar name={entry.actorName} size={34}/>
    <span className="beta-history-text">
      <strong>{actions[entry.action]??'其他更新'}{subject&&subject!==entry.actorName&&<> · {subject}</>}</strong>
      <span>{entry.actorName} · <time dateTime={entry.createdAt}>{clock}</time></span>
    </span>
  </span>:<>第 {entry.version} 次更新 · {actions[entry.action]??'其他更新'} · {entry.actorName} · {stamp(entry.createdAt)}</>;
  return <Disclosure className="history-entry" title={title}><div className="detail">
    {timestamp&&<p className="beta-history-stamp">第 {entry.version} 次更新 · {timestamp}</p>}
    {entry.reason&&<Text className="preserve-lines">原因：{entry.reason}</Text>}
    {person&&<Text>報名者：{String(person.nickname??'')} · 報名編號：{String(person.person_id??'未提供')}</Text>}
    <dl>{Object.keys(labels).filter(key=>(key in before||key in after)&&JSON.stringify(before[key])!==JSON.stringify(after[key])).map(key=><Fragment key={key}><dt>{labels[key]}</dt><dd className="preserve-lines">{displayField(before[key],key)} → {displayField(after[key],key)}</dd></Fragment>)}</dl>
    <People data={entry.before} label="變更前"/><People data={entry.after} label="變更後"/>
    {entry.action.startsWith('finance_')&&<InfoNotice>金額、流向與沖銷關係須在收付款帳本核對；此處不顯示未確認申報內容。{financeHref&&<Link to={financeHref} state={linkState}>查看收付款</Link>}</InfoNotice>}{entry.action==='settlement_saved'&&<InfoNotice>結算記錄另保存各版本金額與憑證。{settlementHref&&<Link to={settlementHref} state={linkState}>查看結算版本</Link>}</InfoNotice>}
  </div></Disclosure>;
}
export function ActivityHistoryPage(){
  const {id=''}=useParams(),session=useSession();const viewer=session.data;
  return <><PageIntro title="活動歷史"/><Link className="back" to={'/activities/'+encodeURIComponent(id)}>回到活動</Link>{session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:viewer?<ActivityHistoryContent id={id} viewer={viewer}/>:<LoadingNotice>正在讀取活動歷史…</LoadingNotice>}</>;
}

export function ActivityHistoryContent({id,viewer,beta=false}:{id:string;viewer:Viewer;beta?:boolean}){
  const location=useLocation();
  const query=useInfiniteQuery({queryKey:['private',viewer.scope,'activity-history',id],initialPageParam:null as string|null,queryFn:({pageParam,signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/history',{params:{id},query:{before:pageParam||undefined},signal}),getNextPageParam:last=>last.nextBefore??undefined});
  const denied=query.error instanceof ApiError&&([401,403,404].includes(query.error.status)||query.error.code==='ACCOUNT_CHANGED');
  if(query.isPending)return <LoadingNotice>正在讀取活動歷史…</LoadingNotice>;
  if(query.error&&(!query.data||denied))return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  if(!query.data)return null;
  const base='/beta/activities/'+encodeURIComponent(id);
  function related(view:'finance'|'settlement',version?:unknown){
    const query=new URLSearchParams(location.search);
    for(const key of ['mode','person','preset','edit','assets','version'])query.delete(key);
    query.set('view',view);
    if(view==='settlement'&&typeof version==='number'&&Number.isSafeInteger(version)&&version>0)query.set('version',String(version));
    return base+'?'+query;
  }
  const entries=query.data.pages.flatMap(page=>page.entries);
  return <Surface className={beta?'beta-history-days':'detail'}>
    {beta?historyDays(entries).map(day=><section className="beta-history-day" key={day.rows[0]!.entry.id}>
      <h3>{day.label}</h3>
      <div className="sheet">{day.rows.map(row=><Entry key={row.entry.id} {...row} financeHref={related('finance')}
        settlementHref={related('settlement',row.entry.after.version)} linkState={betaChildState(location.state)}/>)}</div>
    </section>):<><Heading level={2}>{query.data.pages[0]!.title}</Heading>{entries.map(entry=><Entry key={entry.id} entry={entry}/>)}</>}
    {!query.data.pages[0]!.entries.length&&<EmptyNotice>尚無修改記錄；舊報名仍按原順序保留。</EmptyNotice>}{query.error&&<Failure error={query.error} retry={()=>void (query.isFetchNextPageError?query.fetchNextPage():query.refetch())}/>} {query.hasNextPage&&<Button variant="secondary" disabled={query.isFetching} onClick={()=>void query.fetchNextPage()}>載入更早記錄</Button>}</Surface>;
}
