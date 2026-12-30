import { expect,test } from 'vitest';
import { extensionWindow } from './beta-extension';
import { ActivityArrangements,ActivityArrangementInput,SaveActivityDraft } from '@qgroup/contracts';

test('extend from scheduled end or the current minute, across midnight',()=>{
  const window=(at:string)=>extensionWindow('2026-12-22T20:00','Asia/Shanghai','3',Date.parse(at))!;
  const live=window('2026-12-22T12:30Z'),late=window('2026-12-22T15:53:26Z');
  expect(live.base).toBe(180);
  expect(live.local(live.base+30)).toBe('2026-12-22 23:30');
  expect(late.local(late.base+30)).toBe('2026-12-23 00:24');
  expect(window('2026-12-23T12:00Z').remaining).toBe(0);
});
test('minute precision on saved arrangements, keeping new activity and duration limits',()=>{
  const v={title:'K',category:'约K',location:'A',startsAt:'2026-12-22T20:00:00+08:00',deadline:'2026-12-22T23:00:00+08:00',capacity:6,durationHours:3.5};
  expect(ActivityArrangementInput.safeParse(v).success).toBe(false);
  expect(ActivityArrangements.shape.values.parse(v).durationHours).toBe(3.5);
  for(const m of [210,234,1439,1440])expect(SaveActivityDraft.safeParse({revision:2,values:{...v,durationHours:m/60}}).success).toBe(true);
  for(const h of [0.5,1.0001,24.5])expect(SaveActivityDraft.safeParse({revision:2,values:{...v,durationHours:h}}).success).toBe(false);
});
