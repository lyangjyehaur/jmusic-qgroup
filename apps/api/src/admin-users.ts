import { panelAccess } from './panel-blacklist';
import { Identifier128Path } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { z } from 'zod';
import { AdminUsersQuery,PositiveCursorQuery, BlockedVisitsQuery, AllBlockedVisitsQuery, AdminLogin, Confirm, SaveAdminMetadata, SaveAdminRole, SavePanelBlacklist } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { hash } from './security';
import type { AdminSecurity } from './admin-security';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createGroupAdmission,type GroupAdmission} from './group-admission';

type UserRow = { id: string; nickname: string; created_at: string; is_admin: number; revision: number; note: string; manual_qq: string; metadata_revision: number; metadata_updated_at: string | null; blacklisted_at: string | null };
const projection = `SELECT u.id,u.nickname,u.created_at,COALESCE(r.is_admin,0) AS is_admin,COALESCE(r.revision,0) AS revision,
  COALESCE(m.note,'') AS note,COALESCE(m.manual_qq,'') AS manual_qq,COALESCE(m.revision,0) AS metadata_revision,m.updated_at AS metadata_updated_at,b.updated_at AS blacklisted_at
  FROM users u LEFT JOIN user_admin_roles r ON r.user_id=u.id LEFT JOIN admin_user_metadata m ON m.user_id=u.id LEFT JOIN panel_blacklist b ON b.user_id=u.id`;
const originalProjection = `SELECT u.id,p.nickname,u.created_at,CASE WHEN g.role='admin' AND r.is_admin=1 THEN 1 ELSE 0 END AS is_admin,COALESCE(r.revision,0) AS revision,
  COALESCE(m.note,'') AS note,COALESCE(m.manual_qq,'') AS manual_qq,COALESCE(m.revision,0) AS metadata_revision,m.updated_at AS metadata_updated_at,b.updated_at AS blacklisted_at
  FROM group_memberships g JOIN users u ON u.id=g.user_id JOIN group_member_profiles p ON p.group_id=g.group_id AND p.user_id=g.user_id
  LEFT JOIN user_admin_roles r ON r.user_id=u.id LEFT JOIN admin_user_metadata m ON m.group_id=g.group_id AND m.user_id=u.id LEFT JOIN panel_blacklist b ON b.user_id=u.id`;
const active = 'NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)';
function serialize(db: DB, row: UserRow) {
  const identities = db.prepare(`SELECT e.provider,e.display_name AS displayName,EXISTS(SELECT 1 FROM external_unionids x
    WHERE x.provider=e.provider AND x.client_id=e.client_id AND x.subject=e.subject) AS unionidBound
    FROM external_identities e WHERE e.user_id=? ORDER BY e.provider,e.client_id,e.subject`).all(row.id) as { provider: string; displayName: string; unionidBound: number }[];
  const access = panelAccess(db,row.id);
  return { ...access, id: row.id, nickname: row.nickname, createdAt: row.created_at, isAdmin: !!row.is_admin, revision: row.revision,
    note: row.note, manualQQ: row.manual_qq, metadataRevision: row.metadata_revision, metadataUpdatedAt: row.metadata_updated_at,
    blacklistedAt: access.blocked ? row.blacklisted_at : null,
    identities: identities.map(identity => ({ ...identity, unionidBound: !!identity.unionidBound })) };
}
function user(db: DB, id: string, groupId?:string) {
  const row = groupId ? db.prepare(originalProjection+" WHERE g.group_id=? AND g.status='active' AND u.id=? AND "+active).get(groupId,id) as UserRow|undefined
    : db.prepare(projection + ' WHERE u.id=? AND ' + active).get(id) as UserRow | undefined;
  if (!row) throw withApiError(new DomainError('USER_NOT_FOUND', '帳號不存在或已關閉', 404));
  return serialize(db, row);
}
export function registerAdminAuthentication(app: FastifyInstance, db: DB, admin: AdminSecurity, original?:OriginalAdministrationBinding) {
  if(original)originalAdministrationGroup(db,original);
  const hook=original?{onRequest:original.onRequest}:{};
  app.get('/api/v2/admin/session', hook, async request => {
    const access = admin.authority(request);
    return { authenticated: true, authMethod: access.method, scope: access.scope, adminCsrf: access.adminCsrf, currentUserId: access.userId, rescueEnabled: admin.enabled() };
  });
  app.post('/api/v2/admin/login', { ...hook, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = AdminLogin.parse(request.body);
    db.transaction(() => admin.login(request, reply, input.key)).immediate();
    return { ok: true };
  });
  app.post('/api/v2/admin/logout', hook, async (request, reply) => db.transaction(() => { Confirm.parse(request.body); return admin.logout(request, reply); }).immediate());
}
export function registerAdminUsers(app: FastifyInstance, db: DB, admin: AdminSecurity, now: () => Date, admission:GroupAdmission=createGroupAdmission(db,undefined,now)) {
  registerAdminAuthentication(app,db,admin);
  registerAdminDirectory(app,db,admin,now,undefined,admission);
}
export function registerAdminDirectory(app:FastifyInstance,db:DB,admin:AdminSecurity,now:()=>Date,original?:OriginalAdministrationBinding,admission:GroupAdmission=createGroupAdmission(db,undefined,now)){
  if(original)originalAdministrationGroup(db,original);
  const hook=original?{onRequest:original.onRequest}:{},group=(request:FastifyRequest)=>original?originalAdministrationGroup(db,original,request):undefined;
  app.get('/api/v2/admin/users', hook, async request => {
    admin.authority(request);
    const groupId=group(request);
    const query = AdminUsersQuery.parse(request.query);
    const hasQQ = "EXISTS(SELECT 1 FROM external_identities q WHERE q.user_id=u.id AND q.provider='qq')";
    const missing = `EXISTS(SELECT 1 FROM external_identities q WHERE q.user_id=u.id AND q.provider='qq' AND NOT EXISTS(
      SELECT 1 FROM external_unionids x WHERE x.provider=q.provider AND x.client_id=q.client_id AND x.subject=q.subject))`;
    const filters = { all: '1', bound: hasQQ + ' AND NOT ' + missing, missing, unbound: 'NOT ' + hasQQ };
    const where = active + (query.access === 'blocked' ? ' AND EXISTS(SELECT 1 FROM panel_blacklist b WHERE b.user_id=u.id AND b.blocked=1)' : '') + ` AND (?='' OR instr(lower(u.id),lower(?))>0 OR instr(lower(${groupId?'p.nickname':'u.nickname'}),lower(?))>0
      OR EXISTS(SELECT 1 FROM external_identities e WHERE e.user_id=u.id AND instr(lower(e.display_name),lower(?))>0)
      OR EXISTS(SELECT 1 FROM admin_user_metadata m WHERE m.user_id=u.id ${groupId?'AND m.group_id=g.group_id':''} AND (instr(lower(m.note),lower(?))>0 OR instr(m.manual_qq,?)>0))) AND (` + filters[query.unionid] + ')';
    const params = Array(6).fill(query.search) as string[];
    const prefix=groupId?"g.group_id=? AND g.status='active' AND ":'',args=groupId?[groupId,...params]:params;
    if (query.access === 'allowed' || query.access === 'not_allowed') return db.transaction(() => {
      const candidates = db.prepare((groupId?originalProjection:projection) + ' WHERE ' + prefix+where + ' ORDER BY u.created_at DESC,u.id').all(...args) as UserRow[];
      const checked = admission.checkMany(candidates.map(row => row.id));
      const rows = candidates.filter(row => {
        const group = checked.accounts.get(row.id), blocked = panelAccess(db,row.id).blocked;
        if (query.access === 'allowed') return group?.allowed && !blocked;
        // An unavailable lookup cannot establish that an account lost its grant.
        return blocked || group && !group.allowed && group.state !== 'unavailable';
      });
      return { users: rows.slice(query.offset,query.offset+20).map(row => {
        const current = serialize(db,row), group = checked.accounts.get(row.id);
        return query.access === 'allowed' ? { ...current,groupConfirmedAt: group!.confirmedAt }
          : { ...current,accessReason: current.blocked ? 'blacklisted' : group!.state };
      }), total: rows.length, offset: query.offset, limit: 20,
        admission: {mode:checked.mode,available:checked.available,checkedAt:checked.checkedAt,authoritySince:checked.authoritySince} };
    })();
    const total = (db.prepare('SELECT count(*) n FROM '+(groupId?'group_memberships g JOIN users u ON u.id=g.user_id JOIN group_member_profiles p ON p.group_id=g.group_id AND p.user_id=g.user_id':'users u')+' WHERE '+prefix+where).get(...args) as { n: number }).n;
    const rows = db.prepare((groupId?originalProjection:projection) + ' WHERE '+prefix+where + ' ORDER BY u.created_at DESC,u.id LIMIT 20 OFFSET ?').all(...args, query.offset) as UserRow[];
    return { users: rows.map(row => serialize(db, row)), total, offset: query.offset, limit: 20 };
  });
  app.get('/api/v2/admin/users/:id', hook, async request => { admin.authority(request); return user(db, Identifier128Path.parse(request.params).id,group(request)); });
  app.get('/api/v2/admin/blocked-visits', hook, async request => {
    admin.authority(request);
    const groupId=group(request);
    const query = AllBlockedVisitsQuery.parse(request.query);
    if (query.userId) user(db, query.userId,groupId);
    const from = query.from ? new Date(query.from).toISOString() : '', to = query.to ? new Date(query.to).toISOString() : '';
    const rows = db.prepare(`SELECT v.id,v.user_id AS userId,${groupId?'p.nickname':'u.nickname'} AS nickname,COALESCE(b.blocked,0) AS blocked,
      v.kind,v.method,v.path,v.address,v.first_at AS firstAt,v.last_at AS lastAt,v.count
      FROM panel_blocked_visits v JOIN users u ON u.id=v.user_id ${groupId?'JOIN group_memberships g ON g.user_id=u.id JOIN group_member_profiles p ON p.group_id=g.group_id AND p.user_id=g.user_id':''} LEFT JOIN panel_blacklist b ON b.user_id=u.id
      WHERE ${groupId?"g.group_id=? AND g.status='active' AND ":''}${active} AND v.id<? AND (?='' OR v.user_id=?) AND (?='' OR v.kind=?) AND (?='' OR v.last_at>=?) AND (?='' OR v.first_at<?)
        AND (?='' OR instr(lower(u.id),lower(?))>0 OR instr(lower(${groupId?'p.nickname':'u.nickname'}),lower(?))>0
          OR EXISTS(SELECT 1 FROM admin_user_metadata m WHERE m.user_id=u.id ${groupId?'AND m.group_id=g.group_id':''} AND instr(m.manual_qq,?)>0)
          OR EXISTS(SELECT 1 FROM external_identities e WHERE e.user_id=u.id AND instr(lower(e.display_name),lower(?))>0))
      ORDER BY v.id DESC LIMIT 51`)
      .all(...groupId?[groupId]:[],query.before, query.userId ?? '', query.userId ?? '', query.kind ?? '', query.kind ?? '', from, from, to, to,
        query.search, query.search, query.search, query.search, query.search) as {id:number;userId:string;nickname:string;blocked:number;kind:string;method:string;path:string;address:string;firstAt:string;lastAt:string;count:number}[];
    return { visits: rows.slice(0, 50).map(row => ({ ...row, blocked: !!row.blocked })), nextCursor: rows.length > 50 ? rows[49]!.id : null, retention: 'permanent' };
  });
  app.get('/api/v2/admin/users/:id/blocked-visits', hook, async request => {
    admin.authority(request); const id = Identifier128Path.parse(request.params).id; user(db, id,group(request));
    const query = BlockedVisitsQuery.parse(request.query);
    const from = query.from ? new Date(query.from).toISOString() : '', to = query.to ? new Date(query.to).toISOString() : '';
    const rows = db.prepare(`SELECT id,kind,method,path,address,first_at AS firstAt,last_at AS lastAt,count FROM panel_blocked_visits
      WHERE user_id=? AND id<? AND (?='' OR kind=?) AND (?='' OR last_at>=?) AND (?='' OR first_at<?) ORDER BY id DESC LIMIT 51`)
      .all(id, query.before, query.kind ?? '', query.kind ?? '', from, from, to, to) as {id:number;kind:string;method:string;path:string;address:string;firstAt:string;lastAt:string;count:number}[];
    return { visits: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null, retention: 'permanent' };
  });
  app.get('/api/v2/admin/users/:id/role-history', hook, async request => {
    admin.authority(request); const id = Identifier128Path.parse(request.params).id,groupId=group(request); user(db, id,groupId);
    const { before } = PositiveCursorQuery.parse(request.query);
    const rows = db.prepare(`SELECT h.id,h.before_value,h.after_value,h.revision,h.created_at,h.actor_ref,u.nickname AS actor_name
      FROM admin_role_history h LEFT JOIN users u ON h.actor_ref='account:'||u.id WHERE ${groupId?'h.group_id=? AND ':''}h.user_id=? AND h.id<? ORDER BY h.id DESC LIMIT 51`).all(...groupId?[groupId,id,before]:[id,before]) as { id: number; before_value: number; after_value: number; revision: number; created_at: string; actor_ref: string; actor_name: string | null }[];
    return { history: rows.slice(0, 50).map(row => ({ id: row.id, before: !!row.before_value, after: !!row.after_value, revision: row.revision, createdAt: row.created_at,
      actor: row.actor_ref === 'account_closure' ? '帳號關閉' : row.actor_ref.startsWith('account:') ? row.actor_name ?? '帳號管理員' : '救援憑證' })), nextCursor: rows.length > 50 ? rows[49]!.id : null };
  });
  function mutate(request: FastifyRequest, path: string, input: object, action: (access: ReturnType<AdminSecurity['authority']>, id: string,groupId?:string) => void) {
    return db.transaction(() => {
      const access = admin.authority(request, true); const id = Identifier128Path.parse(request.params).id;
      const key = z.string().uuid().parse(request.headers['idempotency-key']); const signature = hash('v2:admin:' + path + ':' + id + ':' + JSON.stringify(input));
      const prior = db.prepare('SELECT signature FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope, key) as { signature: string } | undefined;
      if (prior) { if (prior.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於其他內容', 409)); return { ok: true }; }
      const groupId=group(request);user(db, id,groupId); admin.preserve(request); action(access, id,groupId);
      // Only a minimal acknowledgement is retained; private notes/identities are never copied to retry storage.
      db.prepare('INSERT INTO auth_requests VALUES(?,?,?,?,?)').run(access.receiptScope, key, signature, '{"ok":true}', now().toISOString());
      return { ok: true };
    }).immediate();
  }
  app.post('/api/v2/admin/users/:id/role', hook, async request => {
    const input = SaveAdminRole.parse(request.body);
    return mutate(request, 'role', input, (access, id,groupId) => {
      const current = user(db, id,groupId);
      if (access.userId === id && !input.isAdmin) throw withApiError(new DomainError('SELF_REVOCATION', '不能撤銷目前登入帳號的管理權，請由其他管理員操作', 403));
      if (current.revision !== input.revision) throw withApiError(new DomainError('ROLE_CHANGED', '此帳號的權限已被修改，請核對目前版本', 409));
      if (current.isAdmin === input.isAdmin) return;
      if(original){original.role(request,id,input.isAdmin,access.actorRef);return;}
      const stamp = now().toISOString();
      db.prepare(`INSERT INTO user_admin_roles VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET is_admin=excluded.is_admin,revision=excluded.revision,updated_at=excluded.updated_at`).run(id, Number(input.isAdmin), input.revision + 1, stamp);
      db.prepare('INSERT INTO admin_role_history(user_id,actor_ref,before_value,after_value,revision,created_at) VALUES(?,?,?,?,?,?)').run(id, access.actorRef, Number(current.isAdmin), Number(input.isAdmin), input.revision + 1, stamp);
    });
  });
  app.post('/api/v2/admin/users/:id/blacklist', hook, async request => {
    const input = SavePanelBlacklist.parse(request.body);
    return mutate(request, 'blacklist', input, (access, id,groupId) => {
      const current = user(db, id,groupId);
      if (input.blocked && access.userId === id) throw withApiError(new DomainError('SELF_BLOCK', '不能拉黑目前登入的管理帳號，請由其他管理員操作', 403));
      if (current.blockRevision !== input.revision) throw withApiError(new DomainError('BLACKLIST_CHANGED', '拉黑狀態已被修改，請核對目前版本', 409));
      if (current.blocked === input.blocked) return;
      const stamp = now().toISOString();
      db.prepare('INSERT INTO panel_blacklist VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET blocked=excluded.blocked,revision=excluded.revision,updated_at=excluded.updated_at').run(id, Number(input.blocked), input.revision + 1, stamp);
      db.prepare('INSERT INTO panel_blacklist_history(user_id,actor_ref,blocked,revision,created_at) VALUES(?,?,?,?,?)').run(id, access.actorRef, Number(input.blocked), input.revision + 1, stamp);
    });
  });
  app.post('/api/v2/admin/users/:id/metadata', hook, async request => {
    const input = SaveAdminMetadata.parse(request.body);
    return mutate(request, 'metadata', input, (access, id,groupId) => {
      const current = user(db, id,groupId);
      if (current.metadataRevision !== input.revision) throw withApiError(new DomainError('METADATA_CHANGED', '備註或人工 QQ 已被修改，請核對目前版本', 409));
      if (input.manualQQ && db.prepare('SELECT 1 FROM admin_user_metadata WHERE '+(groupId?'group_id=? AND ':'')+'manual_qq=? AND user_id!=?').get(...groupId?[groupId,input.manualQQ,id]:[input.manualQQ,id])) throw withApiError(new DomainError('MANUAL_QQ_CONFLICT', '此人工 QQ 已記錄於另一帳號，請先核對並解除原紀錄', 409));
      if (current.note === input.note && current.manualQQ === input.manualQQ) return;
      if(groupId){
        db.prepare(`INSERT INTO admin_user_metadata VALUES(?,?,?,?,?,?,?) ON CONFLICT(group_id,user_id) DO UPDATE SET note=excluded.note,manual_qq=excluded.manual_qq,
          revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(groupId,id,input.note,input.manualQQ,input.revision+1,now().toISOString(),access.actorRef);
        return;
      }
      db.prepare(`INSERT INTO admin_user_metadata VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET note=excluded.note,manual_qq=excluded.manual_qq,
        revision=excluded.revision,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(id, input.note, input.manualQQ, input.revision + 1, now().toISOString(), access.actorRef);
    });
  });
}
