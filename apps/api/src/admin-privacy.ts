import { Identifier128Path } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { z } from 'zod';
import { OffsetQuery, SavePrivacyReview } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import { sharedRecords } from './privacy';
import { hash } from './security';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalPrivacyEntry,originalPrivacyRequests,originalPrivacyReviewStatus,storeOriginalPrivacyReview} from './group-original-privacy';

export type PrivacyRequestRow = { id: string; user_id: string; status: string; created_at: string; updated_at: string; note: string };
type Row=PrivacyRequestRow;

function entry(db: DB, id: string) {
  const row = db.prepare('SELECT * FROM privacy_requests WHERE id=?').get(id) as Row | undefined;
  if (!row) throw withApiError(new DomainError('PRIVACY_REQUEST_NOT_FOUND', '刪除申請不存在', 404));
  return project(db, row);
}
function project(db: DB, row: Row) {
  const shared = sharedRecords(db, row.user_id);
  return { id: row.id, userId: row.user_id, status: Object.keys(shared).length ? 'shared_review' : row.status,
    createdAt: row.created_at, updatedAt: row.updated_at, note: row.note, sharedRecords: shared,
    // Includes live shared-record counts, so a review cannot confirm an obsolete assessment.
    revision: hash('v2:privacy-review:' + JSON.stringify([row, shared])) };
}
export function registerAdminPrivacy(app: FastifyInstance, db: DB, admin: AdminSecurity, now: () => Date,original?:OriginalAdministrationBinding) {
  const bound=original?{onRequest:original.onRequest}:{};
  const read=(request:import('fastify').FastifyRequest,id:string)=>original?originalPrivacyEntry(db,original,request,id):entry(db,id);
  app.get('/api/v2/admin/privacy',bound, async request => {
    admin.authority(request);
    const { offset } = OffsetQuery.parse(request.query);
    if(original)return originalPrivacyRequests(db,original,request,offset);
    const total = (db.prepare('SELECT count(*) n FROM privacy_requests').get() as { n: number }).n;
    const rows = db.prepare('SELECT * FROM privacy_requests ORDER BY created_at DESC,id LIMIT 20 OFFSET ?').all(offset) as Row[];
    return { requests: rows.map(row => project(db, row)), total, offset, limit: 20 };
  });
  app.get('/api/v2/admin/privacy/:id',bound, async request => { admin.authority(request); return read(request, Identifier128Path.parse(request.params).id); });
  app.post('/api/v2/admin/privacy/:id/review',bound, async request => {
    const input = SavePrivacyReview.parse(request.body);
    return db.transaction(() => {
      const access = admin.authority(request, true); const id = Identifier128Path.parse(request.params).id;
      const key = z.string().uuid().parse(request.headers['idempotency-key']);
      const signature = hash('v2:privacy-review:' + id + ':' + JSON.stringify(input));
      const receipt = db.prepare('SELECT signature FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope, key) as { signature: string } | undefined;
      if (receipt) {
        if (receipt.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於其他內容', 409));
        return { ok: true };
      }
      const current = read(request, id);
      if (current.revision !== input.revision) throw withApiError(new DomainError('PRIVACY_REVIEW_CHANGED', '申請或共享紀錄已變更，請核對目前資料', 409));
      admin.preserve(request);
      // No client-supplied status or completion checkbox can override real retained data.
      const status = original?originalPrivacyReviewStatus(db,original,request,id):Object.keys(current.sharedRecords).length ? 'shared_review' : 'completed';
      const stamp=now().toISOString();
      if(!original||!storeOriginalPrivacyReview(db,original,request,id,input.note,status,stamp,access.receiptScope,key,signature))
        db.prepare('UPDATE privacy_requests SET note=?,status=?,updated_at=? WHERE id=?').run(input.note, status, stamp, id);
      db.prepare('INSERT INTO auth_requests VALUES(?,?,?,?,?)').run(access.receiptScope, key, signature, '{"ok":true}', now().toISOString());
      return { ok: true };
    }).immediate();
  });
}
