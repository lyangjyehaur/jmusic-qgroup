import {expect,it,vi,beforeEach} from 'vitest';
import {createGroupClient} from './group-client';
import type {PageBinding} from './page-binding';
import {groupDraftKey} from './group-draft-key';
import {isLegacyGroupOriginalKey,originalGroupDrafts,readOriginalGroupDrafts,preserveOriginalGroupDraft} from './group-legacy-originals';
import {listDurableDrafts,listDurableVersions,deviceDraftEpoch,openDraft,adoptLegacyDraft,adoptLegacyDraftVersion} from './draft-store';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
vi.mock('./draft-store',()=>({listDurableDrafts:vi.fn(),listDurableVersions:vi.fn(),deviceDraftEpoch:vi.fn(),openDraft:vi.fn(),adoptLegacyDraft:vi.fn(),adoptLegacyDraftVersion:vi.fn()}));
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),member='b'.repeat(64),uuid='11111111-1111-4111-8111-111111111111',token='t'.repeat(32),key='qgroup:rebuild:activity-draft:access:v1:'+scope+':event:'+token;
const source={namespace:'rebuild_v2' as const,groupId:a,sourceId:'original',sourceDigest:'d'.repeat(64),scope:member};
const raw=' { "key":"'+uuid+'", "input":{"revision":7,"confirm":true} } ';
function page(groupId=a,authorityScope=member):PageBinding{
 const client=createGroupClient({groupId,account:{scope},authorityScope});return {client,http:{requestContract:vi.fn().mockResolvedValue(source)} as unknown as PageBinding['http'],assertCurrent:vi.fn()};
}
beforeEach(()=>{
 vi.clearAllMocks();vi.mocked(deviceDraftEpoch).mockResolvedValue(0);vi.mocked(listDurableDrafts).mockResolvedValue([]);vi.mocked(listDurableVersions).mockResolvedValue([]);
 vi.stubGlobal('sessionStorage',{length:0,key:vi.fn(),getItem:vi.fn()});
});
it('finds the exact original UUID without using a token page, and excludes account forms and secrets',()=>{
 const row=originalGroupDrafts(source,scope,[{id:'original',key,raw}],[])[0]!;
 expect(row.input).toMatchObject({requestKey:uuid,path:'/api/v2/activities/event/access/'+token+'/accept',data:{revision:7,confirm:true}});
 expect(JSON.parse(row.wrapped).raw).toBe(raw);expect(row.label).not.toContain(token);
 for(const suffix of ['music:claim:v1:'+scope,'personal-songs:v1:'+scope,'account-profile:v1:'+scope,'privacy-consent:v1:'+scope,'admin-music-pin:v1:'+scope+':'+member+':profile','activity-draft:access:v1:'+'f'.repeat(64)+':event:'+token])expect(isLegacyGroupOriginalKey('qgroup:rebuild:'+suffix,scope)).toBe(false);
 expect(isLegacyGroupOriginalKey(groupDraftKey(key,scope,a),scope)).toBe(false);
});
it('does not relist already adopted or confirmed bytes, but retains different input and provenance',()=>{
 const row=originalGroupDrafts(source,scope,[{id:'original',key,raw}],[])[0]!,record={key:groupDraftKey(key,scope,a),raw:row.wrapped};
 expect(originalGroupDrafts(source,scope,[{id:'original',key,raw},{id:'duplicate',key,raw}],[])).toHaveLength(1);
 expect(originalGroupDrafts(source,scope,[{id:'original',key,raw}], [record])).toEqual([]);
 for(const other of [{...JSON.parse(row.wrapped),sourceId:'other'},{...JSON.parse(row.wrapped),raw:raw+' '}])expect(originalGroupDrafts(source,scope,[{id:'original',key,raw}],[{...record,raw:JSON.stringify(other)}])).toHaveLength(1);
 expect(originalGroupDrafts(source,scope,[{id:'original',key,raw}],[{key:groupDraftKey(key,scope,b),raw:row.wrapped}])).toHaveLength(1);
});
it('keeps damaged and unsupported originals downloadable, while omitting unsent forms and other UUIDs',()=>{
 const music='qgroup:rebuild:music:v1:'+scope,unsupported='qgroup:rebuild:activity-draft:claims:v1:'+scope+':event:manage';
 const rows=originalGroupDrafts(source,scope,[{id:'damaged',key:music,raw:'{broken'},{id:'unsupported',key:unsupported,raw:JSON.stringify({pending:{key:uuid,kind:'pin',input:{}}})},{id:'unsent',key:music,raw:'{"value":"unsent"}'}],[]);
 expect(rows).toHaveLength(2);expect(rows.every(row=>!row.input&&row.problem)).toBe(true);expect(rows[0]!.raw).toBe('{broken');
 expect(originalGroupDrafts(source,scope,[{id:'original',key,raw}],[],'22222222-2222-4222-8222-222222222222')).toEqual([]);
});
it('requires captured membership and the original source group before reading unscoped payloads',async()=>{
 const p=page();await expect(readOriginalGroupDrafts(p,null,[])).resolves.toEqual([]);expect(p.http.requestContract).not.toHaveBeenCalled();
 vi.mocked(p.http.requestContract).mockResolvedValue(null);await expect(readOriginalGroupDrafts(p,member,[])).resolves.toEqual([]);
 const other=page(b);vi.mocked(other.http.requestContract).mockResolvedValue(null);await expect(readOriginalGroupDrafts(other,member,[])).resolves.toEqual([]);
 expect(listDurableDrafts).not.toHaveBeenCalled();expect(listDurableVersions).not.toHaveBeenCalled();expect(sessionStorage.getItem).not.toHaveBeenCalled();
});
it('rejects a changed membership source and token authority, and fences logout during inventory',async()=>{
 const p=page();vi.mocked(p.http.requestContract).mockResolvedValue({...source,scope:'e'.repeat(64)});await expect(readOriginalGroupDrafts(p,member,[])).rejects.toThrow('資格');expect(listDurableDrafts).not.toHaveBeenCalled();
 const tokenPage=page(a,'e'.repeat(64));await expect(readOriginalGroupDrafts(tokenPage,member,[])).resolves.toEqual([]);expect(tokenPage.http.requestContract).not.toHaveBeenCalled();
 vi.mocked(p.http.requestContract).mockResolvedValue(source);vi.mocked(deviceDraftEpoch).mockResolvedValueOnce(0).mockResolvedValueOnce(1);await expect(readOriginalGroupDrafts(p,member,[])).rejects.toThrow('登出');
});
it('revalidates source at explicit adoption and rejects a changed source or active draft without a group write',async()=>{
 const p=page(),row=originalGroupDrafts(source,scope,[{id:'original',key,raw}],[])[0]!;
 vi.mocked(p.http.requestContract).mockResolvedValue({...source,sourceDigest:'e'.repeat(64)});await expect(preserveOriginalGroupDraft(row,p,member)).rejects.toThrow('來源');expect(openDraft).not.toHaveBeenCalled();
 vi.mocked(p.http.requestContract).mockResolvedValue(source);vi.mocked(openDraft).mockResolvedValue({handle:{} as never,raw:raw+' '});await expect(preserveOriginalGroupDraft(row,p,member)).rejects.toThrow('其他分頁');expect(adoptLegacyDraft).not.toHaveBeenCalled();
});
it('preserves a historical original without substituting the active input or a new command',async()=>{
 const p=page(),row=originalGroupDrafts(source,scope,[{id:'history',key,raw,versionId:'version'}],[])[0]!,handle={key,scope,revision:4,deviceEpoch:0,musicEpoch:0,adminEpoch:0,groupEpoch:0};
 vi.mocked(openDraft).mockResolvedValue({handle,raw:'another active input'});await preserveOriginalGroupDraft(row,p,member);
 expect(adoptLegacyDraft).not.toHaveBeenCalled();expect(adoptLegacyDraftVersion).toHaveBeenCalledWith(handle,'version',raw,groupDraftKey(key,scope,a),row.wrapped,p.assertCurrent);
 expect(p.http.requestContract).toHaveBeenCalledTimes(1);expect(p.http.requestContract).toHaveBeenCalledWith('GET /api/v2/me/legacy-browser/source',expect.anything());
});
