import { expect, test } from 'vitest';
import { closedActivity, participationStage } from './beta-participation';

const upcoming={phase:'scheduled',startsAt:'2026-12-27T00:05:00+08:00',timezone:'Asia/Taipei',archived:false,estimatedOver:false};
test('preparation uses the local day at the venue, even for early starts',()=>{
  expect(participationStage(upcoming,Date.parse('2026-12-25T15:59Z'))).toBe('later');
  expect(participationStage(upcoming,Date.parse('2026-12-25T16:00Z'))).toBe('tomorrow');
  expect(participationStage(upcoming,Date.parse('2026-12-26T16:00Z'))).toBe('today');
  expect(participationStage({...upcoming,timezone:'Invalid'})).toBe('later');
});
test('lifecycle and estimated end override the calendar hint',()=>{
  expect(participationStage({...upcoming,phase:'ongoing'})).toBe('live');
  expect(participationStage({...upcoming,estimatedOver:true})).toBe('elapsed');
  expect(participationStage({...upcoming,estimatedOver:true,phase:'ended'})).toBe('ended');
  expect(participationStage({...upcoming,archived:true,phase:'cancelled'})).toBe('cancelled');
});

test('history labels reflect actual completion and formation, including imports',()=>{
  const active={...upcoming,minimumParticipants:3,confirmed:3,capacity:5,registrationOpen:false};
  const late={...active,estimatedOver:true};
  expect(closedActivity(active)).toBeNull();
  expect(closedActivity(late)?.title).toBe('已過預定結束時間');
  expect(closedActivity({...late,phase:'ended'})?.badge).toBe('已結束');
  expect(closedActivity({...late,archived:true})?.badge).toBe('已歸檔');
  expect(closedActivity({...late,phase:'cancelled'})?.badge).toBe('已取消');
  expect(closedActivity({...late,confirmed:1})?.badge).toBe('未成團');
  expect(closedActivity({...late,confirmed:1,actualStartedAt:active.startsAt})?.badge).toBe('已超時');
});
