import {expect,it} from 'vitest';
import {clearAnimeOperation,stageAnimeOperation} from './anime-operation';
import {blankAnimeDraft} from './anime-record';
const pending={path:'mine' as const,key:'4d2c6b5a-1aab-49bb-9234-75b509b7f111',input:{command:'watch' as const,entryId:'a_123',status:'watching' as const,liking:1,progress:3,revision:2}};
it('clears the exact saved progress while preserving newer drafts and metadata',()=>{
 const value={...blankAnimeDraft(),progress:{entryId:'a_123',value:'3',revision:2},pending};
 expect(clearAnimeOperation(value,pending,3).progress).toBeUndefined();
 const changed={...value,progress:{...value.progress,value:'4'}};
 expect(clearAnimeOperation(changed,pending,3)).toMatchObject({progress:{value:'4',revision:3},mode:'none'});
 expect(clearAnimeOperation(changed,pending,3).pending).toBeUndefined();
 expect(clearAnimeOperation({...value,progress:{entryId:'other',value:'3',revision:2}},pending,3).progress?.entryId).toBe('other');
});

it('rebases a new explicit progress save after a revision conflict',()=>{
 const value={...blankAnimeDraft(),progress:{entryId:'a_123',value:'3',revision:1}};
 const staged=stageAnimeOperation(value,pending);
 expect(staged.progress?.revision).toBe(2);expect(clearAnimeOperation(staged,pending,3).progress).toBeUndefined();
 expect(stageAnimeOperation({...value,progress:{...value.progress,value:'4'}},pending).progress?.revision).toBe(1);
});
