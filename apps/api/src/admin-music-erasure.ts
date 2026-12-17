import {assertOfflineLegacyImage} from './offline-legacy-image';
import { MusicProfilePath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import {assertDatabaseUsable,type DB} from '@qgroup/database';
import { EmptyHttpQuery, AdminMusicErasureInput,AdminMusicErasurePreview,AdminMusicErasureResult,ErasureProof } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import type { PrivacyService,ErasureReceiptReader } from './privacy';
import { adminMusicProfile,inspectOfflineAdminMusicProfile } from "./admin-music";
import { hash } from './security';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalMusicErasureScope} from './group-original-privacy';

export function musicErasureScope(db:DB,id?:string){
  assertDatabaseUsable(db);return readMusicErasureScope(db,id,adminMusicProfile);
}
export function inspectOfflineMusicErasureScope(db:DB,id?:string){
  assertOfflineLegacyImage(db);return readMusicErasureScope(db,id,inspectOfflineAdminMusicProfile);
}
function readMusicErasureScope(db:DB,id:string|undefined,profileReader:typeof adminMusicProfile){
  const profile=id?profileReader(db,id,true):null;
  const profiles=db.prepare('SELECT id,user_id AS userId FROM music_profiles WHERE erased_at IS NULL'+(id?' AND id=?':'')+' ORDER BY id').all(...id?[id]:[]) as {id:string;userId:string|null}[];
  const entries=id?[]:(db.prepare('SELECT id FROM music_entries ORDER BY id').all() as {id:string}[]).map(row=>row.id);
  // Bind review to every affected record, including PIN, identity proofs and draft revisions.
  const tables=['music_profiles','music_legacy_profiles','music_profile_fields','music_profile_contacts','music_selections','music_entry_details','music_entry_creations','music_claim_intents','music_legacy_identity','music_shouts','music_shout_authors','music_entries','music_documents'];
  const mappings=id?[]:db.prepare("SELECT * FROM migration_map WHERE source='music' AND entity_type IN ('shouts','shoutHistory','trend') ORDER BY rowid").all();
  const revision=hash(JSON.stringify([id??null,...tables.map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()),...(id?[]:[mappings])]));
  const count=(table:string)=> (db.prepare('SELECT count(*) n FROM '+table+(id?' WHERE profile_id=?':'')).get(...id?[id]:[]) as {n:number}).n;
  const shouts=(db.prepare('SELECT count(*) n FROM music_shouts'+(id?' WHERE profile_id=?':'')).get(...id?[id]:[]) as {n:number}).n;
  const historyRecords=id?0:(db.prepare("SELECT (SELECT count(*) FROM music_documents WHERE kind IN ('shouts','shoutHistory','trend','trend_sample'))+(SELECT count(*) FROM music_shout_authors) n").get() as {n:number}).n;
  const preview=AdminMusicErasurePreview.parse({command:id?'delete_profile':'reset_music',revision,profile:profile?{id:profile.id,name:profile.name,contactQQ:profile.contactQQ,ownerName:profile.owner?.nickname,ownerId:profile.owner?.id??null}:null,profiles:profiles.length,entries:id?(db.prepare("SELECT count(*) n FROM music_entry_details WHERE created_by=? OR created_by=?").get(id,profile!.legacyKey||id) as {n:number}).n:entries.length,selections:count('music_selections'),shouts,historyRecords});
  return{preview,profiles,entries};
}
export function registerAdminMusicErasurePreviews(app:FastifyInstance,db:DB,admin:AdminSecurity,original?:OriginalAdministrationBinding){
  if(!original)assertDatabaseUsable(db);
  for(const reset of [false,true]){
    const path=reset?'/api/v2/admin/music-reset':'/api/v2/admin/music/:id/erase';
    app.get(path,{exposeHeadRoute:false,...(original?{onRequest:original.onRequest}:{})},async request=>db.transaction(()=>{
      admin.authority(request);EmptyHttpQuery.parse(request.query);
      const id=reset?undefined:MusicProfilePath.parse(request.params).id;return (original?originalMusicErasureScope(db,original,request,id):musicErasureScope(db,id)).preview;
    })());
  }
}
export function registerAdminMusicErasure(app:FastifyInstance,db:DB,admin:AdminSecurity,now:()=>Date,privacy:PrivacyService){
  assertDatabaseUsable(db);registerAdminMusicErasurePreviews(app,db,admin);
  registerAdminMusicErasureSubmissions(app,db,admin,now,{submit:privacy.submit,guard:privacy.guard,receipt:(_request,id,secret)=>privacy.receipt(id,secret)});
  registerAdminMusicErasureReceipt(app,admin,(_request,id,secret)=>privacy.receipt(id,secret));
}
export function registerAdminMusicErasureSubmissions(app:FastifyInstance,db:DB,admin:AdminSecurity,now:()=>Date,privacy:Pick<PrivacyService,'submit'|'guard'> & {receipt:ErasureReceiptReader},original?:OriginalAdministrationBinding){
  for(const reset of [false,true]){
    const path=reset?'/api/v2/admin/music-reset':'/api/v2/admin/music/:id/erase';
    app.post(path,{config:{rateLimit:{max:6,timeWindow:'1 minute'}},...(original?{onRequest:original.onRequest}:{})},async request=>{
      const input=AdminMusicErasureInput.parse(request.body);
      db.transaction(()=>{
        const access=admin.authority(request,true),id=reset?undefined:MusicProfilePath.parse(request.params).id;
        if(input.confirm!==(reset?'RESET':'DELETE'))throw withApiError(new DomainError('ERASURE_CONFIRM','請輸入正確的刪除確認字詞'));
        const signature=hash('v2:admin-music-erasure:'+access.actorRef+':'+(id??'reset')+':'+JSON.stringify(input));
        const prior=db.prepare('SELECT signature FROM privacy_receipts WHERE request_id=?').get(input.requestId) as {signature:string}|undefined;
        if(prior){if(prior.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return;}
        const scope=original?originalMusicErasureScope(db,original,request,id):musicErasureScope(db,id);
        if(scope.preview.revision!==input.revision)throw withApiError(new DomainError('MUSIC_ERASURE_CHANGED','成分、詞庫或相關資料已有變更，請重新核對刪除範圍',409));
        if(!scope.profiles.length&&!scope.entries.length&&!scope.preview.shouts&&!scope.preview.historyRecords)throw withApiError(new DomainError('NO_MUSIC_DATA','目前沒有可重置的成分、詞條、找搭子或歷史紀錄',409));
        admin.preserve(request);
        privacy.submit({version:2,kind:'admin_music',command:reset?'reset_music':'delete_profile',actorRef:access.actorRef,profiles:scope.profiles,entries:scope.entries,requestId:input.requestId,secretHash:hash(input.secret),signature,createdAt:now().toISOString()});
      }).immediate();
      privacy.guard();return AdminMusicErasureResult.parse(privacy.receipt(request,input.requestId,input.secret));
    });
  }
}
export function registerAdminMusicErasureReceipt(app:FastifyInstance,admin:AdminSecurity,receipt:ErasureReceiptReader,original?:OriginalAdministrationBinding){
  app.post('/api/v2/admin/music-erasure/receipt',original?{onRequest:original.onRequest}:{},async request=>{
    admin.authority(request,true);const input=ErasureProof.parse(request.body);
    const result=receipt(request,input.requestId,input.secret);
    if(result.target!=='admin_music')throw withApiError(new DomainError('RECEIPT_NOT_FOUND','尚未找到此管理操作的結果',404));
    return AdminMusicErasureResult.parse(result);
  });
}
