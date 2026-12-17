import {z} from 'zod';
import {GroupId} from './groups';
import {LegacyRequestCheck,LegacyRequestReceipt} from './legacy-local';
export const LegacyBrowserNamespace=z.enum(['rebuild_v2','python_board_v1']);
export const LegacyBrowserSourceQuery=z.object({namespace:LegacyBrowserNamespace,groupId:GroupId.optional()}).strict();
export const GroupLegacyBrowserSource=z.object({namespace:LegacyBrowserNamespace,sourceId:z.string().min(1).max(128),sourceDigest:z.string().regex(/^[a-f0-9]{64}$/),groupId:GroupId,scope:z.string().regex(/^[a-f0-9]{64}$/)}).strict().nullable();
export const GroupLegacyRequestCheck=LegacyRequestCheck.extend({namespace:LegacyBrowserNamespace,sourceId:z.string().min(1).max(128),sourceDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export const GroupLegacyRequestReceipt=LegacyRequestReceipt.extend({groupId:GroupId,target:z.object({kind:z.enum(['activity','poll','anime']),id:z.string().min(1).max(80)}).strict().optional()}).strict();
