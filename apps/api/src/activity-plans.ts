import {randomBytes} from 'node:crypto';
import {type DB,type GroupContext,hasActivityPlans} from '@qgroup/database';
import {PlanningRound,type PlanningCommand,type PlanningQuery,type ActivityPlan} from '@qgroup/contracts';
import type {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {legacyStamp,activityDate} from './activity-arrangements';
import {createGroupActivity} from './group-activity-commands';
import {requireGroupActivityAccess} from './group-activities-repository';
import {addGroupNotification} from './group-activity-arrangements';
import {safeAvatar} from './qq-provider';
import type {GroupAdmission} from './group-admission';
import {isOriginalSiteGroup} from './group-legacy-identity';

type Round=z.infer<typeof PlanningRound>;
type Command=z.infer<typeof PlanningCommand>;
type Row={id:string;owner_id:string;revision:number;current_json:string;previous_json:string|null;closed_at:string|null;event_id:string|null};
type Answer={user_id:string;mode:Round['mode'];ballot:number;choices:string|null};
type Options={qqClientId?:string;admission?:GroupAdmission};
const changed=()=>withApiError(new DomainError('PLAN_CHANGED','調查或回覆已變更，請重新核對後再提交。',409));
const unavailable=()=>withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));
const expired=(round:Round,now:Date)=>!!round.deadline&&Date.parse(round.deadline)<=+now;

function encode(round:Round,now:Date,unchanged=0){
 const deadline=round.deadline?Date.parse(activityDate(round.deadline)):null;
 if(deadline!==null&&deadline<=+now)throw withApiError(new DomainError('PLAN_DEADLINE','回覆截止時間必須晚於現在。',400));
 if(round.mode==='poll'){
  const unique=new Set<string>();
  for(const [index,option] of round.slots.entries()){
   if('day' in option){
    // A date vote closes before the first local day. It has no implied start time.
    const boundary=Date.parse(activityDate(option.day+'T00:00:00+08:00'));
    if((index>=unchanged&&boundary<=Math.max(deadline??0,+now))||unique.has(option.day))
     throw withApiError(new DomainError('PLAN_DATE','日期不可重複，且須晚於今天和回覆截止日。',400));
    unique.add(option.day);
    continue;
   }
   const start=activityDate(option.start),end=activityDate(option.end);
   const duration=Date.parse(end)-Date.parse(start);
   if((index>=unchanged&&Date.parse(start)<=Math.max(deadline??0,+now))||duration<=0||duration>86400000||unique.has(start+end))
    throw withApiError(new DomainError('PLAN_SLOT','時段不可重複，且須在截止後開始，時長不得超過一天。',400));
   unique.add(start+end);
  }
 }
 return JSON.stringify(round);
}
function find(db:DB,c:GroupContext,id:string){
 const row=db.prepare('SELECT * FROM activity_plans WHERE group_id=? AND id=?').get(c.groupId,id) as Row|undefined;
 if(!row)throw unavailable();
 if(row.event_id)requireGroupActivityAccess(db,c,row.event_id);
 return row;
}
function recipients(db:DB,c:GroupContext,id:string,options:Options){
 const ids=(db.prepare(`SELECT DISTINCT a.user_id FROM activity_plan_answers a
  JOIN group_memberships m ON m.group_id=a.group_id AND m.user_id=a.user_id AND m.status='active'
  WHERE a.group_id=? AND a.plan_id=? AND a.choices IS NOT NULL AND a.user_id!=?
  AND (a.mode='poll' OR NOT EXISTS(SELECT 1 FROM activity_plan_answers b
   WHERE b.group_id=a.group_id AND b.plan_id=a.plan_id AND b.user_id=a.user_id AND b.mode='poll'))
  AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=a.user_id)
  AND NOT EXISTS(SELECT 1 FROM panel_blacklist b WHERE b.user_id=a.user_id AND b.blocked=1)`).all(c.groupId,id,c.actorId) as {user_id:string}[]).map(x=>x.user_id);
 if(ids.length&&options.admission?.enabled&&isOriginalSiteGroup(db,c)){
  const check=options.admission.checkMany(ids);
  return ids.filter(id=>check.accounts.get(id)?.allowed);
 }
 return ids;
}
function view(db:DB,c:GroupContext,row:Row,now:Date,detail:boolean,options:Options):z.infer<typeof ActivityPlan>{
 const organizer=row.owner_id===c.actorId;
 const answers=db.prepare('SELECT user_id,mode,ballot,choices FROM activity_plan_answers WHERE group_id=? AND plan_id=? ORDER BY updated_at,user_id').all(c.groupId,row.id) as Answer[];
 const profile=db.prepare(`SELECT p.nickname,ep.avatar_url FROM group_member_profiles p
  LEFT JOIN external_identities ei ON ei.user_id=p.user_id AND ei.provider='qq' AND ei.client_id=?
  LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
  WHERE p.group_id=? AND p.user_id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=p.user_id)`);
 function person(id:string){
  const p=profile.get(options.qqClientId??'',c.groupId,id) as {nickname:string;avatar_url:string|null}|undefined;
  return {name:p?.nickname||'參與者',avatar:safeAvatar(p?.avatar_url??'')};
 }
 const prior=row.previous_json?PlanningRound.parse(JSON.parse(row.previous_json)):null;
 // A poll ballot supersedes an earlier expression of interest, even on withdrawal.
 const voted=new Set(answers.filter(a=>a.mode==='poll').map(a=>a.user_id));
 type Choice=number[]|'interested';
 function stats(round:Round,closed:boolean){
  const totals=round.mode==='poll'?round.slots.map(()=>0):[];
  let unavailable=0,undecided=0,count=0,mine:Choice|null=null;
  let pendingReview=0,pendingUnavailable=0,newFrom:number|undefined;
  const people:{name:string;avatar:string;choices:Choice;pendingReview?:boolean}[]=[];
  for(const a of answers){
   const carried=round.mode==='poll'&&a.mode==='interest'&&prior?.mode==='interest'&&!voted.has(a.user_id);
   if((a.mode!==round.mode&&!carried)||!a.choices)continue;
   // Only ballots predating an append carry a snapshot of the old option count.
   const raw:Choice|{seen:number;votes:number[]}=carried?'interested':JSON.parse(a.choices);
   const stale=typeof raw==='object'&&!Array.isArray(raw)?raw:null;
   const choices=typeof raw==='string'||Array.isArray(raw)?raw:raw.votes;
   if(stale){
    pendingReview++;
    if(!choices.length)pendingUnavailable++;
    if(a.user_id===c.actorId)newFrom=stale.seen;
   }
   count++;
   if(choices==='interested')undecided++;
   else if(!choices.length){if(!stale)unavailable++;}
   else if(round.mode==='poll')for(const index of choices)totals[index]=totals[index]!+1;
   if(a.user_id===c.actorId)mine=choices;
   if((organizer||(!round.privateNames&&(!carried||!prior?.privateNames)))&&(detail||people.length<4))people.push({...person(a.user_id),choices:detail?choices:[],pendingReview:detail&&stale?true:undefined});
  }
  return {round,closed,count,totals,unavailable,undecided,pendingReview,pendingUnavailable,newFrom,mine,people};
 }
 const current=PlanningRound.parse(JSON.parse(row.current_json));
 return {...stats(current,!!row.closed_at||expired(current,now)),id:row.id,revision:row.revision,organizer,owner:person(row.owner_id),
  ballot:answers.find(a=>a.mode===current.mode&&a.user_id===c.actorId)?.ballot??0,published:!!row.event_id,
  recipients:organizer&&detail&&!row.event_id?recipients(db,c,row.id,options).length:0,
  history:detail&&prior?[stats(prior,true)]:[]};
}
// A withdrawn poll answer supersedes an earlier expression of interest.
export const effectiveAnswer=`SELECT CASE WHEN a.mode='interest' AND a.choices IS NOT NULL THEN '"interested"' ELSE a.choices END
 FROM activity_plan_answers a
 WHERE a.group_id=activity_plans.group_id AND a.plan_id=activity_plans.id AND a.user_id=@viewer
 ORDER BY a.mode='poll' DESC LIMIT 1`;

export function readPlans(db:DB,c:GroupContext,q:z.infer<typeof PlanningQuery>,now:Date,options:Options){
 if(!hasActivityPlans(db))return {enabled:false,page:q.page,hasMore:false,plans:[]};
 const closed="(closed_at IS NOT NULL OR julianday(NULLIF(json_extract(current_json,'$.deadline'),''))<=julianday(@now))";
 const rows=q.id?[find(db,c,q.id)]:db.prepare(`SELECT * FROM activity_plans WHERE group_id=@group AND event_id IS NULL
  AND (@filter!='answered' OR (${effectiveAnswer}) IS NOT NULL)
  AND (@filter!='hosted' OR owner_id=@viewer)
  AND (@filter='hosted' OR COALESCE(${closed},0)=(@filter='past'))
  AND (@mode='' OR json_extract(current_json,'$.mode')=@mode)
  AND instr(lower(json_extract(current_json,'$.title')||' '||json_extract(current_json,'$.location')||' '||json_extract(current_json,'$.category')),lower(@q))>0
  ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET @offset`).all({group:c.groupId,viewer:c.actorId,now:now.toISOString(),filter:q.filter,mode:q.mode??'',q:q.q,offset:(q.page-1)*20}) as Row[];
 return {enabled:true,page:q.page,hasMore:rows.length>20,plans:rows.slice(0,20).map(row=>view(db,c,row,now,!!q.id,options))};
}

// Before publication there is deliberately no events row to reference. Reserve
// inbox cursors under the same immediate transaction, keeping FK integrity.
function invite(db:DB,c:GroupContext,id:string,targets:string[],title:string,published:boolean,stamp:string,added?:string){
 if(!targets.length)return;
 const message='「'+title+'」'+(published?'已開放正式報名，請自行報名。':added?'新增了候選'+added+'，請確認是否方便。':'可以選擇時間了。');
 if(published){
  for(const user of targets)addGroupNotification(db,c,id,user,'plan_published',message,stamp);
  return;
 }
 db.prepare("INSERT INTO sqlite_sequence(name,seq) SELECT 'notifications',0 WHERE NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name='notifications')").run();
 const reserve=db.prepare("UPDATE sqlite_sequence SET seq=seq+? WHERE name='notifications' RETURNING seq").safeIntegers().get(BigInt(targets.length)) as {seq:bigint};
 // One reminder per survey and person. Move it above the old read cursor.
 const save=db.prepare(`INSERT INTO activity_plan_notices(group_id,plan_id,user_id,id,message,created_at) VALUES(?,?,?,?,?,?)
  ON CONFLICT(group_id,plan_id,user_id) DO UPDATE SET id=excluded.id,message=excluded.message,created_at=excluded.created_at,read_at=NULL`);
 targets.forEach((user,i)=>save.run(c.groupId,id,user,BigInt(reserve.seq)-BigInt(i),message,stamp));
}

export function writePlan(db:DB,c:GroupContext,cmd:Command,now:Date,options:Options){
 if(!hasActivityPlans(db))throw unavailable();
 const stamp=legacyStamp(now);
 if(cmd.action==='create'){
  const id='plan-'+randomBytes(8).toString('hex');
  db.prepare('INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,?,?,?,?)').run(c.groupId,id,c.actorId,encode(cmd.round,now),stamp);
  return {id,notified:0};
 }
 const id=cmd.id,row=find(db,c,id),round=PlanningRound.parse(JSON.parse(row.current_json));
 if(row.event_id)throw changed();
 const closed=!!row.closed_at||expired(round,now);
 if(cmd.action==='respond'){
  if(closed||round.mode!==cmd.mode||round.mode==='poll'&&cmd.slotCount!==undefined&&cmd.slotCount!==round.slots.length)throw changed();
  const key=[c.groupId,id,cmd.mode,c.actorId];
  const previous=db.prepare('SELECT ballot FROM activity_plan_answers WHERE group_id=? AND plan_id=? AND mode=? AND user_id=?').get(...key) as {ballot:number}|undefined;
  if((previous?.ballot??0)!==cmd.ballot)throw changed();
  const choices=cmd.choices;
  if(choices&&(choices==='interested'?round.mode!=='poll':round.mode==='interest'?choices.length!==1||choices[0]!==0:
    new Set(choices).size!==choices.length||choices.some(i=>i>=round.slots.length)))
    throw withApiError(new DomainError('PLAN_CHOICE','請核對所選時段。',400));
  db.prepare(`INSERT INTO activity_plan_answers VALUES(?,?,?,?,?,?,?)
   ON CONFLICT(group_id,plan_id,mode,user_id) DO UPDATE SET ballot=excluded.ballot,choices=excluded.choices,updated_at=excluded.updated_at`)
   .run(...key,cmd.ballot+1,choices===null?null:JSON.stringify(choices),stamp);
  db.prepare('UPDATE activity_plans SET revision=revision+1 WHERE group_id=? AND id=?').run(c.groupId,id);
  return {id,notified:0};
 }
 if(row.owner_id!==c.actorId)throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
 if(row.revision!==cmd.revision)throw changed();
 if(cmd.action==='close'){
  if(closed)throw changed();
  db.prepare('UPDATE activity_plans SET closed_at=?,revision=revision+1 WHERE group_id=? AND id=?').run(stamp,c.groupId,id);
  return {id,notified:0};
 }
 if(cmd.action==='append'){
  if(closed||round.mode!=='poll')throw changed();
  // Keep indices stable for every recorded ballot. Never edit or remove an existing option.
  const extended=PlanningRound.safeParse({...round,slots:[...round.slots,...cmd.slots]});
  if(!extended.success)throw withApiError(new DomainError('PLAN_APPEND','請沿用原調查的日期或時段格式，合計最多 8 項。',400));
  db.prepare('UPDATE activity_plans SET current_json=?,revision=revision+1 WHERE group_id=? AND id=?')
   .run(encode(extended.data,now,round.slots.length),c.groupId,id);
  // Preserve the first unseen index across repeated additions and leave
  // withdrawn answers, interest-only replies and original vote numbers intact.
  db.prepare(`UPDATE activity_plan_answers SET choices=json_object('seen',?,'votes',json(choices))
   WHERE group_id=? AND plan_id=? AND mode='poll' AND json_type(choices)='array'`)
   .run(round.slots.length,c.groupId,id);
  const targets=cmd.notify?recipients(db,c,id,options):[];
  invite(db,c,id,targets,round.title,false,stamp,'day' in cmd.slots[0]!?'日期':'時段');
  return {id,notified:targets.length};
 }
 const targets=cmd.notify?recipients(db,c,id,options):[];
 if(cmd.action==='advance'){
  if(round.mode!=='interest')throw changed();
  db.prepare('UPDATE activity_plans SET previous_json=current_json,current_json=?,revision=revision+1,closed_at=NULL WHERE group_id=? AND id=?')
   .run(encode(cmd.round,now),c.groupId,id);
 }else{
  const values=cmd.values;
  if(values.botEnabled||values.visibility!=='public'||Date.parse(activityDate(values.deadline))<=+now)
    throw withApiError(new DomainError('PLAN_PUBLICATION','請確認公開報名設定與截止時間。',400));
  createGroupActivity(db,c,{values,publish:true,confirm:true,acceptConditions:true},now,{enabled:false},undefined,id);
  db.prepare('UPDATE activity_plans SET event_id=id,closed_at=COALESCE(closed_at,?),revision=revision+1 WHERE group_id=? AND id=?').run(stamp,c.groupId,id);
 }
 invite(db,c,id,targets,cmd.action==='publish'?cmd.values.title:cmd.round.title,cmd.action==='publish',stamp);
 return {id,notified:targets.length};
}
