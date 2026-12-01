import { z } from 'zod';
import { MusicEntryCommand, OnboardingCommand, OnboardingStep, SaveMyAnime, SaveProfile, Selection } from '@qgroup/contracts';
export const OnboardingOperation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('onboarding'), input: OnboardingCommand, key: z.string().uuid().optional() }).strict(),
  z.object({ kind: z.literal('selections'), input: SaveProfile, key: z.string().uuid().optional() }).strict(),
  z.object({ kind: z.literal('entry'), input: MusicEntryCommand, key: z.string().uuid().optional() }).strict(),
  z.object({ kind: z.literal('anime'), input: SaveMyAnime, key: z.string().uuid().optional() }).strict(),
]);
export const OnboardingDraft = z.object({
  profileId: z.string().nullable(), musicEpoch: z.number().int().nonnegative(), revision: z.number().int().nonnegative(),
  fieldsRevision: z.number().int().nonnegative(), contactRevision: z.number().int().nonnegative(),
  name: z.string(), gender: z.string(), genderPublic: z.boolean(), contactQQ: z.string(),
  selections: z.array(Selection).max(20), returnTo: z.string(), viewStep: OnboardingStep,
  entryDraft: z.object({ kind: z.enum(['main', 'sub']), name: z.string(), category: z.string() }).nullable().default(null),
  pending: OnboardingOperation.and(z.object({ key: z.string().uuid() })).optional(),
}).strict();
export type OnboardingValue = z.infer<typeof OnboardingDraft>;

export const onboardingDraftKey = (scope: string, musicEpoch: number) => 'qgroup:rebuild:music:welcome:v1:' + scope + ':' + musicEpoch;
