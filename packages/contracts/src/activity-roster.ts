import { z } from 'zod';
import { Selection } from './profile';

// Beta requests current qualification separately from the preserved default roster.
export const ActivityRosterQuery = z.object({includeAccess:z.literal('1').optional(),connections:z.literal('1').optional()});

export const ActivityRoster = z.object({hasPlaylist:z.literal(true).optional(),eventId:z.string(),revision:z.number().int(),participants:z.array(z.object({
  id:z.string(),name:z.string(),note:z.string(),status:z.enum(['confirmed','waiting','tentative']),position:z.number().int(),waitingPosition:z.number().int().nullable(),
  isMe:z.boolean(),isGuest:z.boolean(),managedByMe:z.boolean(),managerName:z.string(),payerName:z.string(),withdrawalRequested:z.boolean(),confirmationState:z.string(),attendance:z.string(),avatarUrl:z.string(),
  participationNeedsReview:z.literal(true).optional(),
  accessState:z.enum(['removed','restricted','pending','unavailable']).optional(),
  connection:z.object({profileId:z.string(),shared:z.array(z.string()).max(2)}).optional(),
  musicAccessBlocked:z.boolean().optional(),
}))});
export const AttendeeMusic = z.discriminatedUnion('state',[
  z.object({state:z.literal('unlinked')}),
  z.object({state:z.literal('viewer_unlinked')}),
  z.object({state:z.literal('ready'),profileId:z.string(),name:z.string(),isSelf:z.boolean(),picks:z.array(Selection.extend({name:z.string(),kind:z.enum(['main','sub']),shared:z.boolean()}))}),
]);
// Unreleased unified policy; the legacy Python policy/version remains independent.
