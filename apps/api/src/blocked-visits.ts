import type { DB } from '@qgroup/database';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Security } from './security';
import { panelAccess } from './panel-blacklist';
import { clientAddress } from './client-address';
import { redactRequestURL } from './request-log';

type Kind = 'denied' | 'status' | 'login' | 'page';
const legacyEntrances = new Set(['/api/events', '/music/api/state', '/music/api/save']);
/** One minute bucket retains every attempt's count without storing credentials or bodies. */
export function recordBlockedVisit(db: DB, request: FastifyRequest, userId: string, kind: Kind, now: Date, groupDenied = false) {
  if (!panelAccess(db, userId).blocked && !groupDenied || db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(userId)) return;
  const stamp = now.toISOString(), route = request.routeOptions.url;
  // API route templates omit invitation/claim/device secrets in path parameters.
  // Shell routes have no API parameters; redact sensitive paths and omit all queries.
  const rawPath = request.url.split('?')[0]!;
  const pagePath = /^\/(?:activities|admin|music|me|people|inbox|account|settings|login)(?:\/|$)/.test(rawPath) || rawPath === '/'
    ? redactRequestURL(rawPath)?.replace(/\/(device-links|privacy\/receipts|reset|join)\/.*$/, '/$1/[redacted]') : '/[unknown]';
  const path = (route && !route.includes('*') ? route : legacyEntrances.has(rawPath) ? rawPath : kind === 'page' ? pagePath : '/[unknown]') ?? '/[unknown]';
  db.transaction(() => {
    db.prepare(`INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES(?,?,?,?,?,?,?,?,1)
      ON CONFLICT(user_id,minute,kind,method,path,address) DO UPDATE SET last_at=excluded.last_at,count=min(panel_blocked_visits.count+1,1000000000)`)
      .run(userId, stamp.slice(0, 16), kind, request.method.slice(0, 16), path.slice(0, 256), clientAddress(request).slice(0, 64), stamp, stamp);
  }).immediate();
}
export function registerBlockedVisits(app: FastifyInstance, db: DB, security: Security, now: () => Date) {
  const recorded = new WeakSet<FastifyRequest>();
  function record(request: FastifyRequest, userId: string, kind: Kind) {
    const access = security.groupAccess(userId,request), groupDenied = access?.mode === 'enforce' && !access.allowed;
    if (recorded.has(request) || !panelAccess(db,userId).blocked && !groupDenied) return;
    recordBlockedVisit(db, request, userId, kind, now(), groupDenied);
    recorded.add(request);
  }
  app.addHook('onRequest', async request => {
    const path = request.url.split('?')[0]!;
    if (path === '/api/v2/auth/logout') return;
    const api = path.startsWith('/api/') || /^\/music\/api(?:\/|$)/.test(path) || path.startsWith('/auth/');
    const page = request.method === 'GET' && (request.headers['sec-fetch-dest'] === 'document' || request.headers.accept?.includes('text/html'));
    if (!api && !page) return;
    const device = security.read(request);
    if (device?.kind === 'member' && (path === '/api/v2/session' || !api || panelAccess(db,device.id).blocked)) record(request, device.id, path === '/api/v2/session' ? 'status' : api ? 'denied' : 'page');
  });
  // The viewer can become blocked after onRequest while an asynchronous lookup runs.
  app.addHook('onSend', async (request, reply, payload) => {
    const path = request.url.split('?')[0]!;
    if (path === '/api/v2/auth/logout' || !path.startsWith('/api/') && !/^\/music\/api(?:\/|$)/.test(path) && !path.startsWith('/auth/')) return payload;
    const device = security.read(request);
    if (device?.kind === 'member' && (path === '/api/v2/session' || reply.statusCode >= 400 || panelAccess(db,device.id).blocked)) record(request, device.id, path === '/api/v2/session' ? 'status' : 'denied');
    return payload;
  });
  // A fresh QQ login rotates the cookie; the incoming request still has its visitor identity.
  return (request: FastifyRequest, userId: string) => record(request, userId, 'login');
}
