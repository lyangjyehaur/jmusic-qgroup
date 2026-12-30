import { expect, test } from 'vitest';
import { commonSplit } from './beta-settlement-split';

const people=['b','a','c'].map(id=>({id,share:'1'}));
const cost={kind:'expense',scope:'common',mode:'shares',amount:'0.05'} as const;
test('a remainder follows roster order and is rounded for each charge',()=>{
  const split=commonSplit(people,[cost,cost]);
  expect(split).toMatchObject({total:10,min:2,max:4});
  expect([...split!.byId]).toEqual([['b',4],['a',4],['c',2]]);
});
test('shares, refunds, exempt people and equal headcount use their own weights',()=>{
  const party=[{id:'a',share:'0.5'},{id:'b',share:'1'},{id:'c',share:'0'}];
  const split=commonSplit(party,[{...cost,amount:'12'},{...cost,kind:'refund',amount:'3'},{...cost,mode:'equal',amount:'0.06'}]);
  expect([...split!.byId.values()]).toEqual([302,602,2]);
});
test('no estimated price is shown for an incomplete or custom allocation',()=>{
  for(const item of [{...cost,amount:'1.'},{...cost,scope:'selected' as const},{...cost,mode:'fixed' as const},{...cost,kind:'discount' as const}]){
    expect(commonSplit(people,[item])).toBeNull();
  }
  expect(commonSplit([{id:'a',share:'0'}],[cost])).toBeNull();
  expect(commonSplit(people,[{...cost,amount:'0'}])?.max).toBe(0);
});
