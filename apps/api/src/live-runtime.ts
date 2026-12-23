import { dirname, isAbsolute, join, resolve } from 'node:path';
import { LiveStore } from './live-store';
import { createBilibiliProvider } from './bilibili-provider';

export function createLiveRuntime(database: string, environment: NodeJS.ProcessEnv) {
  if (environment.REBUILD_LIVE_ENABLED === '0') return;
  const configured = environment.REBUILD_LIVE_DATABASE;
  if (configured && !isAbsolute(configured)) throw Error('Live database requires an absolute path');
  const path = resolve(configured ?? join(dirname(resolve(database)), 'live-monitor.sqlite3'));
  if (path === resolve(database)) throw Error('Live monitoring requires independent storage');
  const store = new LiveStore(path);
  return { store, provider: createBilibiliProvider({ cookie: environment.REBUILD_BILIBILI_COOKIE }), scheduling: true };
}
