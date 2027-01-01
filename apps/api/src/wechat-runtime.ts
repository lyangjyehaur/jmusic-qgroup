import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { wechatProvider, type WechatProvider } from './wechat-provider';

/** A retained signing key lets a confirmed WeChat request survive process restarts. */
export function wechatRuntime(environment: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): { wechat?: WechatProvider; wechatSigningSecret?: string } {
  const wechat = wechatProvider(environment, fetcher);
  const path = environment.REBUILD_WECHAT_SESSION_SECRET_FILE;
  if (!wechat && !path) return {};
  if (!path) {
    if (environment.NODE_ENV === 'production') throw Error('WeChat production login requires a retained private session signing key');
    return { wechat };
  }
  let fd: number | undefined;
  try {
    if (!isAbsolute(path)) throw Error();
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077) || info.size > 128) throw Error();
    const wechatSigningSecret = readFileSync(fd, 'utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(wechatSigningSecret)) throw Error();
    return { wechat, wechatSigningSecret };
  } catch {
    throw Error('Invalid private WeChat session signing key file');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
