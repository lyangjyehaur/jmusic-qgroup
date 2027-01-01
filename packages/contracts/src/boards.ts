import {z} from 'zod';
import {GroupId,MyGroups} from './groups';
export const MyBoards=MyGroups.extend({originalGroupId:GroupId.nullable()}).strict();
export const CreateBoard=z.object({name:z.string().trim().min(1).max(80).refine(value=>!/[\x00-\x1f\x7f]/.test(value)),confirm:z.literal(true)}).strict();
export const JoinBoard=z.object({groupId:GroupId,confirm:z.literal(true)}).strict();
