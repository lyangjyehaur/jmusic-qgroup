import { ActivityRosterQuery } from '@qgroup/contracts';
import type { GroupAdmission } from './group-admission';
import { rosterAccess, rosterAccessFields, requireRosterMusicAccess } from './roster-access';
import { originalGroupSource } from './group-original-source';
import {groupActivityNameSQL} from './group-activity-names';
import type { FastifyInstance } from 'fastify';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import type { ActivityRoster, AttendeeMusic } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityAttendeePath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { safeAvatar } from './qq-provider';
import type { Security } from './security';
import { activityViewer } from './activity-roster';
import { activityGroupContext } from './group-business';
import { groupMemberRead } from './group-security';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { requireGroupActivityAccess } from './group-activities-repository';
import { rosterConnections } from './group-connections';
import { getGroupProfile } from './group-music-repository';

export function groupActivityRoster(db: DB, context: GroupContext, id: string, qqClientId?: string, admission?: GroupAdmission, includeAccess = false, connections=false): z.infer<typeof ActivityRoster> {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupActivityAccess(db, context, id), viewer = ['member', 'resource'].includes(context.authority) ? context.actorId : null;
    const rows = db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS name,a.note,a.status,a.user_id,a.manager_id,
      a.withdrawal_requested,a.confirmation_state,a.attendance,a.payer_kind,${groupActivityNameSQL('a.group_id','a.manager_id','a.event_id')} AS manager_name,
      o.payer_name AS origin_payer,ep.avatar_url FROM attendees a JOIN users account ON account.id=a.manager_id
      LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id
      LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id
      LEFT JOIN roster_parties party ON party.group_id=a.group_id AND party.id=a.party_id
      LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id
      LEFT JOIN external_identities ei ON ei.user_id=a.user_id AND ei.provider='qq' AND ei.client_id=?
      LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
      WHERE a.group_id=? AND a.event_id=? AND a.status IN ('confirmed','waiting','tentative') ORDER BY party.seq,a.seq`)
      .all(qqClientId ?? '', context.groupId, id) as { id:string; name:string; note:string; status:'confirmed'|'waiting'|'tentative'; user_id:string|null; manager_id:string;
        withdrawal_requested:number; confirmation_state:string; attendance:string; payer_kind:string; manager_name:string; origin_payer:string|null; avatar_url:string|null }[];
    const original = originalGroupSource(db)?.groupId === context.groupId;
    const access = original && !includeAccess && !connections ? new Map() : rosterAccess(db, rows.map(row => row.user_id), admission, context.groupId);
    const summaries=connections&&context.authority==='member'?rosterConnections(db,context,id):undefined;
    let waiting = 0;
    const participants = rows.map((row, index) => ({
      ...(!row.user_id||access.has(row.user_id)||!summaries?.has(row.id)?{}:{connection:summaries.get(row.id)}),
      // Current qualification is informative for original historical music reads.
      ...(original && row.user_id && access.has(row.user_id) ? {musicAccessBlocked:false} : {}),
      ...rosterAccessFields(row.user_id ? access.get(row.user_id) : undefined, context.authority === 'member'), id:row.id, name:row.name, note:row.note, status:row.status, position:index + 1, waitingPosition:row.status === 'waiting' ? ++waiting : null,
      isMe:!!viewer && row.user_id === viewer, isGuest:row.user_id === null, managedByMe:row.manager_id === viewer, managerName:row.manager_name,
      payerName:row.origin_payer ?? (row.payer_kind === 'self' ? row.name : row.manager_name), withdrawalRequested:!!row.withdrawal_requested,
      confirmationState:row.confirmation_state, attendance:row.attendance, avatarUrl:safeAvatar(row.avatar_url ?? '') }))
      .sort((a,b) => ['confirmed','waiting','tentative'].indexOf(a.status) - ['confirmed','waiting','tentative'].indexOf(b.status));
    const hasPlaylist=summaries&&participants.some(p=>p.isMe&&p.status==='confirmed')&&db.prepare(`SELECT 1 FROM activity_playlists p
      JOIN activity_songs s ON s.group_id=p.group_id AND s.event_id=p.event_id
      WHERE p.group_id=? AND p.event_id=? AND p.enabled=1 AND s.status='selected' LIMIT 1`).get(context.groupId,id);
    return { eventId:id, revision:event.revision, participants,...(hasPlaylist?{hasPlaylist:true as const}:{}) };
  });
}

/** Only an actual attendee link and this group's profile may expose selections. No name/manager identity fallback. */
export function groupAttendeeMusic(db: DB, context: GroupContext, eventId: string, attendeeId: string, admission?: GroupAdmission): z.infer<typeof AttendeeMusic> {
  return withGroupTransaction(db, context, () => {
    requireGroupActivityAccess(db, context, eventId);
    if (context.authority !== 'member') throw withApiError(new DomainError('NOT_FOUND', '找不到成分或沒有存取權限', 404));
    const person = db.prepare("SELECT user_id FROM attendees WHERE group_id=? AND event_id=? AND id=? AND status IN ('confirmed','waiting','tentative')")
      .get(context.groupId, eventId, attendeeId) as { user_id:string|null } | undefined;
    if (!person) throw withApiError(new DomainError('ATTENDEE_NOT_FOUND', '報名不存在或已退出', 404));
    if (!person.user_id || db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(person.user_id)) return { state:'unlinked' };
    if (originalGroupSource(db)?.groupId !== context.groupId)
      requireRosterMusicAccess(rosterAccess(db, [person.user_id], admission, context.groupId).get(person.user_id));
    const own = getGroupProfile(db, context); if (!own) return { state:'viewer_unlinked' };
    const target = db.prepare(`SELECT p.id,COALESCE(NULLIF(f.name,''),NULLIF(l.name,''),m.nickname,'未命名成分') AS name
      FROM music_profiles p LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id
      LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id
      LEFT JOIN group_member_profiles m ON m.group_id=p.group_id AND m.user_id=p.user_id LEFT JOIN users u ON u.id=p.user_id
      WHERE p.group_id=? AND p.user_id=? AND p.erased_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM music_documents mr WHERE mr.group_id=p.group_id AND mr.kind='profile_retirement' AND json_extract(mr.payload_json,'$.profileId')=p.id)`)
      .get(context.groupId, person.user_id) as { id:string; name:string } | undefined;
    if (!target) return { state:'unlinked' };
    const common = new Set(own.selections.map(pick => pick.entryId));
    const picks = db.prepare(`SELECT s.entry_id AS entryId,e.name,e.kind,s.level FROM music_selections s
      JOIN music_entries e ON e.group_id=s.group_id AND e.id=s.entry_id WHERE s.group_id=? AND s.profile_id=? ORDER BY s.position`)
      .all(context.groupId, target.id) as { entryId:string; name:string; kind:'main'|'sub'; level:number }[];
    return { state:'ready', profileId:target.id, name:target.name, isSelf:person.user_id === context.actorId, picks:picks.map(pick => ({ ...pick, shared:common.has(pick.entryId) })) };
  });
}
export function registerGroupActivityRoster(app: FastifyInstance, db: DB, security: Security, qqClientId?: string, admission?: GroupAdmission) {
  app.get('/api/v2/groups/:groupId/activities/:id/roster', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), query = ActivityRosterQuery.parse(request.query), context = activityGroupContext(db, groupId, activityViewer(security, request), id);
    requireGroupOperationAccess(db, context, request); return groupActivityRoster(db, context, id, qqClientId, admission, query.includeAccess==='1',query.connections==='1');
  });
  app.get('/api/v2/groups/:groupId/activities/:id/attendees/:attendeeId/music', groupActivityReadOptions, async request => {
    const { groupId, id, attendeeId } = GroupActivityAttendeePath.parse(request.params), { context } = groupMemberRead(db, security, request, groupId);
    requireGroupOperationAccess(db, context, request); return groupAttendeeMusic(db, context, id, attendeeId, admission);
  });
}
