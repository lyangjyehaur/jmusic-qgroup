import type { FastifyInstance } from 'fastify';
import { REBUILD_SCHEMA_VERSION,type DB } from '@qgroup/database';
import { ParticipationQuery } from '@qgroup/contracts';
import { ActivityPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import { hash, type Security } from './security';
import { withApiError } from './error-display';
import {projectParticipationCollection,projectParticipationMembers,filterParticipation as filtered,participationRecords as records,participationOverview,type ParticipationEvent as Event,type ParticipationPerson as Person} from './participation-model';

export const legacyParticipationMemberKey = (id: string) => hash('qgroup-participation-member:' + id);
const memberKey=legacyParticipationMemberKey;
function legacySchema(db:DB){if(![19,20,REBUILD_SCHEMA_VERSION].includes((db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}).version))throw Error('Legacy participation adapter requires schema 19');}
export function legacyParticipationCollection(db: DB, now: Date, viewerId?: string) {
  legacySchema(db);
  // Personal results require actual user_id and the same invitation access as the activity.
  // Ownership, management, matching names and payment responsibility never imply attendance.
  const rows = db.prepare(`SELECT e.* FROM events e WHERE e.status!='deleted'
    AND e.lifecycle IN ('scheduled','ongoing','ended')
    AND (e.actual_started_at IS NOT NULL OR e.formation_state IN ('confirmed','formed') OR (SELECT count(*) FROM attendees a WHERE a.event_id=e.id AND a.status='confirmed')>=e.minimum_participants)
    AND ${viewerId ? `(e.visibility='public' OR e.owner_id=? OR EXISTS(SELECT 1 FROM event_access x WHERE x.event_id=e.id AND x.user_id=?))
    AND EXISTS(SELECT 1 FROM attendees a WHERE a.event_id=e.id AND a.status='confirmed' AND a.attendance!='absent' AND a.user_id=?)` : "e.visibility='public'"}`).all(...(viewerId ? [viewerId, viewerId, viewerId] : [])) as Event[];
  return projectParticipationCollection(rows,now);
}
const collection=legacyParticipationCollection;
export function legacyParticipationPeople(db: DB, qqClientId?: string) {
  legacySchema(db);
  const people = db.prepare(`SELECT a.event_id,CASE WHEN u.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id) THEN a.user_id END AS user_id,
    u.nickname AS name,ep.avatar_url FROM attendees a LEFT JOIN users u ON u.id=a.user_id JOIN events e ON e.id=a.event_id
    LEFT JOIN external_identities ei ON ei.user_id=u.id AND ei.provider='qq' AND ei.client_id=?
    LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
    WHERE a.status='confirmed' AND a.attendance!='absent' AND e.visibility='public' AND e.status!='deleted' AND e.lifecycle IN ('scheduled','ongoing','ended')`).all(qqClientId ?? '') as Person[];
  return people;
}
const members=(db:DB,events:ReturnType<typeof projectParticipationCollection>['events'],qqClientId?:string)=>projectParticipationMembers(legacyParticipationPeople(db,qqClientId),events,memberKey);
export function registerParticipation(app: FastifyInstance, db: DB, security: Security, now: () => Date, qqClientId?: string) {
  app.get('/api/v2/activities/participation', async request => {
    const query = ParticipationQuery.parse(request.query);
    return db.transaction(() => {
      return participationOverview(collection(db,now()),query,legacyParticipationPeople(db,qqClientId),memberKey);
    })();
  });
  app.get('/api/v2/activities/participation/members/:id', async request => {
    const { id } = ActivityPath.parse(request.params), query = ParticipationQuery.parse(request.query);
    return db.transaction(() => {
      const data = collection(db, now()), member = members(db, data.events).byId.get(id);
      if (!member) throw withApiError(new DomainError('NOT_FOUND', '找不到公開的參加紀錄', 404));
      return records(member.name, filtered(data.events.filter(e => member.events.has(e.id)), query), query);
    })();
  });
  app.get('/api/v2/me/participation', async request => {
    const viewer = security.scopedMember(request), query = ParticipationQuery.parse(request.query);
    return db.transaction(() => {
      const data = collection(db, now(), viewer.id);
      return { ...records(viewer.nickname, filtered(data.events, query), query), periods: data.periods, categories: data.categories };
    })();
  });
}
