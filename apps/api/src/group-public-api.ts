import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireGroupService, withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { GroupId } from '@qgroup/contracts';
import { z } from 'zod';
import type { EventRow } from './activity-arrangements';
import { legacyStamp } from './activity-arrangements';
import { groupActivityNameSQL } from './group-activity-names';
const prefix='/api/public/v2/groups';
const visible="visibility='public' AND lifecycle!='draft' AND status!='deleted'";
const active=['confirmed','waiting','tentative'] as const;
const maximumEvents=10000, maximumBytes=4*1024*1024;
export class GroupPartnerError extends Error {
  constructor(message:string,readonly status:number){super(message);}
}
/** Raw headers matter: Node can silently retain only the first Authorization. */
export function groupServiceBearer(request:FastifyRequest){
  const values:string[]=[];
  for(let i=0;i<request.raw.rawHeaders.length;i+=2)if(request.raw.rawHeaders[i]!.toLowerCase()==='authorization')values.push(request.raw.rawHeaders[i+1]!);
  const match=values.length===1?/^Bearer[ \t]+([A-Za-z0-9_-]{32,128})$/i.exec(values[0]!):null;
  if(!match)throw new GroupPartnerError('Valid API key required',401);
  return match[1]!;
}
function service(context:GroupContext,purpose:'partner_read'|'group_name'){
  if(context.authority!=='service'||context.servicePurpose!==purpose||!context.credentialHash)throw new GroupPartnerError('Group service unavailable',404);
}
function bounded<T extends object>(value:T):T{
  if(Buffer.byteLength(JSON.stringify(value))>maximumBytes)throw new GroupPartnerError('Activity snapshot exceeds service limit',503);
  return value;
}
function eventRows(db:DB,groupId:string,where=visible,args:string[]=[]){
  const rows=db.prepare('SELECT * FROM events WHERE group_id=? AND '+where+' ORDER BY starts_at,id LIMIT ?').all(groupId,...args,maximumEvents+1) as EventRow[];
  if(rows.length>maximumEvents)throw new GroupPartnerError('Activity snapshot exceeds service limit',503);
  return rows;
}
function queryValues(raw: string, allowed: string[]) {
  if (raw && raw.split('&').length > 10) throw new GroupPartnerError('Invalid query parameters', 400);
  const query = new URLSearchParams(raw), result = new Map<string, string>();
  for (const [key, value] of query) {
    if (!allowed.includes(key) || result.has(key)) throw new GroupPartnerError('Unknown or repeated query parameter', 400);
    result.set(key, value);
  }
  return result;
}
function number(query: Map<string, string>, key: string, fallback: number, minimum: number, maximum: number) {
  const value = query.get(key) ?? String(fallback);
  if (value.length < 1 || value.length > 9 || /[^0-9]/.test(value) || Number(value) < minimum || Number(value) > maximum)
    throw new GroupPartnerError('Invalid ' + key, 400);
  return Number(value);
}
function summary(db: DB, groupId: string, event: EventRow, now: Date) {
  const counts = { confirmed: 0, waiting: 0, tentative: 0 };
  for (const row of db.prepare('SELECT status,count(*) AS n FROM attendees WHERE group_id=? AND event_id=? GROUP BY status').all(groupId, event.id) as {status: string; n: number}[])
    if (active.includes(row.status as typeof active[number])) counts[row.status as typeof active[number]] = row.n;
  const fields = ['id', 'title', 'category', 'location', 'starts_at', 'duration_hours', 'timezone', 'deadline', 'capacity', 'minimum_participants', 'status', 'lifecycle', 'formation_state', 'actual_started_at', 'actual_ended_at', 'archived_at', 'revision', 'conditions_version', 'created_at'] as const;
  const stamp = legacyStamp(now);
  // Preserve v1's explicit offset and second precision, including imported times.
  const zone = /([+-])(\d{2}):(\d{2})$/.exec(event.starts_at);
  const offset = zone ? (Number(zone[2]) * 60 + Number(zone[3])) * (zone[1] === '-' ? -1 : 1) : 0;
  const end = new Date(Date.parse(event.starts_at) + (event.duration_hours ?? 0) * 3600000);
  return {
    ...Object.fromEntries(fields.map(key => [key, event[key]])),
    bot_enabled: !!event.bot_enabled,
    ends_at: event.duration_hours ? new Date(end.getTime() + offset * 60000).toISOString().slice(0, 19) + (zone?.[0] ?? (event.starts_at.endsWith('Z') ? '+00:00' : '')) : null,
    phase: event.lifecycle === 'scheduled' && event.starts_at <= stamp ? 'ongoing' : event.lifecycle,
    estimated_over: ['scheduled', 'ongoing'].includes(event.lifecycle) && event.duration_hours !== null && end.getTime() <= now.getTime(),
    registration_open: event.lifecycle === 'scheduled' && !!event.registration_open && !event.archived_at && event.status === 'open' && event.deadline > stamp && event.starts_at > stamp,
    withdrawal_deadline: event.withdrawal_deadline || event.deadline,
    counts, minimum_met: counts.confirmed >= event.minimum_participants,
    remaining_capacity: event.capacity ? Math.max(0, event.capacity - counts.confirmed) : null,
    owner_name: (db.prepare(`SELECT ${groupActivityNameSQL('e.group_id','e.owner_id','e.id')} AS name FROM events e WHERE e.group_id=? AND e.id=?`).get(groupId,event.id) as {name:string}).name,
    url: '/g/' + groupId + '/activities/' + encodeURIComponent(event.id),
  };
}
function identities(db: DB, groupId: string, eventId: string) {
  return db.prepare(`SELECT a.id,a.status,a.confirmation_state,CASE WHEN a.user_id IS NULL THEN a.name ELSE ${groupActivityNameSQL('a.group_id','a.user_id','a.event_id')} END AS name,
    CASE WHEN EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=a.user_id) THEN NULL ELSE a.user_id END AS user_id
    FROM attendees a LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
    WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`).all(groupId,eventId) as {
      id: string; status: string; confirmation_state: string; name: string; user_id: string | null;
    }[];
}
function participants(db: DB, groupId: string, event: EventRow) {
  return identities(db, groupId, event.id).filter(p => active.includes(p.status as typeof active[number]))
    .sort((a, b) => active.indexOf(a.status as typeof active[number]) - active.indexOf(b.status as typeof active[number]))
    .map(p => ({ attendee_id: p.id, user_id: p.user_id, name: p.name, status: p.status, confirmation_state: p.confirmation_state }));
}
// Parse only the public projection inputs. Financial and payer fields never flow
// through a browser serializer or a spread of a stored settlement snapshot.
const Rooms = z.array(z.object({ id: z.string(), name: z.string(), person_ids: z.array(z.string()) }));
const Detail = z.object({ people: z.array(z.object({ id: z.string(), name: z.string() })), rooms: Rooms.optional() });
function roomAssignments(db: DB, groupId: string, event: EventRow) {
  const people = identities(db, groupId, event.id), accounts = new Map(people.map(p => [p.id, p.user_id]));
  const current = new Map(people.filter(p => active.includes(p.status as typeof active[number])).map(p => [p.id, p.name]));
  function project(source: z.infer<typeof Rooms>, members: Map<string, string>) {
    const assigned = new Set<string>();
    const rooms = source.map(room => {
      const ids = room.person_ids.filter(id => members.has(id));
      ids.forEach(id => assigned.add(id));
      return { id: room.id, name: room.name, attendee_ids: ids, members: ids.map(id => ({ attendee_id: id, user_id: accounts.get(id) ?? null, name: members.get(id)! })) };
    });
    return { rooms, unassigned_attendee_ids: [...members.keys()].filter(id => !assigned.has(id)) };
  }
  const plan = db.prepare('SELECT version,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(groupId,event.id) as {version: number; snapshot_json: string} | undefined;
  const version = (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,event.id) as {version: number}).version;
  const stored = db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(groupId,event.id, version) as {snapshot_json: string} | undefined;
  const detail = stored ? Detail.parse(JSON.parse(stored.snapshot_json)) : null;
  return {
    planned: { version: plan?.version ?? 0, ...project(plan ? Rooms.parse(JSON.parse(plan.snapshot_json)) : [], current) },
    actual: detail ? { settlement_version: version, ...project(detail.rooms ?? [], new Map(detail.people.map(p => [p.id, p.name]))) } : null,
  };
}

/** One atomic, narrow snapshot. No pagination can mix two source revisions. */
export function readGroupNameEvents(db:DB,context:GroupContext){
  return withGroupTransaction(db,context,()=>{
    service(context,'group_name');
    const rows=db.prepare('SELECT id,location,starts_at,duration_hours,lifecycle,status,archived_at FROM events WHERE group_id=? AND '+visible+' AND bot_enabled=1 ORDER BY starts_at,id LIMIT ?').all(context.groupId,maximumEvents+1) as Pick<EventRow,'id'|'location'|'starts_at'|'duration_hours'|'lifecycle'|'status'|'archived_at'>[];
    if(rows.length>maximumEvents)throw new GroupPartnerError('Activity snapshot exceeds service limit',503);
    const events=rows.map(event=>({
      group_id:context.groupId,id:event.id,location:event.location,starts_at:event.starts_at,
      ends_at:endsAt(event),lifecycle:event.lifecycle,status:event.status,archived_at:event.archived_at,bot_enabled:true,
    }));
    const snapshot=createHash('sha256').update(JSON.stringify(events)).digest('hex');
    return bounded({api_version:2,group_id:context.groupId,snapshot,events});
  });
}
function endsAt(event:Pick<EventRow,'starts_at'|'duration_hours'>){
  const zone=/([+-])(\d{2}):(\d{2})$/.exec(event.starts_at);
  const offset=zone?(Number(zone[2])*60+Number(zone[3]))*(zone[1]==='-'?-1:1):0;
  return event.duration_hours?new Date(Date.parse(event.starts_at)+event.duration_hours*3600000+offset*60000).toISOString().slice(0,19)+(zone?.[0]??(event.starts_at.endsWith('Z')?'+00:00':'')):null;
}
/** A service grant is explicit private group access; anonymous publicActivities is separate.
 * Only events declared public within that group are included. */
export function readGroupPartnerAPI(db:DB,context:GroupContext,suffix:string,rawQuery:string,now:Date):object{
  return withGroupTransaction(db,context,()=>{
    service(context,'partner_read');const groupId=context.groupId,base=prefix+'/'+groupId;
    if(suffix===''){
      queryValues(rawQuery,[]);
      return {api_version:2,group_id:groupId,endpoints:{events:base+'/events',event:base+'/events/{event_id}',participants:base+'/events/{event_id}/participants',rooms:base+'/events/{event_id}/rooms'},pagination:{default_limit:20,maximum_limit:100,continuation:'snapshot'}};
    }
    if(suffix==='/events'){
      const query=queryValues(rawQuery,['limit','offset','lifecycle','status','snapshot']);
      const limit=number(query,'limit',20,1,100),offset=number(query,'offset',0,0,100000000);
      let where=visible;const args:string[]=[];
      for(const [key,allowed] of [['lifecycle',['scheduled','ongoing','ended','cancelled']],['status',['open','closed','cancelled']]] as const){
        if(query.has(key)){const value=query.get(key)!;if(!(allowed as readonly string[]).includes(value))throw new GroupPartnerError('Invalid '+key,400);where+=' AND '+key+'=?';args.push(value);}
      }
      const all=eventRows(db,groupId,where,args).map(event=>summary(db,groupId,event,now));
      // Time-dependent fields must not invalidate a continuation just because the clock ticked.
      const snapshot=createHash('sha256').update(JSON.stringify({groupId,groupRevision:context.groupRevision,policyRevision:context.policyRevision,authorityRevision:context.authorityRevision,
        filter:[query.get('lifecycle')??null,query.get('status')??null],events:all.map(({phase,estimated_over,registration_open,...stable})=>stable)})).digest('hex');
      if(offset>0&&!query.has('snapshot'))throw new GroupPartnerError('Snapshot required for continuation',400);
      if(query.has('snapshot')&&!/^[a-f0-9]{64}$/.test(query.get('snapshot')!))throw new GroupPartnerError('Invalid snapshot',400);
      if(query.has('snapshot')&&query.get('snapshot')!==snapshot)throw new GroupPartnerError('Activity snapshot changed; restart pagination',409);
      return bounded({api_version:2,group_id:groupId,snapshot,events:all.slice(offset,offset+limit),total:all.length,limit,offset,next_offset:offset+limit<all.length?offset+limit:null});
    }
    const match=/^\/events\/([A-Za-z0-9_-]{1,128})(\/participants|\/rooms)?$/.exec(suffix);
    if(!match)throw new GroupPartnerError('Public API endpoint not found',404);queryValues(rawQuery,[]);
    const event=db.prepare('SELECT * FROM events WHERE group_id=? AND id=? AND '+visible).get(groupId,match[1]!) as EventRow|undefined;
    if(!event)throw new GroupPartnerError('Public event not found',404);
    const common={api_version:2,group_id:groupId,event_id:event.id,revision:event.revision};
    if(match[2]==='/participants')return bounded({...common,participants:participants(db,groupId,event)});
    if(match[2]==='/rooms')return bounded({...common,...roomAssignments(db,groupId,event)});
    return bounded({...common,event:{...summary(db,groupId,event,now),description:event.description,fee_policy:event.fee_policy,cancellation_reason:event.cancellation_reason},participants:participants(db,groupId,event),room_assignments:roomAssignments(db,groupId,event)});
  });
}
function readSnapshot<T>(source:DB,read:(db:DB)=>T):T{
  const owned=source.name!==':memory:'&&source.name!=='';
  const db=owned?new Database(source.name,{readonly:true,fileMustExist:true,timeout:100}):source;
  const previous=db.pragma('query_only',{simple:true});
  try{db.pragma('query_only=ON');return db.transaction(()=>read(db))();}
  finally{if(owned)db.close();else db.pragma('query_only='+(previous?'ON':'OFF'));}
}
export function registerGroupPublicAPI(app:FastifyInstance,db:DB,now:()=>Date){
  app.register(async function groupPartnerRoutes(app){
    app.setErrorHandler((error,_request,reply)=>{
      if(error instanceof GroupPartnerError){if(error.status===401)reply.header('WWW-Authenticate','Bearer realm="qgroup-group-service"');return reply.code(error.status).send({error:error.message});}
      if(error instanceof DomainError||error instanceof z.ZodError)return reply.code(404).send({error:'Group service unavailable'});
      app.log.error('Group service request failed');return reply.code(503).send({error:'Group service temporarily unavailable'});
    });
    function target(request:FastifyRequest){
      const raw=request.raw.url!,separator=raw.indexOf('?'),path=separator<0?raw:raw.slice(0,separator);
      const match=/^\/api\/public\/v2\/groups\/(g_[a-f0-9]{32})(.*)$/.exec(path);
      if(!match)throw new GroupPartnerError('Group service unavailable',404);
      const groupId=GroupId.parse(match[1]),suffix=match[2]!,purpose=suffix==='/group-name/events'?'group_name':'partner_read';
      return {groupId,suffix,purpose:purpose as 'group_name'|'partner_read',query:separator<0?'':raw.slice(separator+1)};
    }
    app.addHook('onRequest',async(request,reply)=>{
      reply.header('Cache-Control','no-store').header('Allow','GET, HEAD, OPTIONS');
      if(request.method==='OPTIONS')return reply.code(204).send();
      const credential=groupServiceBearer(request),route=target(request);
      readSnapshot(db,snapshot=>withGroupTransaction(snapshot,requireGroupService(snapshot,route.groupId,credential,route.purpose),()=>undefined));
      if(!['GET','HEAD'].includes(request.method))return reply.code(405).send({error:'Public API is read-only'});
    });
    for(const url of [prefix+'/:groupId',prefix+'/:groupId/*'])app.all(url,{config:{rateLimit:false}},async request=>{
      const route=target(request),credential=groupServiceBearer(request);
      return readSnapshot(db,snapshot=>{
        const context=requireGroupService(snapshot,route.groupId,credential,route.purpose);
        if(route.purpose==='group_name'){queryValues(route.query,[]);return readGroupNameEvents(snapshot,context);}
        return readGroupPartnerAPI(snapshot,context,route.suffix,route.query,now());
      });
    });
  });
}
