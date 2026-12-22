import { expect, it } from 'vitest';
import { migrateGroupIsolation, openDatabase, provisionGroup } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { accountScope } from './security';
import { createGroupApplication } from './group-application';
import { LiveStore } from './live-store';

it('exposes live rooms only in the original namespace with current membership and original administrator authority',async()=>{
  const db=openDatabase(':memory:'),store=new LiveStore(),groupId='g_'+'a'.repeat(32);
  fixture(db);
  db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'synthetic')").run();
  migrateGroupIsolation(db,{sourceId:'original-live-test',groupId,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date());
  const other=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',new Date()).id;
  const deny=async()=>{throw Error('No external requests');};
  const {app}=createGroupApplication({db,origin:'https://test.example',pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,
    live:{store,provider:{snapshot:deny,connect:deny}}});
  const read=(url:string,actor:string)=>app.inject({url,headers:{cookie:'kanban_session=fixture-'+actor,'x-account-scope':accountScope(actor)}});
  try{
    expect((await read('/api/v2/session','alice')).json().liveEnabled).toBe(true);
    expect((await read('/api/v2/live','alice')).statusCode).toBe(200);
    expect((await read('/api/v2/admin/live-rooms','bob')).statusCode).toBe(200);
    expect((await read('/api/v2/admin/live-rooms','alice')).statusCode).toBeGreaterThanOrEqual(400);
    expect((await read('/api/v2/groups/'+other+'/live','bob')).statusCode).toBe(404);
    db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
    expect((await read('/api/v2/live','bob')).statusCode).toBe(404);
    expect((await read('/api/v2/admin/live-rooms','bob')).statusCode).toBeGreaterThanOrEqual(400);
  }finally{await app.close();store.close();db.close();}
});
