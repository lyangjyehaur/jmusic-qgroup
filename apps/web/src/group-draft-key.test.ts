import {expect,it} from 'vitest';
import {draftKeyIdentity,groupDraftKey} from './group-draft-key';
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),legacy='qgroup:rebuild:music:v1:'+scope;
it('wraps reviewed keys without changing account identity or legacy bytes',()=>{
 const key=groupDraftKey(legacy,scope,a);
 expect(key).not.toBe(groupDraftKey(legacy,scope,b));
 expect(draftKeyIdentity(key)).toEqual({key:legacy,groupId:a});
 expect(draftKeyIdentity(legacy)).toEqual({key:legacy});
 expect(groupDraftKey(key,scope,a)).toBe(key);
});
it('rejects changing a recorded group, account or malformed nested namespace',()=>{
 const key=groupDraftKey(legacy,scope,a);
 expect(()=>groupDraftKey(key,scope,b)).toThrow('原稿群組不符');
 expect(()=>groupDraftKey(legacy,'b'.repeat(64),a)).toThrow('原稿帳號不符');
 for(const value of ['qgroup:rebuild:group:invalid:music:v1:'+scope,'qgroup:rebuild:group:'+a+':group:'+b+':music:v1:'+scope,'qgroup:rebuild:group:'+a])expect(()=>draftKeyIdentity(value)).toThrow();
});
