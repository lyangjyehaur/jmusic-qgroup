import { z } from 'zod';
import { ActivityLifecycle } from './activity-arrangements';

/** Read-only entry metadata; operation endpoints still authorize fresh writes. */
export const ActivityCapabilities = z.object({
  ownerName: z.string(), settlerName: z.string().nullable(), collaborators: z.array(z.string()),
  isOwner: z.boolean(), myScopes: z.array(z.string()),
  canEditArrangements: z.boolean(), canManageSettlement: z.boolean(), hasSettlement: z.boolean(),
  lifecycle: ActivityLifecycle,
  attendance: z.object({canObserve:z.boolean(),canAdd:z.boolean()}).strict(),
}).strict();
