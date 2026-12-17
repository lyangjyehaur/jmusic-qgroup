import {GroupId} from '@qgroup/contracts';
const prefix='qgroup:rebuild:',groupPrefix=prefix+'group:';
/** Group storage wraps the existing reviewed key. Legacy bytes remain under
 * their original key until an explicit source resolver migrates them. */
export function draftKeyIdentity(key:string):{key:string;groupId?:string} {
  if(!key.startsWith(groupPrefix))return {key};
  const end=key.indexOf(':',groupPrefix.length);
  if(end<0)throw Error('不支援的群原稿範圍');
  const groupId=GroupId.parse(key.slice(groupPrefix.length,end));
  const original=prefix+key.slice(end+1);
  if(original.startsWith(groupPrefix)||original===prefix)throw Error('不支援的群原稿範圍');
  return {key:original,groupId};
}
export function groupDraftKey(key:string,scope:string,groupId:string) {
  const id=GroupId.parse(groupId),identity=draftKeyIdentity(key);
  if(!/^[a-f0-9]{64}$/.test(scope)||!identity.key.startsWith(prefix)||
    !(identity.key.endsWith(':'+scope)||identity.key.includes(':'+scope+':')))throw Error('原稿帳號不符');
  if(identity.groupId&&identity.groupId!==id)throw Error('原稿群組不符');
  return groupPrefix+id+':'+identity.key.slice(prefix.length);
}
