import { describe, expect, it } from 'vitest';
import { clockValue, minuteText, monthDays, moveDay, periodOf, validDay } from './beta-datetime';

describe('Beta wall calendar',()=>{
  it('keeps leap days and clamps the cursor across unequal months',()=>{
    expect(monthDays('2028-02-29')).toMatchObject({gap:2});
    expect(monthDays('2028-02-29').days).toHaveLength(29);
    expect(moveDay('2028-03-31',0,-1)).toBe('2028-02-29');
    expect(moveDay('2099-12-31',1)).toBe('2100-01-01');
    expect(moveDay('9999-12-31',1)).toBe('9999-12-31');
  });
  it('rejects invalid and incomplete calendar entries',()=>{
    expect(validDay('2100-02-29')).toBe(false);
    expect(validDay('2028-02-29')).toBe(true);
    expect(validDay('2028-02-3')).toBe(false);
  });
  it('edits hours and minutes and leaves the underlying saved timestamp intact',()=>{
    expect(clockValue(['0','7'])).toBe('00:07');
    expect(minuteText('2100-01-01T00:07:19')).toBe('2100-01-01T00:07');
    expect(minuteText('09:22:49')).toBe('09:22');
    expect(minuteText('09:22')).toBe('09:22');
    for(const invalid of [['24','00'],['23','60'],['','0']])expect(clockValue(invalid)).toBeNull();
  });
  it('covers all 24 hours and keeps 06:59 within the early-session rule',()=>{
    expect([0,6,7,11,12,17,18,23].map(periodOf)).toEqual([0,0,1,1,2,2,3,3]);
  });
});
