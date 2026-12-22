import type {FastifyInstance} from 'fastify';
import type {Security} from './security';
import type {AdminSecurity} from './admin-security';
import type {LiveStore} from './live-store';
import type {LiveProvider} from './bilibili-provider';
import {LiveMonitor} from './live-monitor';
import {registerLive} from './live';

export interface LiveOptions {
  store:LiveStore;
  provider:LiveProvider;
  scheduling?:boolean;
  coverFetcher?:typeof fetch;
  now?:()=>Date;
}

// The caller owns the independent store. A preview may use an existing monitor.
export function attachLive(app:FastifyInstance,live:LiveOptions,security:Security,admin:AdminSecurity,clock:()=>Date) {
  const now=live.now??clock;
  if(live.scheduling){
    const monitor=new LiveMonitor(live.store,live.provider,()=>now().getTime());
    app.addHook('onReady',async()=>{monitor.start();});
    app.addHook('onClose',async()=>{monitor.stop();});
  }
  registerLive(app,live.store,live.provider,security,admin,now,live.coverFetcher);
}
