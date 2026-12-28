import { withApiError } from './error-display';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { activityListStatus, type ActivityView } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { EventRow } from './activity-arrangements';
import { personalHomePage, serializeEvent } from './repositories';
import { hash } from './security';
import { projectJournal, type JournalEntry } from './finance-projection';

const unavailable = () => withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
export type GroupEventRow = EventRow & { group_id: string; confirmed: number; waiting: number; tentative: number };
const projection = `SELECT e.*,
  (SELECT count(*) FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.status='confirmed') AS confirmed,
  (SELECT count(*) FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.status='waiting') AS waiting,
  (SELECT count(*) FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.status='tentative') AS tentative
  FROM events e`;
const participant = (context: GroupContext) => context.authority === 'member' || context.authority === 'resource' ? context.actorId : null;

/** Raw arrangement facts for authorized commands and bot producers; never an HTTP projection. */
export function readGroupEvent(db: DB, context: GroupContext, id: string): EventRow & { group_id: string } {
  return withGroupTransaction(db, context, () => {
    if ((!['member', 'resource', 'bot'].includes(context.authority) && !(context.authority==='scheduler'&&context.taskKind==='activity_formation')) ||
      (context.authority === 'resource' && (context.resourceKind !== 'activity' || context.resourceId !== id))) throw unavailable();
    const event = db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(context.groupId, id) as (EventRow & { group_id: string }) | undefined;
    if (!event) throw unavailable();
    return event;
  });
}

/** Only a current membership administrator manages this group's activities. */
export const isGroupActivityAdministrator=(context:GroupContext)=>context.authority==='member'&&context.role==='admin';

export function groupEventScopes(db: DB, context: GroupContext, eventId: string) {
  return withGroupTransaction(db, context, () => {
    if(!['member','public','resource','bot'].includes(context.authority))throw unavailable();
    if (context.authority === 'resource' && (context.resourceKind !== 'activity' || context.resourceId !== eventId)) throw unavailable();
    const userId = participant(context);
    if (!userId) return new Set<string>();
    const owner = db.prepare('SELECT owner_id FROM events WHERE group_id=? AND id=?').get(context.groupId, eventId) as { owner_id: string } | undefined;
    if (!owner) throw unavailable();
    if (owner.owner_id === userId || isGroupActivityAdministrator(context)) return new Set(['owner', 'schedule', 'roster', 'attendance', 'settlement']);
    const row = db.prepare('SELECT permissions_json FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?')
      .get(context.groupId, eventId, userId) as { permissions_json: string } | undefined;
    const scopes: unknown = row ? JSON.parse(row.permissions_json) : [];
    if (!Array.isArray(scopes) || scopes.some(scope => typeof scope !== 'string')) throw Error('Invalid stored event scopes');
    return new Set(scopes as string[]);
  });
}

export function requireGroupActivityAccess(db: DB, context: GroupContext, id: string, allowRemovedOwner = false): GroupEventRow {
  return withGroupTransaction(db, context, () => {
    if(!['member','public','resource','bot'].includes(context.authority))throw unavailable();
    if (context.authority === 'resource' && (context.resourceKind !== 'activity' || context.resourceId !== id)) throw unavailable();
    const event = db.prepare(projection + ' WHERE e.group_id=? AND e.id=?').get(context.groupId, id) as GroupEventRow | undefined;
    if (!event) throw unavailable();
    const userId = participant(context), scopes = groupEventScopes(db, context, id);
    if (event.status === 'deleted') {
      if (allowRemovedOwner && scopes.has('owner')) return event;
      throw unavailable();
    }
    if (event.lifecycle === 'draft') { if (!scopes.size) throw unavailable(); }
    else if (event.visibility !== 'public' && !scopes.has('owner') &&
      (!userId || !db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?')
        .get(context.groupId, id, userId))) throw unavailable();
    return event;
  });
}

export function getGroupActivity(db: DB, context: GroupContext, id: string, now: Date) {
  return withGroupTransaction(db, context, () => serializeEvent(requireGroupActivityAccess(db, context, id), now));
}

type ListFilters = { q?: string; status?: string; view?: 'home' };
const historical = (event: ActivityView) => event.archived || event.estimatedOver || ['ended', 'cancelled'].includes(event.phase);
function matches(event: ActivityView, filters: ListFilters) {
  const q = (filters.q ?? '').trim().toLocaleLowerCase();
  return (!q || (event.title + ' ' + event.location + ' ' + event.category).toLocaleLowerCase().includes(q)) &&
    (!filters.status || filters.status === 'all' || (filters.status === 'archived' ? event.archived : activityListStatus(event) === filters.status));
}
function ownRegistration(db: DB, context: GroupContext, eventId: string) {
  const userId = participant(context);
  const empty = { myRegistration: null, myWaitingPosition: null, myConfirmationState: null };
  if (!userId) return empty;
  const own = db.prepare(`SELECT id,status,confirmation_state FROM attendees WHERE group_id=? AND event_id=? AND user_id=?
    AND status IN ('confirmed','waiting','tentative') ORDER BY created_at,id LIMIT 1`).get(context.groupId, eventId, userId) as
    { id: string; status: 'confirmed' | 'waiting' | 'tentative'; confirmation_state: string } | undefined;
  if (!own) return empty;
  const waiting = own.status === 'waiting' ? db.prepare(`SELECT a.id FROM attendees a
    LEFT JOIN roster_parties party ON party.group_id=a.group_id AND party.id=a.party_id
    WHERE a.group_id=? AND a.event_id=? AND a.status='waiting' ORDER BY party.seq,a.seq`)
    .all(context.groupId, eventId) as { id: string }[] : [];
  return { myRegistration: own.status, myWaitingPosition: own.status === 'waiting' ? waiting.findIndex(person => person.id === own.id) + 1 : null,
    myConfirmationState: own.confirmation_state };
}

/** Financial participation uses the same invoice identities as the existing personal list. */
function hasOwnInvoiceBalance(db: DB, context: GroupContext, eventId: string) {
  const row = db.prepare(`SELECT d.snapshot_json FROM settlement_details d WHERE d.group_id=? AND d.event_id=?
    AND d.version=(SELECT max(h.version) FROM settlement_history h WHERE h.group_id=d.group_id AND h.event_id=d.event_id)`)
    .get(context.groupId, eventId) as { snapshot_json: string } | undefined;
  if (!row) return false;
  const bill = JSON.parse(row.snapshot_json) as { payers: { id: string }[] };
  const mine = new Set(['account:' + hash(eventId + ':' + context.actorId).slice(0, 16),
    ...(db.prepare(`SELECT o.payer_id FROM attendee_payment_origins o JOIN attendees a ON a.group_id=o.group_id AND a.id=o.attendee_id
      WHERE a.group_id=? AND a.event_id=? AND a.user_id=? AND o.claimant_owns=1`).all(context.groupId, eventId, context.actorId) as { payer_id: string }[]).map(row => row.payer_id)]);
  if (bill.payers.some(payer => mine.has(payer.id))) return true;
  const entries = (db.prepare('SELECT id,CAST(seq AS TEXT) AS seq,kind,reversal_of,payload_json FROM finance_entries WHERE group_id=? AND event_id=? ORDER BY finance_entries.seq')
    .all(context.groupId, eventId) as { id: string; seq: string; kind: string; reversal_of: string | null; payload_json: string }[])
    .map(({ payload_json, ...entry }) => ({ ...entry, seq: BigInt(entry.seq), payload: JSON.parse(payload_json) })) as JournalEntry[];
  return [...projectJournal(entries).credit.keys()].some(id => mine.has(id));
}
function myRows(db: DB, context: GroupContext) {
  if (context.authority !== 'member') throw unavailable();
  const user = context.actorId;
  const rows = db.prepare(projection + ` WHERE e.group_id=? AND e.status!='deleted' AND (
    (e.lifecycle='draft' AND (e.owner_id=? OR EXISTS(SELECT 1 FROM event_roles r WHERE r.group_id=e.group_id AND r.event_id=e.id AND r.user_id=?)))
    OR (e.lifecycle!='draft' AND (e.visibility='public' OR e.owner_id=? OR EXISTS(SELECT 1 FROM event_access x WHERE x.group_id=e.group_id AND x.event_id=e.id AND x.user_id=?))))
    ORDER BY e.starts_at DESC,e.id`).all(context.groupId, user, user, user, user) as GroupEventRow[];
  return rows.filter(event => event.owner_id === user ||
    !!db.prepare('SELECT 1 FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').get(context.groupId, event.id, user) ||
    !!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND status NOT IN ('withdrawn','invited') AND (user_id=? OR manager_id=?)").get(context.groupId, event.id, user, user) ||
    hasOwnInvoiceBalance(db, context, event.id));
}
function browseRows(db: DB, context: GroupContext, descending = false) {
  if (!['member','public','bot'].includes(context.authority)) throw unavailable();
  return db.prepare(projection + " WHERE e.group_id=? AND e.visibility='public' AND e.lifecycle!='draft' AND e.status!='deleted' ORDER BY e.starts_at " + (descending ? 'DESC' : 'ASC') + ',e.id')
    .all(context.groupId) as GroupEventRow[];
}
function summary(db: DB, context: GroupContext, now: Date) {
  return { upcoming: browseRows(db, context).filter(event => !historical(serializeEvent(event, now))).length,
    mine: context.authority === 'member' ? myRows(db, context).length : null };
}
export function listGroupActivities(db: DB, context: GroupContext, page: number, period: 'upcoming' | 'history', now: Date, filters: ListFilters = {}) {
  return withGroupTransaction(db, context, () => {
    const events = browseRows(db, context, period === 'history').map(row => serializeEvent(row, now))
      .filter(event => historical(event) === (period === 'history') && matches(event, filters));
    const start = (page - 1) * 20;
    return { events: events.slice(start, start + 20).map(event => ({ ...event, ...ownRegistration(db, context, event.id) })),
      page, hasMore: events.length > start + 20, total: events.length, summary: summary(db, context, now) };
  });
}
export function listMyGroupActivities(db: DB, context: GroupContext, page: number, now: Date, filters: ListFilters = {}) {
  return withGroupTransaction(db, context, () => {
    const events = myRows(db, context).map(row => ({ ...serializeEvent(row, now), isOrganizer: row.owner_id === context.actorId }))
      .filter(event => matches(event, filters)), start = (page - 1) * 20;
    if(filters.view==='home')return personalHomePage(events.map(event=>({...event,...ownRegistration(db,context,event.id)})),page);
    return { events: events.slice(start, start + 20).map(event => ({ ...event, ...ownRegistration(db, context, event.id) })),
      page, hasMore: events.length > start + 20, total: events.length, summary: summary(db, context, now) };
  });
}
