import {z} from 'zod';
import {GroupId} from './groups';
import {Activity} from './activities';
export const ReservationWorkspace=z.object({id:GroupId,scope:z.string().regex(/^[a-f0-9]{64}$/),nickname:z.string()}).strict();
export const ReservationSession=z.object({workspace:ReservationWorkspace.nullable()}).strict();
export const CreateReservationWorkspace=z.object({confirm:z.literal(true)}).strict();
export const ReservationActivitiesQuery=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(100).default(''),filter:z.enum(['upcoming','registered','organizing','past']).default('upcoming')}).strict();
export const ReservationActivities=z.object({events:z.array(Activity.extend({groupId:GroupId,isOrganizer:z.boolean(),myRegistration:z.string().nullable()}).strict()),page:z.number().int().positive(),hasMore:z.boolean()}).strict();
