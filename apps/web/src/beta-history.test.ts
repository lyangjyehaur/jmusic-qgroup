import { expect, test } from 'vitest';
import type { ActivityHistoryEntry } from '@qgroup/contracts';
import { historyDays, historySubject } from './beta-history';

function entry(id:string,createdAt:string):ActivityHistoryEntry {
  return {id,createdAt,version:1,actorName:'甲',action:'signup',reason:'',before:{},after:{}};
}

test('Taipei midnight separates consecutive days without sorting imported entries',()=>{
  const late=entry('1','2026-12-25T15:59:59Z'),early=entry('2','2026-12-25T16:00:00Z');
  const groups=historyDays([early,{...early,id:'3'},late,{...early,id:'4'},entry('5','unknown')]);
  expect(groups.map(group=>group.rows.map(row=>row.entry.id))).toEqual([['2','3'],['1'],['4'],['5']]);
  expect(groups[0]?.rows[0]?.clock).toBe('00:00');
  expect(groups[1]?.rows[0]?.timestamp).toContain('23:59:59');
  expect(groups[3]?.rows[0]?.timestamp).toBe('unknown');
});

test('summary uses only the visible target or participant change, never a roster or payment target',()=>{
  const update={...entry('1',''),after:{participants:[{nickname:'乙'}]}};
  expect(historySubject(update)).toBe('乙');
  expect(historySubject({...update,action:'withdraw',before:update.after,after:{}})).toBe('乙');
  expect(historySubject({...update,after:{people:[{name:'甲'}]}})).toBe('');
  expect(historySubject({...update,action:'finance_report',after:{target_name:'丙'}})).toBe('');
});
