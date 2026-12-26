import { z } from 'zod';
import { ActivityLifecycleAction, ChangeActivityLifecycle } from '@qgroup/contracts';

const Pending=z.object({key:z.string().uuid(),input:ChangeActivityLifecycle}).strict();
export const ActivityLifecycleDraft=z.object({revision:z.number().int().min(0),action:ActivityLifecycleAction.or(z.literal('')),reason:z.string(),pending:Pending.optional(),continueToSettlement:z.boolean().optional(),preset:ActivityLifecycleAction.optional(),finishThenSettle:z.boolean().optional(),settlementEntry:z.literal('beta').optional()}).strict();
