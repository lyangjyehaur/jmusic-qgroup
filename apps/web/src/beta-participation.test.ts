import { expect, test } from 'vitest';
import { participationStage } from './beta-participation';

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
