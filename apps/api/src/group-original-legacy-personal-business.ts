import { optionalEffect } from './optional-effect';
import type {FastifyRequest} from 'fastify';
import {legacyMusicFields,type DB} from '@qgroup/database';
import type {MusicFields} from '@qgroup/contracts';
import {DomainError,musicNameKey} from '@qgroup/domain';
import {z} from 'zod';
import {accountProfile} from './account-nickname';
import {normalizeMusicFields} from './music-fields';
import {groupMusicProfileActiveSQL} from './group-music-profile-data';
import type {PaymentCodeSourceReader} from './payment-codes';
import {createOriginalPaymentSource} from './group-original-payment-source';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';

const rosterFields=['id','nickname','note','status','payer_kind','manager_name','withdrawal_requested','withdrawal_reason','created_at','updated_at','party_id','queue_mode','accepted_conditions_version','confirmation_state','attendance','attendance_note','arrived_at','left_at'] as const;
const musicNameSQL="COALESCE(NULLIF(f.name,''),NULLIF(l.name,''),u.nickname,'未命名成分')";
const musicJoins='LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN users u ON u.id=p.user_id';
type Fields=z.infer<typeof MusicFields>;
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));

/** Only the original registrar can bind this repository. Account authority and
 * names retain their old meaning; no public group selector enters its queries. */
export function createOriginalLegacyPersonalBusiness(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const groupId=originalAdministrationGroup(db,binding,request);
 const bound=()=>{
  if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original personal namespace changed');
  if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(groupId))throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
 };
 const required=()=>{bound();if(!db.inTransaction)throw Error('Original personal business requires its receipt transaction');};
 const plain=<T extends {group_id:string}>(row:T)=>{const {group_id,...value}=row;void group_id;return value;};
 function affected(userId:string){bound();return (db.prepare("SELECT DISTINCT e.* FROM events e JOIN attendees a ON a.group_id=e.group_id AND a.event_id=e.id WHERE e.group_id=? AND a.user_id=? AND a.status!='withdrawn' ORDER BY e.id").all(groupId,userId) as {group_id:string}[]).map(plain);}
 function attendees(userId:string){bound();return (db.prepare("SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id WHERE a.group_id=? AND a.event_id IN (SELECT event_id FROM attendees WHERE group_id=? AND user_id=? AND status!='withdrawn') ORDER BY a.id").all(groupId,groupId,userId) as {group_id:string}[]).map(plain);}
 function notifications(userId:string,ids:readonly number[]){bound();return ids.flatMap(id=>db.prepare('SELECT id,read_at FROM notifications WHERE group_id=? AND id=? AND user_id=?').all(groupId,id,userId)) as {id:number;read_at:string|null}[];}
 function markRead(userId:string,ids:readonly number[],stamp:string){required();for(const id of ids)db.prepare('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE group_id=? AND id=? AND user_id=?').run(stamp,groupId,BigInt(id),userId);}
 function bot(){bound();return db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(groupId);}
 const paymentSource=createOriginalPaymentSource(db);if(!paymentSource||paymentSource.groupId!==groupId)throw Error('Original payment source binding differs');
 const readSource:PaymentCodeSourceReader=(...args)=>{bound();return paymentSource.read(...args);};
 const frozenSourceRaw=(input:Parameters<PaymentCodeSourceReader>[2])=>{bound();return paymentSource.frozenRaw(input);};
 function snapshot(id:string){bound();const rows=db.prepare('SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name,p.queue_mode FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq').all(groupId,id) as Record<string,string|number|null>[];return new Map(rows.map(row=>[String(row.id),Object.fromEntries(rosterFields.map(field=>[field,row[field]]))]));}
 function nicknameBot(id:string,enabledDefault:boolean){bound();const row=bot() as {config_json:string}|undefined;if(!row)return;const policy=z.object({enabled:z.boolean().optional()}).parse(JSON.parse(row.config_json));if(!(policy.enabled??enabledDefault))return;
  const e=db.prepare('SELECT visibility,lifecycle,status,bot_enabled FROM events WHERE group_id=? AND id=?').get(groupId,id) as {visibility:string;lifecycle:string;status:string;bot_enabled:number};
  if(e.visibility!=='public'||e.lifecycle==='draft'||e.status==='deleted'||!e.bot_enabled)db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status IN ('pending','sending')").run(groupId,id);
 }
 function rosterNickname(userId:string,nickname:string,now:()=>Date,enabledDefault:boolean,hookError:(details:{eventId:string},message:string)=>void,forceRevision=false){
  required();const before=accountProfile(db,userId),stamp=now().toISOString();if(nickname===before.nickname&&!forceRevision)return before;
  const ids=db.prepare("SELECT DISTINCT event_id FROM attendees WHERE group_id=? AND user_id=? AND status!='withdrawn' ORDER BY event_id").all(groupId,userId) as {event_id:string}[],snapshots=ids.map(row=>({id:row.event_id,before:snapshot(row.event_id)}));
  const profile=db.prepare('SELECT nickname,revision FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupId,userId) as {nickname:string;revision:number}|undefined;
  if(profile&&profile.nickname!==nickname){
   if(db.prepare('UPDATE group_member_profiles SET nickname=?,revision=revision+1,updated_at=? WHERE group_id=? AND user_id=? AND revision=?').run(nickname,stamp,groupId,userId,profile.revision).changes!==1)throw unavailable();
   if(db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,?,?,?,?,?)').run(groupId,userId,profile.revision+1,'account:'+userId,JSON.stringify(profile),JSON.stringify({nickname,revision:profile.revision+1}),stamp).changes!==1)throw unavailable();
  }
  db.prepare('UPDATE users SET nickname=? WHERE id=?').run(nickname,userId);
  for(const e of snapshots){const after=snapshot(e.id),changed=[...new Set([...e.before.keys(),...after.keys()])].sort().filter(id=>JSON.stringify(e.before.get(id))!==JSON.stringify(after.get(id)));if(!changed.length)continue;
   const prior={participants:changed.filter(id=>e.before.has(id)).map(id=>e.before.get(id))},current={participants:changed.filter(id=>after.has(id)).map(id=>after.get(id))};db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,e.id);
   const version=(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,e.id) as {revision:number}).revision;
   db.prepare("INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,'nickname_changed',?,?,'',?)").run(groupId,e.id,version,userId,before.nickname,JSON.stringify(prior),JSON.stringify(current),stamp);
   optionalEffect(db,()=>nicknameBot(e.id,enabledDefault),()=>{hookError({eventId:e.id},'Nickname bot hook failed; account write preserved');});
  }
  db.prepare("INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,'nickname_changed',?,?)").run(userId,JSON.stringify({before:before.nickname,after:nickname}),stamp);return accountProfile(db,userId);
 }
 function fields(profileId:string):Fields{bound();const row=db.prepare(`SELECT p.id AS profileId,${musicNameSQL} AS name,f.note,f.note_at AS noteAt,f.gender,f.gender_public AS genderPublic,COALESCE(f.revision,0) AS revision,l.fields_json AS sourceFields FROM music_profiles p ${musicJoins} WHERE p.group_id=? AND p.id=? AND ${groupMusicProfileActiveSQL()}`).get(groupId,profileId) as Omit<Fields,'genderPublic'>&{genderPublic:number|null;sourceFields:string|null}|undefined;
  if(!row)throw withApiError(new DomainError('NO_PROFILE','請先保存成分，再編輯成分資料',404));if(row.genderPublic===null)return {profileId,revision:0,...legacyMusicFields(row.name,row.sourceFields??'{}')};return {profileId,name:row.name,note:row.note,noteAt:row.noteAt,gender:row.gender,genderPublic:!!row.genderPublic,revision:row.revision};
 }
 function saveNickname(user:{id:string},nickname:string,now:()=>Date,enabledDefault=false,hookError:(details:{eventId:string},message:string)=>void=()=>{}){
  required();const profile=db.prepare(`SELECT p.id FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND ${groupMusicProfileActiveSQL()}`).get(groupId,user.id) as {id:string}|undefined;
  if(!profile)return rosterNickname(user.id,nickname,now,enabledDefault,hookError);
  const before=fields(profile.id),epoch=(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(groupId,user.id) as {epoch:number}|undefined)?.epoch??0,next=normalizeMusicFields({...before,name:nickname,musicEpoch:epoch},before);
  if(next.name!==before.name){const names=db.prepare(`SELECT ${musicNameSQL} AS name FROM music_profiles p ${musicJoins} WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} AND p.id!=?`).all(groupId,before.profileId) as {name:string}[];if(names.some(row=>musicNameKey(row.name)===musicNameKey(next.name)))throw withApiError(new DomainError('MUSIC_NAME_IN_USE','此成分稱呼已被使用，請更換；如為你的成分，請先找回',409));}
  const canSync=!!musicNameKey(next.name)&&Array.from(next.name).length<=24&&!/[\x00-\x1f\x7f]/.test(next.name),accountChanged=canSync&&accountProfile(db,user.id).nickname!==next.name;
  if(canSync)rosterNickname(user.id,next.name,now,enabledDefault,hookError,next.name!==before.name);
  const stamp=now().toISOString();if(accountChanged||next.name!==before.name||next.note!==before.note||next.gender!==before.gender||next.genderPublic!==before.genderPublic){
   next.noteAt=next.note!==before.note?next.note?now().getTime()/1000:0:before.noteAt;
   db.prepare('INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(group_id,profile_id) DO UPDATE SET name=excluded.name,note=excluded.note,note_at=excluded.note_at,gender=excluded.gender,gender_public=excluded.gender_public,revision=excluded.revision,updated_at=excluded.updated_at').run(groupId,before.profileId,next.name,next.note,next.noteAt,next.gender,Number(next.genderPublic),before.revision+1,stamp);
   db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,groupId,before.profileId);
   db.prepare('INSERT INTO music_field_history(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(groupId,before.profileId,before.revision+1,user.id,JSON.stringify(before),JSON.stringify({profileId:before.profileId,...next,revision:before.revision+1}),stamp);
  }return accountProfile(db,user.id);
 }
 bound();return {affected,attendees,notifications,markRead,bot,readSource,frozenSourceRaw,saveNickname};
}
