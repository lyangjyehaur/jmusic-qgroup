import {z} from 'zod';
import {ActivityCategory,ActivityArrangementInput} from './activity-arrangements';

const id=z.string().regex(/^plan-[a-f0-9]{16}$/);
const revision=z.number().int().nonnegative();
const slot=z.object({start:z.string().max(32),end:z.string().max(32)}).strict();
const shared={
 title:z.string().trim().min(1).max(60),category:ActivityCategory,location:z.string().trim().max(120),
 description:z.string().trim().max(3000),deadline:z.string().max(32),privateNames:z.boolean(),
};
// Each round has either local calendar dates or exact instants, never a mix.
const dates=z.array(z.object({day:z.iso.date()}).strict()).min(2).max(8);
const poll=z.object({...shared,mode:z.literal('poll'),slots:z.union([z.array(slot).min(2).max(8),dates])}).strict();
export const PlanningRound=z.discriminatedUnion('mode',[
 z.object({...shared,mode:z.literal('interest'),range:z.string().trim().max(80)}).strict(),poll,
]);
const interestOnly=z.literal('interested');
const stage={id,revision};
export const PlanningCommand=z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),round:PlanningRound}).strict(),
 z.object({action:z.literal('respond'),id,mode:z.enum(['interest','poll']),ballot:revision,slotCount:z.number().int().min(2).max(8).optional(),
  // null withdraws, [] explicitly records unavailable. Interest uses [0].
  choices:z.union([interestOnly,z.array(z.number().int().min(0).max(7)).max(8)]).nullable()}).strict(),
 z.object({action:z.literal('append'),...stage,notify:z.boolean().optional(),slots:z.union([z.array(slot).min(1).max(7),z.array(z.object({day:z.iso.date()}).strict()).min(1).max(7)])}).strict(),
 z.object({action:z.literal('close'),...stage}).strict(),
 z.object({action:z.literal('advance'),...stage,round:poll,notify:z.boolean()}).strict(),
 z.object({action:z.literal('publish'),...stage,values:ActivityArrangementInput,notify:z.boolean()}).strict()
]);
export const PlanningQuery=z.object({id:id.optional(),page:z.coerce.number().int().positive().max(100000).default(1),
 filter:z.enum(['active','past','hosted','answered']).default('active'),mode:z.enum(['interest','poll']).optional(),q:z.string().max(100).default('')});
const profile=z.object({name:z.string(),avatar:z.string()});
const result=z.object({round:PlanningRound,closed:z.boolean(),count:revision,totals:z.array(revision),unavailable:revision,
 undecided:revision,pendingReview:revision.optional(),pendingUnavailable:revision.optional(),newFrom:revision.optional(),mine:z.union([interestOnly,z.array(revision)]).nullable(),
 people:z.array(profile.extend({pendingReview:z.boolean().optional(),choices:z.union([interestOnly,z.array(revision)])}))});
export const ActivityPlan=result.extend({...stage,owner:profile,organizer:z.boolean(),ballot:revision,
 published:z.boolean(),recipients:revision,history:z.array(result)});
export const PlanningPage=z.object({enabled:z.boolean(),plans:z.array(ActivityPlan),hasMore:z.boolean(),page:revision});
export const PlanningResult=z.object({id,notified:revision});
