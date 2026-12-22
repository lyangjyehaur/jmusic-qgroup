import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AddLiveRoom, DeleteLiveRoom, EmptyHttpQuery, RefreshLiveRoom, SetLiveRoom, SetLiveNotifications } from '@qgroup/contracts';
import { LiveRoomPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import type { Security } from './security';
import type { AdminSecurity } from './admin-security';
import { LiveStore } from './live-store';
import { liveView } from './live-monitor';
import { type LiveProvider, liveError, parseLiveRoom } from './bilibili-provider';
import { createLiveCovers } from './live-covers';

export function registerLive(app: FastifyInstance, store: LiveStore, provider: LiveProvider, security: Security, admin: AdminSecurity, now: () => Date, coverFetcher?: typeof fetch) {
  const covers = createLiveCovers(coverFetcher);
  app.addHook('onClose', async () => { covers.clear(); });
  app.get('/api/v2/live', async request => { security.scopedMember(request); EmptyHttpQuery.parse(request.query); return liveView(store, false, now().getTime()); });
  app.get('/api/v2/admin/live-rooms', async request => { admin.authority(request); EmptyHttpQuery.parse(request.query); return liveView(store, true, now().getTime()); });
  app.get('/api/v2/admin/live-notifications',async request=>{admin.authority(request);EmptyHttpQuery.parse(request.query);return store.notifications();});
  app.post('/api/v2/admin/live-notifications',async request=>{
    const access=admin.authority(request,true),body=SetLiveNotifications.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);
    return store.setNotifications(access.actorRef,key,body,now().getTime());
  });
  app.post('/api/v2/admin/live-rooms', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async request => {
    const access = admin.authority(request, true), body = AddLiveRoom.parse(request.body), key = z.string().uuid().parse(request.headers['idempotency-key']);
    const input = { command: 'add', ...body }, replay = store.receipt(access.actorRef, key, input); if (replay) return replay;
    let id: number; try { id = parseLiveRoom(body.room); } catch { throw new DomainError('LIVE_ROOM_INVALID', '請輸入直播間 ID 或 Bilibili 直播間網址', 400); }
    const snapshot = await provider.snapshot(id, AbortSignal.timeout(15000)).catch(error => { const code = liveError(error); throw new DomainError('LIVE_LOOKUP_FAILED', code === 'rate_limited' ? 'Bilibili 暫時限制查詢，請稍後再試' : code === 'authentication' ? 'Bilibili 查詢需要更新伺服器授權，請聯絡維護者' : '無法確認這個直播間，請檢查 ID 後重試', 503); });
    if (admin.authority(request, true).scope !== access.scope) throw new DomainError('ADMIN_CHANGED', '管理權限已變更，請重新讀取後確認', 403);
    return store.mutate(access.actorRef, key, input, () => store.add(snapshot), now().getTime());
  });
  app.post('/api/v2/admin/live-rooms/:roomId/settings', async request => {
    const access = admin.authority(request, true), { roomId } = LiveRoomPath.parse(request.params), body = SetLiveRoom.parse(request.body), key = z.string().uuid().parse(request.headers['idempotency-key']);
    return store.mutate(access.actorRef, key, { command: 'set', roomId, ...body }, () => store.set(roomId,body.revision,body.enabled,body.position), now().getTime());
  });
  app.post('/api/v2/admin/live-rooms/:roomId/delete', async request => {
    const access = admin.authority(request, true), { roomId } = LiveRoomPath.parse(request.params), body = DeleteLiveRoom.parse(request.body), key = z.string().uuid().parse(request.headers['idempotency-key']);
    return store.mutate(access.actorRef, key, { command: 'delete', roomId, ...body }, () => store.delete(roomId,body.revision), now().getTime());
  });
  app.post('/api/v2/admin/live-rooms/:roomId/refresh', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async request => {
    admin.authority(request, true); const { roomId } = LiveRoomPath.parse(request.params); RefreshLiveRoom.parse(request.body); store.requestRefresh(roomId); return { ok: true as const };
  });
  app.get('/api/v2/live/:roomId/cover', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (request, reply) => {
    security.scopedMember(request); const { roomId } = LiveRoomPath.parse(request.params); EmptyHttpQuery.parse(request.query);
    if (!liveView(store, false, now().getTime()).items.some(room => room.roomId === roomId)) throw new DomainError('LIVE_COVER_NOT_FOUND', '直播封面已不可用', 404);
    const source = store.get(roomId)?.snapshot?.coverSource; if (!source) throw new DomainError('LIVE_COVER_NOT_FOUND', '這個直播間沒有封面', 404);
    const bytes = await covers.load(source).catch(() => { throw new DomainError('LIVE_COVER_UNAVAILABLE', '直播封面暫時無法取得', 503); });
    security.scopedMember(request);
    if (store.get(roomId)?.snapshot?.coverSource !== source || !liveView(store, false, now().getTime()).items.some(room => room.roomId === roomId)) throw new DomainError('LIVE_COVER_NOT_FOUND', '直播封面已不可用', 404);
    return reply.type('image/webp').send(bytes);
  });
  app.get('/api/v2/admin/live-rooms/:roomId/cover', async (request, reply) => {
    admin.authority(request); const { roomId } = LiveRoomPath.parse(request.params); EmptyHttpQuery.parse(request.query);
    const source = store.get(roomId)?.snapshot?.coverSource; if (!source) throw new DomainError('LIVE_COVER_NOT_FOUND', '這個直播間沒有封面', 404);
    const bytes = await covers.load(source).catch(() => { throw new DomainError('LIVE_COVER_UNAVAILABLE', '直播封面暫時無法取得', 503); });
    admin.authority(request); if (store.get(roomId)?.snapshot?.coverSource !== source) throw new DomainError('LIVE_COVER_NOT_FOUND', '直播封面已不可用', 404);
    return reply.type('image/webp').send(bytes);
  });
}
