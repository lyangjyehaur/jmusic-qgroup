import { z } from 'zod';
import { Profile } from './profile';
import { ContactQQ, MusicContact, MusicFields } from './profile-fields';

export const OnboardingStep = z.enum(['identity', 'basics', 'main', 'sub', 'complete', 'anime']);
export const Onboarding = z.object({
  revision: z.number().int().nonnegative(), musicEpoch: z.number().int().nonnegative(),
  status: z.enum(['new', 'in_progress', 'completed', 'skipped']), step: OnboardingStep,
  reminder: z.enum(['enabled', 'snoozed', 'dismissed']), reminderAfter: z.string().nullable(),
  basicsDone: z.boolean(), profile: Profile, fields: MusicFields.nullable(), contact: MusicContact.nullable(),
});
export const StoredOnboarding = Onboarding.omit({ revision: true, profile: true, fields: true, contact: true }).extend({ version: z.literal(1), profileId: z.string().nullable() }).strict();
const target = { revision: z.number().int().nonnegative(), musicEpoch: z.number().int().nonnegative() };
export const OnboardingCommand = z.discriminatedUnion('command', [
  z.object({ ...target, command: z.literal('start') }).strict(),
  z.object({ ...target, command: z.literal('basics'), profileId: z.string().nullable(),
    fieldsRevision: z.number().int().nonnegative(), contactRevision: z.number().int().nonnegative(),
    name: z.string().max(16384), gender: z.string().max(16384), genderPublic: z.boolean(), contactQQ: ContactQQ,
    confirm: z.literal(true),
  }).strict(),
  z.object({ ...target, command: z.literal('progress'), step: OnboardingStep }).strict(),
  z.object({ ...target, command: z.literal('finish') }).strict(),
  z.object({ ...target, command: z.literal('reminder'), reminder: z.enum(['enabled', 'snoozed', 'dismissed']) }).strict(),
]);
