import { z } from 'zod';
import { BotDeliveryId } from './bot-deliveries';
import { PaymentCodeId, PaymentKind } from './payment-assets';
import { GroupId } from './groups';

export const GroupPath = z.object({ groupId: GroupId });
export const GroupPollPath = GroupPath.extend({ id: z.string().min(1).max(80) });
export const GroupActivityPath = GroupPath.extend({ id: z.string().min(1).max(80) });
export const GroupActivityPersonPath = GroupActivityPath.extend({ personId: z.string().min(1).max(80) });
export const GroupActivityAttendeePath = GroupActivityPath.extend({ attendeeId: z.string().min(1).max(80) });
export const GroupActivityVersionPath = GroupActivityPath.extend({ version: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
export const GroupActivityTokenPath = GroupActivityPath.extend({ token: z.string().min(1).max(256) });
export const GroupActivityItemPath = GroupActivityPath.extend({ itemId: z.string().regex(/^[a-f0-9]{16}$/) });
export const GroupActivityClaimPath = GroupActivityPath.extend({ claimId: z.string().regex(/^[a-f0-9]{16}$/) });
export const GroupPaymentHistoryKindPath = GroupActivityVersionPath.extend({ kind: PaymentKind });
export const GroupPaymentHistoryReceiptPath = GroupActivityVersionPath.extend({ itemId: PaymentCodeId });
export const GroupRequestIdPath = GroupPath.extend({ requestId: z.string().uuid() });
export const LiveRoomPath = z.object({ roomId: z.coerce.number().int().positive().max(2147483647) });

// These are the existing decoded Fastify path rules. Keep Number coercion and
// string delivery IDs intact; callers validate without rewriting URL values.
export const ActivityPath = z.object({ id: z.string().min(1).max(80) });
export const Identifier128Path = z.object({ id: z.string().min(1).max(128) });
export const GroupIdentifier128Path = Identifier128Path.extend({groupId:GroupId});
export const MusicProfilePath = z.object({ id: z.string().regex(/^m_[a-f0-9]{24,40}$/) });
export const GroupMusicProfilePath = MusicProfilePath.extend({groupId:GroupId});
export const ActivityTokenPath = ActivityPath.extend({ token: z.string().regex(/^[A-Za-z0-9_-]{32}$/) });
export const ActivityPersonPath = ActivityPath.extend({ personId: z.string().min(1).max(80) });
export const ActivityAttendeePath = ActivityPath.extend({ attendeeId: z.string().min(1).max(80) });
export const ActivityClaimPath = ActivityPath.extend({ claimId: z.string().regex(/^[a-f0-9]{16}$/) });
export const ActivityItemPath = ActivityPath.extend({ itemId: z.string().min(1).max(80) });
export const ActivityVersionPath = ActivityPath.extend({ version: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
export const RequestIdPath = z.object({ requestId: z.string().uuid() });
export const RequestKeyPath = z.object({ key: z.string().uuid() });
export const StrictRequestKeyPath = RequestKeyPath.strict();
export const GroupRequestKeyPath = GroupPath.extend(RequestKeyPath.shape);
export const WallpaperPath = z.object({ id: z.string().regex(/^w_(?:[a-f0-9]{24}|[a-f0-9]{32})$/) });
export const WallpaperDigestPath = WallpaperPath.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) });
export const GroupWallpaperPath=WallpaperPath.extend({groupId:GroupId});
export const GroupWallpaperDigestPath=WallpaperDigestPath.extend({groupId:GroupId});
export const BotDeliveryPath = z.object({ deliveryId: BotDeliveryId });
export const BotDeliveryEntityPath = ActivityPath.extend({ deliveryId: BotDeliveryId.optional() });
export const GroupBotDeliveryPath = BotDeliveryPath.extend({groupId:GroupId});
export const GroupBotDeliveryEntityPath = BotDeliveryEntityPath.extend({groupId:GroupId});
export const PaymentLibraryPath = z.object({ codeId: PaymentCodeId });
export const PaymentHistoryPath = z.object({ id: z.string().min(1).max(80), version: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER) });
export const PaymentHistoryKindPath = PaymentHistoryPath.extend({ kind: PaymentKind });
export const PaymentHistoryReceiptPath = PaymentHistoryPath.extend({ itemId: PaymentCodeId });

export const AnimePath = z.object({ id: z.string().regex(/^a_[a-f0-9]{24}$/) });
export const GroupAnimePath = GroupPath.extend(AnimePath.shape);
