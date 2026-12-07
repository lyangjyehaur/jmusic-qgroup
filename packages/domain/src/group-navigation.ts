import { GroupId } from '@qgroup/contracts';

function localPath(path: string, api: boolean) {
  let decoded: string;
  try { decoded = decodeURIComponent(path.split(/[?#]/)[0]!); } catch { throw Error('Invalid local group path'); }
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(path) ||
    /[\\\u0000-\u0020\u007f]/.test(decoded) || decoded.startsWith('//') ||
    /(?:^|\/)\.{1,2}(?:\/|$)/.test(decoded) || (api && path.includes('#')))
    throw Error('Invalid local group path');
  return path;
}
export function groupPagePath(groupId: string, path = '/') {
  return '/g/' + GroupId.parse(groupId) + localPath(path, false);
}
export function groupAPIPath(groupId: string, path: string) {
  return '/api/v2/groups/' + GroupId.parse(groupId) + localPath(path, true);
}
export function parseGroupPagePath(pathname: string) {
  const match = /^\/g\/(g_[a-f0-9]{32})(\/.*)?$/.exec(pathname);
  return match ? { groupId: match[1]!, path: match[2] ?? '/' } : null;
}
/** Preference is used only with a freshly authorized group list. */
export function chooseGroupPage(groups: readonly { id: string }[], preferredGroupId?: string) {
  const group = groups.length === 1 ? groups[0] : groups.find(group => group.id === preferredGroupId);
  return group ? groupPagePath(group.id, '/activities') : '/groups';
}

/** Shared identity, device and private libraries use account routes even from a group page. */
export function isSharedAccountPage(pathname:string){
 return /^\/(?:groups|login|auth\/confirm|privacy|contact|guide|me\/accounts|me\/devices(?:\/accept)?|me\/songs|me\/payment-codes|me\/privacy\/consent|account\/privacy)$/.test(pathname);
}
