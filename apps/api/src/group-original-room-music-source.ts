import {createHash} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import {legacyMusicFields,type DB} from '@qgroup/database';
import {RoomLabSource,SettlementRoom,type ActivityRoster} from '@qgroup/contracts';
import {z} from 'zod';
import {DomainError,musicCodepointOrder,musicMatches,type MatchEntry,type RoomMember} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {requireOriginalActivityAccess} from './group-original-activity-access';
import {createOriginalRoomPlan} from './group-original-room-plan';
import {safeAvatar} from './qq-provider';
import {musicNameSQL} from './music-fields';

/** Preserve the original calculation fingerprint; all shared music inputs belong to the immutable original group. */
export function originalRoomMusicSource(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,eventId:string|null){
 const group=()=>originalAdministrationGroup(db,binding,request),rooms=createOriginalRoomPlan(db,binding,request);
 const active=(alias:string)=>`${alias}.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_documents mr WHERE mr.group_id=${alias}.group_id AND mr.kind='profile_retirement' AND json_extract(mr.payload_json,'$.profileId')=${alias}.id)`;
 const order=(kind:'profile'|'entry',alias:'p'|'e')=>`CASE WHEN EXISTS(SELECT 1 FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='source_rebase')
  THEN COALESCE((SELECT d.position FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='${kind}_source' AND json_extract(d.payload_json,'$.${kind}Id')=${alias}.id),9223372036854775807)
  ELSE ${alias}.rowid END,${alias}.rowid`;
 const musicNameJoins=`LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN users u ON u.id=p.user_id`;
 function detail(id:string){
  const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(group(),id,rooms.version(id)) as {snapshot_json:string}|undefined;
  return row?z.object({rooms:z.array(SettlementRoom).nullish(),people:z.array(z.object({id:z.string(),label:z.string(),status:z.string()}))}).parse(JSON.parse(row.snapshot_json)):null;
 }
function originalRoster(id:string,viewerId:string|null): z.infer<typeof ActivityRoster> {
  const event = requireOriginalActivityAccess(db,binding,request,id,viewerId);
  const rows = db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS name,a.note,a.status,a.user_id,a.manager_id,
    a.withdrawal_requested,a.confirmation_state,a.attendance,a.payer_kind,m.nickname AS manager_name,
    o.payer_name AS origin_payer,ep.avatar_url
    FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id
    LEFT JOIN roster_parties party ON party.group_id=a.group_id AND party.id=a.party_id LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id
    LEFT JOIN external_identities ei ON ei.user_id=a.user_id AND ei.provider='qq' AND ei.client_id=?
    LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
    WHERE a.group_id=? AND a.event_id=? AND a.status IN ('confirmed','waiting','tentative') ORDER BY party.seq,a.seq`).all('',group(),id) as {id:string;name:string;note:string;status:'confirmed'|'waiting'|'tentative';user_id:string|null;manager_id:string;withdrawal_requested:number;confirmation_state:string;attendance:string;payer_kind:string;manager_name:string;origin_payer:string|null;avatar_url:string|null}[];
  let waiting = 0;
  const participants = rows.map((row,index) => ({
    id:row.id,name:row.name,note:row.note,status:row.status,position:index+1,waitingPosition:row.status === 'waiting' ? ++waiting : null,
    isMe:!!viewerId && row.user_id === viewerId,isGuest:row.user_id === null,managedByMe:row.manager_id === viewerId,
    managerName:row.manager_name,payerName:row.origin_payer ?? (row.payer_kind === 'self' ? row.name : row.manager_name),
    withdrawalRequested:!!row.withdrawal_requested,confirmationState:row.confirmation_state,attendance:row.attendance,avatarUrl:safeAvatar(row.avatar_url ?? ''),
  })).sort((a,b) => ['confirmed','waiting','tentative'].indexOf(a.status)-['confirmed','waiting','tentative'].indexOf(b.status));
  return {eventId:id,revision:event.revision,participants};
}
  const own = db.prepare(`SELECT id FROM music_profiles WHERE group_id=? AND user_id=? AND ${active('music_profiles')}`).get(group(),userId) as { id: string } | undefined;
  if (!own) throw withApiError(new DomainError('MUSIC_PROFILE_REQUIRED', '請先保存成分，再使用分房試算', 403));
  // Validate event visibility before admission, and reject saturated calculation
  // requests before loading the full music projection. Reads need no CPU slot.
  const context = eventId ? { roster: originalRoster(eventId,userId), event: rooms.current(eventId) } : null;
  const entries = db
    .prepare(
      `SELECT e.id,e.name,e.kind,count(p.id) count FROM music_entries e LEFT JOIN music_selections s ON s.group_id=e.group_id AND s.entry_id=e.id
    LEFT JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id AND ${active('p')} WHERE e.group_id=? GROUP BY e.id ORDER BY ${order('entry','e')}`,
    )
    .all(group()) as MatchEntry[];
  const profiles = db
    .prepare(
      `SELECT p.id,p.user_id,${musicNameSQL} name,f.gender,f.gender_public,l.fields_json,l.legacy_key FROM music_profiles p ${musicNameJoins} WHERE p.group_id=? AND ${active('p')} ORDER BY ${order('profile','p')}`,
    )
    .all(group()) as {
    id: string;
    user_id: string | null;
    name: string;
    gender: string | null;
    gender_public: number | null;
    fields_json: string | null;
    legacy_key: string | null;
  }[];
  // Original Python ties compare identity strings, not migrated profile IDs.
  // Only ordinal ranks enter workers; original keys stay in this projection.
  const identityOrder = new Map(
    [...profiles]
      .sort((a, b) => musicCodepointOrder(a.legacy_key ?? a.id, b.legacy_key ?? b.id))
      .map((profile, index) => [profile.id, index]),
  );
  const picks = new Map<string, RoomMember['selections'][number][]>();
  for (const row of db
    .prepare('SELECT profile_id,entry_id,level FROM music_selections WHERE group_id=? ORDER BY profile_id,position')
    .all(group()) as { profile_id: string; entry_id: string; level: number }[]) {
    const list = picks.get(row.profile_id) ?? [];
    list.push({ entryId: row.entry_id, level: row.level });
    picks.set(row.profile_id, list);
  }
  const music = profiles.map((profile) => {
    const legacy = profile.gender_public === null ? legacyMusicFields(profile.name, profile.fields_json ?? '{}') : null;
    const gender = (legacy ? legacy.genderPublic : !!profile.gender_public)
      ? (legacy?.gender ?? profile.gender ?? '')
      : '';
    return {
      id: profile.id,
      name: profile.name,
      selections: picks.get(profile.id) ?? [],
      gender,
      tieBreakOrder: identityOrder.get(profile.id)!,
      userId: profile.user_id,
    };
  });
  let members: {
      id: string;
      name: string;
      profileId: string | null;
      pickCount: number;
      status: string;
      isMe: boolean;
      recommendation: number | null;
    }[],
    work: RoomMember[],
    revision: number | null = null,
    title = '自由分房',
    canAdopt = false;
  if (eventId && context) {
    const { roster, event } = context;
    revision = roster.revision;
    title = event.title;
    const links = new Map(
      (
        db.prepare('SELECT id,user_id FROM attendees WHERE group_id=? AND event_id=?').all(group(),eventId) as {
          id: string;
          user_id: string | null;
        }[]
      ).map((row) => [row.id, row.user_id]),
    );
    const closed = new Set(
      (
        db.prepare('SELECT user_id FROM privacy_requests').all() as {
          user_id: string;
        }[]
      ).map((row) => row.user_id),
    );
    const byUser = new Map(
      music.filter((member) => member.userId && !closed.has(member.userId)).map((member) => [member.userId, member]),
    );
    work = [];
    members = roster.participants.map((person) => {
      const profile = byUser.get(links.get(person.id) ?? null);
      work.push({
        id: person.id,
        name: person.name,
        selections: profile?.selections ?? [],
        gender: profile?.gender ?? '',
        ...(profile ? { tieBreakOrder: profile.tieBreakOrder } : {}),
      });
      return {
        id: person.id,
        name: person.name,
        profileId: profile?.id ?? null,
        pickCount: profile?.selections.length ?? 0,
        status: person.status,
        isMe: person.isMe,
        recommendation: null,
      };
    });
    canAdopt =
      rooms.scopes(event,userId).has('owner') &&
      !event.archived_at &&
      !['draft', 'cancelled'].includes(event.lifecycle) &&
      !rooms.version(eventId);
  } else {
    work = music.map(({ id, name, selections, gender, tieBreakOrder }) => ({
      id,
      name,
      selections,
      gender,
      tieBreakOrder,
    }));
    const me = music.find((member) => member.id === own.id)!,
      scores = new Map(musicMatches(me, music, entries).matches.map((row) => [row.member.id, row.stats.matchPercent]));
    members = music.map((member) => ({
      id: member.id,
      name: member.name,
      profileId: member.id,
      pickCount: member.selections.length,
      status: '',
      isMe: member.id === own.id,
      recommendation: scores.get(member.id) ?? null,
    }));
  }
  let currentRooms;
  if (eventId) {
    const invoice = detail(eventId), plan = rooms.plan(eventId);
    const version = invoice?.rooms ? rooms.version(eventId) : plan.version;
    if (version) currentRooms = {
      kind: invoice?.rooms ? 'actual' as const : 'plan' as const,
      version,
      rooms: (invoice?.rooms ?? plan.rooms).map(room => ({
        id: room.id, name: room.name, members: room.person_ids,
      })),
    };
  }
  const sourceVersion = createHash('sha256')
    .update(
      JSON.stringify({
        userId,
        ownId: own.id,
        eventId,
        revision,
        canAdopt,
        currentRooms,
        members,
        work,
        entries,
      }),
    )
    .digest('hex');
  return {
    source: RoomLabSource.parse({
      eventId,
      title,
      sourceVersion,
      revision,
      canAdopt,
      ...(currentRooms ? { currentRooms } : {}),
      members,
      selfId: members.find((member) => member.isMe)?.id ?? null,
    }),
    work,
    entries,
  };
}
