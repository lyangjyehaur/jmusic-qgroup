import { z } from 'zod';
import { ActivityCapabilities } from './activity-capabilities';

export const Activity = z.object({
  id: z.string(), title: z.string(), category: z.string(), location: z.string(),
  startsAt: z.string(), deadline: z.string(), durationHours: z.number().nullable(), timezone: z.string().nullable(),
  description: z.string(), capacity: z.number().int(), minimumParticipants: z.number().int(),
  lifecycle: z.string(), phase: z.string(), registrationOpen: z.boolean(), estimatedOver: z.boolean(),
  formationState: z.string().optional(),
  actualStartedAt: z.string().nullable().optional(),
  cancellationReason: z.string().optional(),
  archived: z.boolean(), confirmed: z.number().int(), waiting: z.number().int(), tentative: z.number().int(),
  feePolicy:z.string(),withdrawalDeadline:z.string().nullable(),conditionsVersion:z.number().int(),changeSummary:z.string(),visibility:z.string(),
  capabilities: ActivityCapabilities.optional(),
  sections:z.object({rooms:z.boolean(),songs:z.boolean()}).optional(),
  ownerAvatarUrl: z.string().optional(),
});
export type ActivityView = z.infer<typeof Activity>;
/** Browse classification; leaves actual lifecycle and registration state unchanged. */
export function activityListStatus(event: Pick<ActivityView, 'phase' | 'estimatedOver' | 'archived' | 'minimumParticipants' | 'confirmed' | 'registrationOpen' | 'capacity' | 'formationState' | 'actualStartedAt'>) {
  if (event.phase === 'cancelled' && event.formationState === 'unformed') return 'unformed';
  if (!event.actualStartedAt && !['confirmed','formed'].includes(event.formationState ?? '') && ['scheduled','ongoing','ended'].includes(event.phase) && (event.phase === 'ended' || event.estimatedOver) && event.confirmed < event.minimumParticipants) return 'unformed';
  if (event.archived) return 'archived';
  if (event.estimatedOver) return 'ended';
  if (['draft','ongoing','ended','cancelled'].includes(event.phase)) return event.phase;
  if (!event.registrationOpen) return 'paused';
  return event.capacity > 0 && event.confirmed >= event.capacity ? 'full' : 'open';
}
export const ListedActivity = Activity.extend({
  card:z.object({
    ownerName:z.string(),ownerAvatarUrl:z.string(),
    faces:z.array(z.object({name:z.string(),avatarUrl:z.string()})).max(4),
  }).optional(),
  // Actual organizer identity; management authority may also include administrators.
  isOrganizer: z.boolean().optional(),
  myRegistration: z.enum(['confirmed','waiting','tentative']).nullable().optional(),
  myWaitingPosition: z.number().int().positive().nullable().optional(),
  myConfirmationState: z.string().nullable().optional(),
});
// Only the opt-in personal home view includes an agenda. Its events and
// total count past registrations, paged independently of upcoming activities.
export const ActivityList = z.object({ agenda:z.array(ListedActivity).max(4).optional(), events: z.array(ListedActivity), page: z.number().int(), hasMore: z.boolean(), total: z.number().int().nonnegative().optional(), summary: z.object({ upcoming: z.number().int().nonnegative(), mine: z.number().int().nonnegative().nullable() }).optional() });
