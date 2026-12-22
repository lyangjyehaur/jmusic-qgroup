import { z } from 'zod';

export const LiveRoomId = z.number().int().positive().max(2147483647);
export const LiveSnapshot = z.object({
  roomId: LiveRoomId, uid: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  name: z.string().max(100), title: z.string().max(500),
  coverSource: z.string().max(2048), liveStatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  checkedAt: z.string().datetime(),
}).strict();
export const LiveRoom = z.object({
  roomId: LiveRoomId, enabled: z.boolean(), position: z.number().int().min(0).max(9999), revision: z.number().int().positive(),
  name: z.string(), title: z.string(), hasCover: z.boolean(), coverVersion: z.string(),
  status: z.enum(['live', 'offline', 'replay', 'unknown']), checkedAt: z.string().datetime().nullable(),
  connection: z.enum(['connected', 'connecting', 'disconnected', 'disabled']),
  error: z.enum(['unavailable', 'rate_limited', 'authentication', 'storage']).nullable(),
}).strict();
export const LiveRooms = z.object({ items: z.array(LiveRoom), unavailable: z.number().int().nonnegative(), monitoring: z.boolean() }).strict();
export const AddLiveRoom = z.object({ room: z.string().trim().min(1).max(2048) }).strict();
export const SetLiveRoom = z.object({ revision: z.number().int().positive(), enabled: z.boolean(), position: z.number().int().min(0).max(9999) }).strict();
export const DeleteLiveRoom = z.object({ revision: z.number().int().positive(), confirm: z.literal(true) }).strict();
export const RefreshLiveRoom = z.object({ confirm: z.literal(true) }).strict();
export const LiveRoomResult = z.object({ roomId: LiveRoomId, command: z.enum(['add', 'set', 'delete']), revision: z.number().int().nonnegative() }).strict();
export const LiveNotifications = z.object({enabled:z.boolean(),revision:z.number().int().positive()}).strict();
export const SetLiveNotifications = LiveNotifications;
