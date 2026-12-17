import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {SettlementRoom,SettlementPaymentChoices,SettlementReceiptChoice,StoredSettlementSnapshot,type PaymentKind} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createOriginalFinanceSources} from './group-original-finance-sources';
import {financeParties,storedFinance} from './finance-context';
import {financeTransaction} from './finance';
import {settlementRoster,settlementFail,type SettlementRosterRow,type SettlementUser} from './settlement-context';
import type {SettlementCalculationSources,Invoice} from './settlement-calculation';
import type {SettlementPublicationSources} from './settlement-publication-sources';
import {ownedPaymentCode,type ResolvedPaymentCode} from './payment-codes';
import {imageDigest,paymentImage,putPaymentImage,readPaymentImage} from './payment-media';
import {projectJournal} from './finance-projection';
import type {EventRow} from './activity-arrangements';

const kinds:z.infer<typeof PaymentKind>[]=['wechat','alipay','other'];
function paymentFail(message:string,status=400):never{throw new DomainError('PAYMENT_CODE',message,status);}
/** Original account authorization is performed by the retained registrar.
 * No group membership or group nickname is substituted for that authorization. */
export function createOriginalSettlementSources(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:SettlementUser){
  const groupId=originalAdministrationGroup(db,binding,request),id=event.id;
  const finance=createOriginalFinanceSources(db,binding,request);
  const bound=()=>{if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original settlement namespace changed');};
  const required=()=>{bound();if(!db.inTransaction)throw Error('Original settlement requires its business transaction');};
  const authorize=()=>{bound();if(!finance.scopes(event,user.id).has('settlement'))settlementFail('只有發起者或指定結算人可以管理結算',403);};
  const version=()=>{bound();return (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,id) as {version:number}).version;};
  const detail=(v=version())=>{bound();const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(groupId,id,v) as {snapshot_json:string}|undefined;return row?storedFinance(StoredSettlementSnapshot,row.snapshot_json):null;};
  const conditions=()=>{bound();return db.prepare('SELECT version,snapshot_json FROM event_conditions WHERE group_id=? AND event_id=?').all(groupId,id) as {version:number;snapshot_json:string}[];};
  const roomPlan=()=>{bound();const row=db.prepare('SELECT version,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(groupId,id) as {version:number;snapshot_json:string}|undefined;return {version:row?.version??0,rooms:row?z.array(SettlementRoom).parse(JSON.parse(row.snapshot_json)):[]};};
  const currentRooms=()=>{const prior=detail();return prior?prior.rooms??[]:roomPlan().rooms;};
  const bill=()=>{bound();return db.prepare('SELECT total_cents FROM settlements WHERE group_id=? AND event_id=?').get(groupId,id) as {total_cents:number}|undefined;};
  const people=()=>{bound();return db.prepare(`SELECT a.id,a.status,a.attendance,a.manager_id,a.user_id,a.payer_kind,a.accepted_conditions_version,a.confirmation_state,a.withdrawal_requested,COALESCE(u.nickname,a.name) AS name,m.nickname AS manager_name,o.payer_id AS origin_id,o.payer_name AS origin_name FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id WHERE a.group_id=? AND a.event_id=? AND a.status!='invited' ORDER BY p.seq,a.seq`).all(groupId,id) as SettlementRosterRow[];};
  const entries=()=>finance.entries(id);
  const roster=()=>settlementRoster(db,event,user,{conditions,people,entries,roles:()=>finance.roles(id)});
  const publishedBy=(v:number,userId=user.id)=>{bound();return !!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=? AND actor_id=?').get(groupId,id,v,userId);};
  const existingCodes=(v:number):ResolvedPaymentCode[]=>{
    bound();const rows=(db.prepare('SELECT kind,name,digest FROM settlement_code_images WHERE group_id=? AND event_id=? AND version=?').all(groupId,id,v) as ResolvedPaymentCode['meta'][]).sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind));
    if(rows.length)return rows.map(meta=>({meta,raw:readPaymentImage(db,meta.digest)}));
    const old=db.prepare('SELECT qr_image FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(groupId,id,v) as {qr_image:Buffer|null}|undefined;
    return old?.qr_image?[{meta:{kind:'other',name:'',digest:imageDigest(old.qr_image)},raw:old.qr_image}]:[];
  };
  const receipt=(v:number,value:z.infer<typeof SettlementReceiptChoice>)=>{
    bound();const choice=SettlementReceiptChoice.parse(value);if(choice===null)return null;if(typeof choice==='string')return paymentImage(choice);
    if(choice.version>v)paymentFail('消費憑證不存在，請重新選擇圖片');
    const row=db.prepare('SELECT digest FROM settlement_receipt_images WHERE group_id=? AND event_id=? AND version=? AND item_id=?').get(groupId,id,choice.version,choice.item_id) as {digest:string}|undefined;
    if(row)return readPaymentImage(db,row.digest);
    const old=db.prepare('SELECT image FROM settlement_receipts WHERE group_id=? AND event_id=? AND version=? AND item_id=?').get(groupId,id,choice.version,choice.item_id) as {image:Buffer}|undefined;
    if(!old?.image)paymentFail('消費憑證不存在，請重新選擇圖片');return old.image;
  };
  const codes=(v:number,values:z.infer<typeof SettlementPaymentChoices>)=>{
    bound();return SettlementPaymentChoices.parse(values).map(choice=>{
      if('code_id' in choice){const row=ownedPaymentCode(db,user.id,choice.code_id);if(row.kind!==choice.kind)paymentFail('收款碼類別不一致，請重新選擇');return {meta:{kind:row.kind,name:row.name,digest:row.digest},raw:readPaymentImage(db,row.digest)};}
      if('image' in choice){const raw=paymentImage(choice.image);return {meta:{kind:choice.kind,name:choice.name,digest:imageDigest(raw)},raw};}
      if(choice.version>v)paymentFail('原版收款碼不存在，請重新選擇');
      if(!publishedBy(choice.version))paymentFail('收款人已變更，請選擇目前帳號自己的收款碼',403);
      const prior=existingCodes(choice.version).find(c=>c.meta.kind===choice.kind);if(!prior)paymentFail('原版收款碼不存在，請重新選擇');return prior;
    }).sort((a,b)=>kinds.indexOf(a.meta.kind)-kinds.indexOf(b.meta.kind));
  };
  const calculation:SettlementCalculationSources={authorize,version,roster,detail,roomPlan,currentRooms,
    canManageRooms:()=>finance.scopes(event,user.id).has('owner'),hasBill:()=>!!bill(),
    journalRoomIds:()=>{const rows=entries(),state=projectJournal(rows);return new Set(rows.filter(e=>!state.reversed.has(e.id)&&e.payload.room_id).map(e=>e.payload.room_id!));},
    receipt,codes,entries,parties:()=>financeParties(db,event,user.id,entries(),finance.reports(id),finance).parties,
    transaction:(input,now,rooms)=>financeTransaction(db,event,user,input,false,now,rooms,finance)};
  const publication:SettlementPublicationSources={detail,bill,current:()=>finance.current(id),
    history(v:number,snapshot:Invoice,stamp:string,actor:SettlementUser,kind:string,fields:string){required();db.prepare('INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,?,?,?,?,NULL,?,?,?,?,?)').run(groupId,id,v,snapshot.total_cents,Math.max(1,snapshot.people.length),snapshot.note,stamp,actor.id,actor.nickname,kind,fields);},
    insertDetail(v,json){required();db.prepare('INSERT INTO settlement_details(group_id,event_id,version,snapshot_json) VALUES(?,?,?,?)').run(groupId,id,v,json);},
    attachCodes(v,values,now){required();for(const {meta,raw} of values)db.prepare('INSERT INTO settlement_code_images(group_id,event_id,version,kind,name,digest) VALUES(?,?,?,?,?,?)').run(groupId,id,v,meta.kind,meta.name,putPaymentImage(db,raw,now));},
    insertReceipt(v,itemId,raw,now){required();db.prepare('INSERT INTO settlement_receipt_images(group_id,event_id,version,item_id,digest) VALUES(?,?,?,?,?)').run(groupId,id,v,itemId,putPaymentImage(db,raw,now));},
    saveBill(snapshot,stamp){required();db.prepare('INSERT INTO settlements(group_id,event_id,total_cents,headcount,qr_image,note,updated_at) VALUES(?,?,?,?,NULL,?,?) ON CONFLICT(group_id,event_id) DO UPDATE SET total_cents=excluded.total_cents,headcount=excluded.headcount,qr_image=NULL,note=excluded.note,updated_at=excluded.updated_at').run(groupId,id,snapshot.total_cents,Math.max(1,snapshot.people.length),snapshot.note,stamp);},
    insertExpense(uid,json,occurred,actor,stamp){required();db.prepare('INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,?,?,\'expense\',?,?,?,?,?)').run(groupId,uid,id,json,occurred,actor.id,actor.nickname,stamp);},
    audit(current,actor,action,before,after,reason,stamp){finance.audit(current,actor,action,before,after,reason,stamp,JSON.stringify);},
    recipients(){bound();return db.prepare("SELECT DISTINCT manager_id FROM attendees WHERE group_id=? AND event_id=? AND status!='invited'").all(groupId,id) as {manager_id:string}[];},
    notify(userId,title,v,stamp){required();db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'settlement_updated',?,?)").run(groupId,userId,id,title+' 已发布逐人结算第 '+v+' 版，请查看应付与付款归属',stamp);},
  };
  bound();return {authorize,conditions,version,detail,publishedBy,existingCodes,calculation,publication};
}
