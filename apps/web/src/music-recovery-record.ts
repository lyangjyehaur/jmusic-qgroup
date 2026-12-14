import { z } from 'zod';
// A lookup pointer and a confirmed action only. PINs, digests and OAuth proofs never enter storage.
export const MusicRecoveryRecord=z.object({requestId:z.string().uuid(),legacyQQ:z.string().regex(/^[0-9]{4,12}$/).optional(),action:z.enum(['finish','cancel']).optional()}).strict().refine(value=>!!value.legacyQQ||value.action==='cancel','缺少原 QQ 的紀錄只能核對取消操作');
export type MusicRecoveryRecord=z.infer<typeof MusicRecoveryRecord>;
