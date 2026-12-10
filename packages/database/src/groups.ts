import { withDomainError } from '@qgroup/domain';
import {synchronizeOriginalAdministratorRole} from './group-original-admin-role';
import { randomUUID, createHash } from 'node:crypto';
import type { DB } from './index';
import { CreateGroup, GroupId, GroupPolicy, ChangeGroupMemberships, MyGroups, UpdateGroupNickname, GroupAccountProfile, type GroupRoleValue } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { GROUP_SCHEMA_VERSION } from './group-schema';

declare const groupContextBrand: unique symbol;
export type GroupContext = Readonly<{
  groupId: string; groupRevision: number; authorityRevision: number;
  authority: 'member' | 'admission' | 'erasure' | 'account_erasure' | 'bot' | 'service' | 'public' | 'catalog_public' | 'anime_public' | 'appearance_public' | 'scheduler' | 'resource' | 'invitation' | 'receipt'; actorId: string; role: GroupRoleValue | 'reader';
  resourceId?: string; resourceKind?: 'activity';
  purpose?: 'roster_accept' | 'delegation_accept' | 'claim_request' | 'access_accept'; credentialHash?: string;
  servicePurpose?: 'partner_read' | 'group_name';
  removedOwner?: boolean;
  receiptId?: string;
  taskKind?: 'music_trend' | 'activity_formation';
  policyRevision: number;
  [groupContextBrand]: true;
}>;
const contexts = new WeakMap<object, { db: DB; check: () => GroupContext }>();
const unavailable = () => withDomainError(new DomainError('GROUP_NOT_FOUND', '找不到群空間或沒有存取權限', 404));
const changed = () => withDomainError(new DomainError('GROUP_AUTHORITY_CHANGED', '群資格或設定已變更，請重新讀取後確認', 409));
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
function seal(db: DB, value: Omit<GroupContext, typeof groupContextBrand>, check: () => GroupContext): GroupContext {
  const context = Object.freeze(value) as GroupContext;
  contexts.set(context, { db, check }); return context;
}
export function assertGroupSchema(db: DB) {
  const row = db.prepare('SELECT version,baseline FROM rebuild_schema').get() as { version: number; baseline: string } | undefined;
  if (row?.version !== GROUP_SCHEMA_VERSION || row.baseline !== '8da877857f163853c449474e168534e2e493121b') throw Error('Explicit group isolation migration required');
  const storage = db.prepare('SELECT recovery_required,lineage_id FROM rebuild_storage WHERE id=1').get() as { recovery_required: number; lineage_id: string } | undefined;
  if (!storage || storage.recovery_required !== 0 || !/^[a-f0-9]{32}$/.test(storage.lineage_id)) throw Error('Recovery candidate requires offline review');
}
function groupRevision(db: DB, groupId: string) {
  assertGroupSchema(db);
  GroupId.parse(groupId);
  const row = db.prepare("SELECT g.revision,s.revision AS policy_revision FROM groups g JOIN group_settings s ON s.group_id=g.id WHERE g.id=? AND g.status='active'").get(groupId) as { revision: number; policy_revision: number } | undefined;
  if (!row) throw unavailable(); return row;
}
export function requireGroupMember(db: DB, groupId: string, userId: string): GroupContext {
  const group = groupRevision(db, groupId);
  const row = db.prepare(`SELECT m.role,m.revision FROM group_memberships m WHERE m.group_id=? AND m.user_id=? AND m.status='active'
    AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=m.user_id)`).get(groupId, userId) as { role: GroupRoleValue; revision: number } | undefined;
  if (!row) throw unavailable();
  return seal(db, { groupId, groupRevision: group.revision, authorityRevision: row.revision,
    authority: 'member', actorId: userId, role: row.role, policyRevision: group.policy_revision },
  () => requireGroupMember(db, groupId, userId));
}
/** A durable accepted intent remains effective after group disablement or revocation. */
export function requireGroupErasure(db:DB,groupId:string,requestId:string,signature:string):GroupContext{
 assertGroupSchema(db);GroupId.parse(groupId);
 const group=db.prepare('SELECT g.revision,s.revision AS policy_revision FROM groups g JOIN group_settings s ON s.group_id=g.id WHERE g.id=?').get(groupId) as {revision:number;policy_revision:number}|undefined;
 const proof=db.prepare('SELECT actor_ref FROM group_erasure_authorities WHERE group_id=? AND request_id=? AND signature=?').get(groupId,requestId,signature) as {actor_ref:string}|undefined;
 if(!group||!proof)throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,policyRevision:group.policy_revision,authorityRevision:1,authority:'erasure',actorId:proof.actor_ref,role:'reader',receiptId:requestId},()=>requireGroupErasure(db,groupId,requestId,signature));
}
/** Own-account privacy may withdraw private links even from disabled or left groups. */
export function requireAccountClosureGroup(db:DB,groupId:string,requestId:string,signature:string):GroupContext{
 assertGroupSchema(db);GroupId.parse(groupId);
 const group=db.prepare('SELECT g.revision,s.revision AS policy_revision FROM groups g JOIN group_settings s ON s.group_id=g.id WHERE g.id=?').get(groupId) as {revision:number;policy_revision:number}|undefined;
 const proof=db.prepare('SELECT user_id FROM account_erasure_authorities WHERE request_id=? AND signature=?').get(requestId,signature) as {user_id:string}|undefined;
 if(!group||!proof)throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,policyRevision:group.policy_revision,authorityRevision:1,authority:'account_erasure',actorId:proof.user_id,role:'reader',receiptId:requestId},()=>requireAccountClosureGroup(db,groupId,requestId,signature));
}
/** Admission permits only explicit joining/recovery. It grants no group business access. */
export function requireGroupAdmission(db:DB,groupId:string,userId:string|null,visitorActor:string):GroupContext {
 const group=groupRevision(db,groupId);
 if(userId){
  if(db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(userId))throw unavailable();
  const member=db.prepare('SELECT status FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,userId) as {status:string}|undefined;
  if(member){if(member.status!=='active')throw unavailable();return requireGroupMember(db,groupId,userId);}
 }
 const row=db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(groupId) as {policy_json:string};
 if(GroupPolicy.parse(JSON.parse(row.policy_json)).admission!=='self_join')throw unavailable();
 if(!userId&&!/^visitor:[a-f0-9]{64}$/.test(visitorActor))throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,authorityRevision:group.policy_revision,policyRevision:group.policy_revision,authority:'admission',actorId:userId??visitorActor,role:'reader'},()=>requireGroupAdmission(db,groupId,userId,visitorActor));
}
export function completeGroupAdmission(db:DB,context:GroupContext,userId:string,now:Date):GroupContext {
 return withGroupTransaction(db,context,()=>{
  if(context.authority==='member'){if(context.actorId!==userId)throw unavailable();return context;}
  if(context.authority!=='admission'||context.actorId!==userId)throw unavailable();
  const account=db.prepare('SELECT nickname FROM users u WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(userId) as {nickname:string}|undefined;
  if(!account||db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(context.groupId,userId))throw unavailable();
  const stamp=now.toISOString(),after=JSON.stringify({role:'member',status:'active',revision:1});
  db.prepare("INSERT INTO group_memberships VALUES(?,?,'member','active',1,'self_join',?,?)").run(context.groupId,userId,stamp,stamp);
  db.prepare('INSERT INTO group_member_profiles VALUES(?,?,?,1,?)').run(context.groupId,userId,account.nickname,stamp);
  db.prepare('INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at) VALUES(?,?,1,?,NULL,?,?)').run(context.groupId,userId,'account:'+userId,after,stamp);
  db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,1,?,NULL,?,?)').run(context.groupId,userId,'account:'+userId,JSON.stringify({nickname:account.nickname,revision:1}),stamp);
  return requireGroupMember(db,context.groupId,userId);
 },true);
}
/** Validate again inside every read/write transaction, including idempotent replay. */
export function assertGroupContext(db: DB, context: GroupContext) {
  const proof = contexts.get(context);
  if (!proof || proof.db !== db) throw unavailable();
  const current = proof.check();
  if (current.groupRevision !== context.groupRevision || current.authorityRevision !== context.authorityRevision ||
    current.policyRevision !== context.policyRevision || current.role !== context.role || current.authority!==context.authority || current.actorId!==context.actorId ||
    current.resourceId!==context.resourceId || current.resourceKind!==context.resourceKind || current.purpose!==context.purpose || current.servicePurpose!==context.servicePurpose || current.credentialHash!==context.credentialHash || current.removedOwner!==context.removedOwner || current.receiptId!==context.receiptId || current.taskKind!==context.taskKind) throw changed();
}
export function withGroupTransaction<T>(db: DB, context: GroupContext, work: () => T, write = false): T {
  const transaction = db.transaction(() => {
    assertGroupContext(db, context);
    const result = work();
    if (result && typeof result === 'object' && 'then' in result) throw Error('Group transactions require synchronous work');
    return result;
  });
  return write ? transaction.immediate() : transaction();
}
export function requireGroupAdmin(db: DB, groupId: string, userId: string) {
  const context = requireGroupMember(db, groupId, userId);
  if (context.role !== 'admin') throw withDomainError(new DomainError('GROUP_ADMIN_REQUIRED', '需要本群管理權限', 403));
  return context;
}

/** Public audience is an explicit policy; an event's old visibility alone is insufficient. */
export function requirePublicActivityGroup(db: DB, groupId: string): GroupContext {
  const group = groupRevision(db, groupId);
  const row = db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(groupId) as { policy_json: string };
  if (!GroupPolicy.parse(JSON.parse(row.policy_json)).publicActivities) throw unavailable();
  return seal(db, { groupId, groupRevision: group.revision, authorityRevision: group.policy_revision,
    policyRevision: group.policy_revision, authority: 'public', actorId: 'anonymous', role: 'reader' },
  () => requirePublicActivityGroup(db, groupId));
}
export function requirePublicAppearanceGroup(db:DB,groupId:string):GroupContext {
 const group=groupRevision(db,groupId),row=db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(groupId) as {policy_json:string};
 if(!GroupPolicy.parse(JSON.parse(row.policy_json)).publicAppearance)throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,authorityRevision:group.policy_revision,policyRevision:group.policy_revision,authority:'appearance_public',actorId:'anonymous',role:'reader'},()=>requirePublicAppearanceGroup(db,groupId));
}

/** Public music catalog contains only its declared aggregate and entry projection. */
export function requirePublicMusicCatalogGroup(db:DB,groupId:string):GroupContext {
 const group=groupRevision(db,groupId),row=db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(groupId) as {policy_json:string};
 if(!GroupPolicy.parse(JSON.parse(row.policy_json)).publicMusicCatalog)throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,authorityRevision:group.policy_revision,policyRevision:group.policy_revision,authority:'catalog_public',actorId:'anonymous',role:'reader'},()=>requirePublicMusicCatalogGroup(db,groupId));
}

/** Public anime metadata grants no viewing counts, preferences, matches or writes. */
export function requirePublicAnimeCatalogGroup(db:DB,groupId:string):GroupContext {
 const group=groupRevision(db,groupId),row=db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(groupId) as {policy_json:string};
 if(!GroupPolicy.parse(JSON.parse(row.policy_json)).publicAnimeCatalog)throw unavailable();
 return seal(db,{groupId,groupRevision:group.revision,authorityRevision:group.policy_revision,policyRevision:group.policy_revision,authority:'anime_public',actorId:'anonymous',role:'reader'},()=>requirePublicAnimeCatalogGroup(db,groupId));
}

/** Internal scheduler authority; never derive this from an HTTP or partner request. */
export function requireGroupTask(db:DB,groupId:string,taskKind:'music_trend'|'activity_formation'):GroupContext {
 if(!['music_trend','activity_formation'].includes(taskKind))throw unavailable();const group=groupRevision(db,groupId);
 return seal(db,{groupId,groupRevision:group.revision,authorityRevision:group.revision,policyRevision:group.policy_revision,authority:'scheduler',actorId:'scheduler:'+taskKind,role:'reader',taskKind},()=>requireGroupTask(db,groupId,taskKind));
}

/** A retained activity grant authorizes only that resource, never group lists or music. */
export function requireActivityGrantGroup(db: DB, groupId: string, eventId: string, userId: string, allowRemovedOwner=false): GroupContext {
  const group = groupRevision(db, groupId);
  const row = db.prepare(`SELECT v.revision,e.status FROM events e JOIN group_activity_authority v ON v.group_id=e.group_id AND v.event_id=e.id
    WHERE e.group_id=? AND e.id=? AND (e.status!='deleted' OR (?=1 AND e.owner_id=?))
    AND EXISTS(SELECT 1 FROM users u WHERE u.id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id))
    AND (e.owner_id=? OR EXISTS(SELECT 1 FROM event_roles r WHERE r.group_id=e.group_id AND r.event_id=e.id AND r.user_id=? AND json_array_length(r.permissions_json)>0)
      OR (e.lifecycle!='draft' AND EXISTS(SELECT 1 FROM event_access a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.user_id=?)))`)
    .get(groupId, eventId, Number(allowRemovedOwner),userId,userId, userId, userId, userId) as { revision: number;status:string } | undefined;
  if (!row) throw unavailable();
  return seal(db, { groupId, groupRevision: group.revision, authorityRevision: row.revision,
    policyRevision: group.policy_revision, authority: 'resource', actorId: userId, role: 'reader', resourceId: eventId, resourceKind: 'activity',removedOwner:row.status==='deleted' },
  () => requireActivityGrantGroup(db, groupId, eventId, userId,allowRemovedOwner));
}

/** A token has one purpose and cannot be used as an activity reader or group membership. */
export function requireActivityInvitationGroup(db: DB, groupId: string, eventId: string, token: string,
  purpose: NonNullable<GroupContext['purpose']>, userId: string | null, now: () => Date): GroupContext {
  const group = groupRevision(db, groupId);
  if (userId && !db.prepare('SELECT 1 FROM users u WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(userId)) throw unavailable();
  const event = db.prepare(`SELECT e.owner_id,e.lifecycle,v.revision FROM events e JOIN group_activity_authority v ON v.group_id=e.group_id AND v.event_id=e.id
    WHERE e.group_id=? AND e.id=? AND e.status!='deleted'`).get(groupId,eventId) as {owner_id:string;lifecycle:string;revision:number}|undefined;
  if (!event) throw unavailable();
  let valid: unknown;
  if(purpose==='access_accept')valid=event.lifecycle!=='draft'&&/^[A-Za-z0-9_-]{32}$/.test(token)&&db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=? AND invite_token=?').get(groupId,eventId,token);
  else if (purpose === 'delegation_accept') valid = db.prepare(`SELECT 1 FROM management_invitations WHERE group_id=? AND event_id=? AND token=?
    AND status='pending' AND (initiator_id=? OR EXISTS(SELECT 1 FROM group_memberships m WHERE m.group_id=management_invitations.group_id AND m.user_id=management_invitations.initiator_id AND m.role='admin' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=m.user_id))) AND julianday(expires_at)>julianday(?) AND (recipient_id IS NULL OR recipient_id=?)`)
    .get(groupId,eventId,token,event.owner_id,now().toISOString(),userId);
  else if (purpose === 'roster_accept') valid = db.prepare(`SELECT 1 FROM attendees a WHERE a.group_id=? AND a.event_id=? AND a.invitation_token=? AND a.status='invited'`)
    .get(groupId,eventId,token);
  else if(purpose==='claim_request')valid = db.prepare(`SELECT 1 FROM attendee_claims c JOIN attendees a ON a.group_id=c.group_id AND a.event_id=c.event_id AND a.id=c.attendee_id
    WHERE c.group_id=? AND c.event_id=? AND c.token=? AND c.status IN ('invited','requested') AND julianday(c.expires_at)>julianday(?)
      AND a.user_id IS NULL AND a.status IN ('confirmed','waiting','tentative')
      AND (c.issuer_id=a.manager_id OR c.issuer_id=? OR EXISTS(SELECT 1 FROM group_memberships m WHERE m.group_id=c.group_id AND m.user_id=c.issuer_id AND m.role='admin' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=m.user_id)) OR EXISTS(SELECT 1 FROM event_roles r WHERE r.group_id=c.group_id AND r.event_id=c.event_id AND r.user_id=c.issuer_id AND EXISTS(SELECT 1 FROM json_each(r.permissions_json) WHERE value='roster')))`)
    .get(groupId,eventId,token,now().toISOString(),event.owner_id);
  if (!valid) throw unavailable();
  return seal(db, {groupId,groupRevision:group.revision,authorityRevision:event.revision,policyRevision:group.policy_revision,
    authority:'invitation',actorId:userId??'anonymous',role:'reader',resourceKind:'activity',resourceId:eventId,purpose,credentialHash:hash(token)},
    () => requireActivityInvitationGroup(db,groupId,eventId,token,purpose,userId,now));
}

/** A pending/rejected claim never grants activity access. This proof permits its own receipt only. */
export function requireClaimRequestGroup(db: DB, groupId: string, eventId: string, claimId: string, userId: string): GroupContext {
  const group=groupRevision(db,groupId);
  const row=db.prepare(`SELECT v.revision FROM attendee_claims c JOIN events e ON e.group_id=c.group_id AND e.id=c.event_id
    JOIN group_activity_authority v ON v.group_id=e.group_id AND v.event_id=e.id
    WHERE c.group_id=? AND c.event_id=? AND c.id=? AND c.requester_id=? AND e.status!='deleted'
      AND EXISTS(SELECT 1 FROM users u WHERE u.id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id))`)
    .get(groupId,eventId,claimId,userId,userId) as {revision:number}|undefined;
  if(!row)throw unavailable();
  return seal(db,{groupId,groupRevision:group.revision,authorityRevision:row.revision,policyRevision:group.policy_revision,
    authority:'receipt',actorId:userId,role:'reader',resourceKind:'activity',resourceId:eventId,receiptId:claimId},
    ()=>requireClaimRequestGroup(db,groupId,eventId,claimId,userId));
}

export function transitionClaimRequestAuthority<R>(db:DB,context:GroupContext,change:()=>string,finish:(current:GroupContext,claimId:string)=>R):R {
  return withGroupTransaction(db,context,()=>{
    if(context.authority!=='invitation'||context.purpose!=='claim_request'||context.actorId==='anonymous')throw unavailable();
    const claimId=change();
    const row=db.prepare("SELECT token FROM attendee_claims WHERE group_id=? AND event_id=? AND id=? AND requester_id=? AND status='requested'")
      .get(context.groupId,context.resourceId,claimId,context.actorId) as {token:string}|undefined;
    if(!row||hash(row.token)!==context.credentialHash)throw unavailable();
    const current=requireClaimRequestGroup(db,context.groupId,context.resourceId!,claimId,context.actorId);
    if(current.groupRevision!==context.groupRevision||current.policyRevision!==context.policyRevision)throw changed();
    return finish(current,claimId);
  },true);
}

/** Only a transaction which validated the old proof can reissue after changing grants. */
export function transitionActivityAuthority<T,R>(db: DB, context: GroupContext, change: () => T, finish: (current: GroupContext, result: T) => R,allowRemovedOwner=false): R {
  return withGroupTransaction(db,context,()=>{
    if (!['member','resource','invitation'].includes(context.authority) || context.actorId==='anonymous') throw unavailable();
    const result=change();
    if(result&&typeof result==='object'&&'then' in result)throw Error('Authority transitions require synchronous work');
    const current=context.authority==='member' ? requireGroupMember(db,context.groupId,context.actorId)
      : requireActivityGrantGroup(db,context.groupId,context.resourceId!,context.actorId,allowRemovedOwner);
    if (current.groupRevision!==context.groupRevision || current.policyRevision!==context.policyRevision || current.actorId!==context.actorId || current.groupId!==context.groupId) throw changed();
    return finish(current,result);
  },true);
}
export function listAccountGroups(db: DB, userId: string) {
  assertGroupSchema(db);
  return MyGroups.parse({ groups: db.prepare(`SELECT g.id,g.name,g.revision,g.status,m.role,m.revision AS membershipRevision
    FROM groups g JOIN group_memberships m ON m.group_id=g.id
    WHERE m.user_id=? AND m.status='active' AND g.status='active'
      AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=m.user_id)
    ORDER BY g.name,g.id`).all(userId) });
}
export function readGroupPolicy(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    const row = db.prepare('SELECT policy_json,revision FROM group_settings WHERE group_id=?').get(context.groupId) as { policy_json: string; revision: number };
    return { policy: GroupPolicy.parse(JSON.parse(row.policy_json)), revision: row.revision };
  });
}
export function changeGroupMemberships(db: DB, context: GroupContext, raw: z.input<typeof ChangeGroupMemberships>, now = new Date()) {
  const input = ChangeGroupMemberships.parse(raw), stamp = now.toISOString();
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member' || context.role !== 'admin') throw withDomainError(new DomainError('GROUP_ADMIN_REQUIRED', '需要本群管理權限', 403));
    const result: { userId: string; revision: number }[] = [];
    for (const member of input.members) {
      const before = db.prepare('SELECT role,status,revision FROM group_memberships WHERE group_id=? AND user_id=?').get(context.groupId, member.userId) as { role: GroupRoleValue; status: string; revision: number } | undefined;
      if ((before?.revision ?? 0) !== member.revision) throw changed();
      const account = db.prepare('SELECT nickname FROM users u WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(member.userId) as { nickname: string } | undefined;
      if (!account) throw unavailable();
      const revision = member.revision + 1;
      if (before) db.prepare('UPDATE group_memberships SET role=?,status=?,revision=?,updated_at=? WHERE group_id=? AND user_id=? AND revision=?')
        .run(member.role, member.status, revision, stamp, context.groupId, member.userId, member.revision);
      else db.prepare(`INSERT INTO group_memberships(group_id,user_id,role,status,revision,source,created_at,updated_at) VALUES(?,?,?,?,?,'assignment',?,?)`)
        .run(context.groupId, member.userId, member.role, member.status, revision, stamp, stamp);
      if (!before) {
        db.prepare('INSERT INTO group_member_profiles VALUES(?,?,?,1,?)').run(context.groupId, member.userId, account.nickname, stamp);
        db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,1,?,NULL,?,?)').run(context.groupId,member.userId,'account:'+context.actorId,JSON.stringify({nickname:account.nickname,revision:1}),stamp);
      }
      db.prepare('INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(context.groupId, member.userId, revision, 'account:' + context.actorId, before ? JSON.stringify(before) : null,
          JSON.stringify({ role: member.role, status: member.status, revision }), stamp);
      synchronizeOriginalAdministratorRole(db,context.groupId,member.userId,member.role==='admin'&&member.status==='active','account:'+context.actorId,stamp);
      result.push({ userId: member.userId, revision });
    }
    return { members: result };
  }, true);
}

/** Called after a platform authorization check, or by an explicit offline provisioning tool. */
export function provisionGroup(db: DB, raw: z.input<typeof CreateGroup>, actorRef: string, now = new Date()) {
  assertGroupSchema(db);
  const input = CreateGroup.parse(raw), stamp = now.toISOString();
  if (!actorRef || actorRef.length > 256) throw Error('Provisioning actor required');
  return db.transaction(() => {
    const id = 'g_' + randomUUID().replaceAll('-', '');
    db.prepare("INSERT INTO groups VALUES(?,?,'active',1,?,?)").run(id, input.name, stamp, stamp);
    db.prepare('INSERT INTO group_history VALUES(?,1,?,NULL,?,?)').run(id, actorRef,
      JSON.stringify({ name: input.name, status: 'active', revision: 1 }), stamp);
    db.prepare('INSERT INTO group_settings VALUES(?,1,?,?)').run(id, JSON.stringify(input.policy), stamp);
    db.prepare('INSERT INTO group_settings_history VALUES(?,1,?,?,?)').run(id, JSON.stringify(input.policy), actorRef, stamp);
    // Empty defaults are values belonging to this group, with no live inheritance.
    db.prepare('INSERT INTO site_settings(group_id,id,allow_name_registration,revision) VALUES(?,1,?,0)').run(id, Number(input.policy.nameRegistrationAllowed));
    db.prepare("INSERT INTO bot_settings(group_id,id,revision,config_json,updated_at) VALUES(?,1,0,'{}',?)").run(id, stamp);
    db.prepare('INSERT INTO group_bot_runtime(group_id) VALUES(?)').run(id);
    db.prepare("INSERT INTO bot_settings_history(group_id,revision,config_json,created_at,actor_ref,action) VALUES(?,0,'{}',?,?,'baseline')").run(id, stamp, actorRef);
    db.prepare('INSERT INTO wallpaper_config(group_id,id,rotate_seconds,revision,initialized,legacy_manifest_json) VALUES(?,1,60,0,0,NULL)').run(id);
    for (const userId of new Set(input.adminUserIds)) {
      const account = db.prepare('SELECT nickname FROM users u WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(userId) as { nickname: string } | undefined;
      if (!account) throw unavailable();
      db.prepare("INSERT INTO group_memberships VALUES(?,?,'admin','active',1,'provisioning',?,?)").run(id, userId, stamp, stamp);
      db.prepare('INSERT INTO group_member_profiles VALUES(?,?,?,1,?)').run(id, userId, account.nickname, stamp);
      db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,1,?,NULL,?,?)').run(id,userId,actorRef,JSON.stringify({nickname:account.nickname,revision:1}),stamp);
      db.prepare('INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at) VALUES(?,?,1,?,NULL,?,?)')
        .run(id, userId, actorRef, JSON.stringify({ role: 'admin', status: 'active', revision: 1 }), stamp);
    }
    return { id, name: input.name, revision: 1 };
  }).immediate();
}
export function requireBotGroup(db: DB, appId: string, platformGroupId: string): GroupContext {
  const row = db.prepare("SELECT group_id,revision FROM group_bot_bindings WHERE provider='qq' AND app_id=? AND platform_group_id=? AND status='active'")
    .get(appId, platformGroupId) as { group_id: string; revision: number } | undefined;
  if (!row) throw unavailable();
  const group = groupRevision(db, row.group_id);
  return seal(db, { groupId: row.group_id, groupRevision: group.revision, authorityRevision: row.revision, policyRevision: group.policy_revision,
    authority: 'bot', actorId: appId + ':' + platformGroupId, role: 'reader' }, () => requireBotGroup(db, appId, platformGroupId));
}
export function requireGroupService(db: DB, groupId: string, credential: string, purpose: 'partner_read' | 'group_name'): GroupContext {
  if (!credential || !['partner_read','group_name'].includes(purpose)) throw unavailable();
  const group = groupRevision(db, groupId), credentialHash = hash(credential);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='group_service_grant_no_delete'").get())throw Error('Service grant retention migration required');
  const row = db.prepare('SELECT revision FROM group_service_grants WHERE credential_hash=? AND group_id=? AND purpose=? AND active=1')
    .get(credentialHash, groupId, purpose) as { revision: number } | undefined;
  if (!row) throw unavailable();
  return seal(db, { groupId, groupRevision: group.revision, authorityRevision: row.revision, policyRevision: group.policy_revision,
    authority: 'service', actorId: purpose + ':' + credentialHash, role: 'reader', servicePurpose: purpose, credentialHash }, () => requireGroupService(db, groupId, credential, purpose));
}

export function readGroupRequestResult(db: DB, context: GroupContext, requestKey: string) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw unavailable();
    return db.prepare('SELECT signature,response_json,response_status FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
      .get(context.groupId, context.actorId, requestKey) as { signature: string; response_json: string; response_status: number } | undefined;
  });
}

export function updateGroupNickname(db: DB, context: GroupContext, raw: z.input<typeof UpdateGroupNickname>, now = new Date()) {
  const input = UpdateGroupNickname.parse(raw);
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw unavailable();
    const before=db.prepare('SELECT nickname,revision FROM group_member_profiles WHERE group_id=? AND user_id=?').get(context.groupId,context.actorId);
    const result = db.prepare('UPDATE group_member_profiles SET nickname=?,revision=revision+1,updated_at=? WHERE group_id=? AND user_id=? AND revision=?')
      .run(input.nickname, now.toISOString(), context.groupId, context.actorId, input.revision);
    if (result.changes !== 1) throw changed();
    db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,?,?,?,?,?)').run(context.groupId,context.actorId,input.revision+1,'account:'+context.actorId,JSON.stringify(before),JSON.stringify({nickname:input.nickname,revision:input.revision+1}),now.toISOString());
    return GroupAccountProfile.parse({ nickname: input.nickname, revision: input.revision + 1 });
  }, true);
}
