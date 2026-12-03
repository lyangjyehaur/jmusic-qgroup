import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { Onboarding, OnboardingCommand } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import { getProfile } from './repositories';
import { blankProfile } from './music-catalog';
import { profileFields, saveMusicFields } from './music-fields';
import { musicContact, saveMusicContact } from './music-contact';
import { hash, type Security } from './security';
import { requireSavedMusic } from './music-access';

type State = z.infer<typeof Onboarding>;
const Stored = Onboarding.omit({ revision: true, profile: true, fields: true, contact: true }).extend({ version: z.literal(1), profileId: z.string().nullable() }).strict();
const action = 'music_onboarding';
export function onboardingState(db: DB, userId: string): State {
  const musicEpoch = (db.prepare('SELECT epoch FROM music_account_epochs WHERE user_id=?').get(userId) as { epoch: number } | undefined)?.epoch ?? 0;
  const profile = getProfile(db, userId), fields = profile ? profileFields(db, profile.id) : null, contact = profile ? musicContact(db, userId) : null;
  // Existing account history already has the correct erasure and backup behavior.
  // Store only progress, never contact numbers, gender, search text or return links.
  const row = db.prepare('SELECT id,details_json FROM account_audit WHERE user_id=? AND action=? ORDER BY id DESC LIMIT 1').get(userId, action) as { id: number; details_json: string } | undefined;
  const stored = row ? Stored.parse(JSON.parse(row.details_json)) : null;
  const current = stored?.musicEpoch === musicEpoch && stored.profileId === (profile?.id ?? null) ? stored : null;
  const hasSelections = !!profile?.selections.length;
  const basicsDone = current?.basicsDone ?? !!(fields && fields.revision > 0);
  return Onboarding.parse({
    revision: row?.id ?? 0, musicEpoch, profile, fields, contact, basicsDone,
    status: current?.status === 'in_progress' ? 'in_progress' : hasSelections ? 'completed' : current?.status ?? 'new',
    step: current?.step ?? (hasSelections ? 'complete' : !profile ? 'identity' : basicsDone ? 'main' : 'basics'),
    reminder: current?.reminder ?? 'enabled', reminderAfter: current?.reminderAfter ?? null,
  });
}
export function registerOnboarding(app: FastifyInstance, db: DB, security: Security, now: () => Date, botEnabledDefault = false) {
  app.get('/api/v2/me/onboarding', async request => onboardingState(db, security.scopedMember(request).id));
  app.post('/api/v2/me/onboarding', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => db.transaction(() => {
    const member = security.memberWrite(request), input = OnboardingCommand.parse(request.body);
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    const before = onboardingState(db, member.id);
    if (input.musicEpoch !== before.musicEpoch) throw withApiError(new DomainError('PROFILE_ERASED', '成分已刪除、重建或移交，請重新開啟引導', 409));
    const signature = hash('v2:POST:/api/v2/me/onboarding:' + JSON.stringify(input));
    const previous = db.prepare('SELECT signature,response_json,response_status FROM request_results WHERE user_id=? AND request_key=?').get(member.id, key) as { signature: string; response_json: string; response_status: number } | undefined;
    if (previous) {
      if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
      reply.code(previous.response_status); return JSON.parse(previous.response_json) as State;
    }
    if (input.revision !== before.revision) throw withApiError(new DomainError('ONBOARDING_CHANGED', '引導進度已更新；輸入仍保留，請核對目前進度', 409));
    const next = { ...before }, stamp = now().toISOString();
    if (input.command === 'start') {
      next.reminder = 'enabled'; next.reminderAfter = null;
      if (before.status === 'completed') next.step = 'complete';
      else { next.status = 'in_progress'; next.step = before.status === 'skipped' ? !before.profile ? 'identity' : before.basicsDone ? 'main' : 'basics' : before.step; }
    } else if (input.command === 'basics') {
      if ((before.profile?.id ?? null) !== input.profileId) throw withApiError(new DomainError('PROFILE_ERASED', '目前成分已改變，請核對後再保存', 409));
      if (!before.profile && (input.fieldsRevision || input.contactRevision)) throw withApiError(new DomainError('ONBOARDING_CHANGED', '成分資料版本不符，請重新核對', 409));
      const profileId = before.profile?.id ?? blankProfile(db, member, stamp);
      const fields = profileFields(db, profileId);
      saveMusicFields(db, member.id, { profileId, musicEpoch: input.musicEpoch, revision: input.fieldsRevision, name: input.name, note: fields.note, gender: input.gender, genderPublic: input.genderPublic }, now, botEnabledDefault, (details, message) => request.log.error(details, message));
      saveMusicContact(db, member.id, { profileId, musicEpoch: input.musicEpoch, revision: input.contactRevision, contactQQ: input.contactQQ }, now);
      next.basicsDone = true; next.status = 'in_progress'; next.step = 'main';
    } else if (input.command === 'progress') {
      if (input.step === 'complete' || input.step === 'anime') requireSavedMusic(db, member.id);
      next.step = input.step;
      if (input.step === 'complete' || input.step === 'anime') next.status = before.profile?.selections.length ? 'completed' : 'skipped';
      else next.status = 'in_progress';
    } else if (input.command === 'finish') {
      requireSavedMusic(db, member.id);
      next.status = before.profile?.selections.length ? 'completed' : 'skipped'; next.step = 'complete';
    } else {
      next.reminder = input.reminder;
      next.reminderAfter = input.reminder === 'snoozed' ? new Date(now().getTime() + 7 * 86400000).toISOString() : null;
    }
    const profile = getProfile(db, member.id);
    const details = Stored.parse({ version: 1, profileId: profile?.id ?? null, musicEpoch: before.musicEpoch, basicsDone: next.basicsDone, status: next.status, step: next.step, reminder: next.reminder, reminderAfter: next.reminderAfter });
    db.prepare('INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,?,?,?)').run(member.id, action, JSON.stringify(details), stamp);
    const result = onboardingState(db, member.id);
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run(member.id, key, signature, JSON.stringify(result), stamp);
    if (profile) db.prepare('INSERT INTO music_profile_receipts VALUES(?,?,?)').run(member.id, key, profile.id);
    return result;
  }).immediate());
}
