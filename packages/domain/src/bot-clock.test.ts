import { describe, expect, it } from 'vitest';
import { botLocalDate, botLocalTime } from './bot-clock';

describe('bot card weekdays', () => {
  it('labels all seven weekdays and validates calendar dates without rolling them over', () => {
    for (const [offset, weekday] of [...'一二三四五六日'].entries()) {
      const day = '2026-12-' + String(7 + offset).padStart(2, '0');
      expect(botLocalDate(day)).toBe(day + ' 星期' + weekday);
    }
    expect(botLocalDate('2028-02-29')).toBe('2028-02-29 星期二');
    expect(botLocalDate('0001-01-01')).toBe('0001-01-01 星期一');
    for (const value of ['0000-01-01', '2026-02-29', '2026-02-30', '2026-13-01', '2026-12-00', '2026-12-07 星期一', '待投票确定', '']) {
      expect(botLocalDate(value)).toBe(value);
    }
  });

  it('uses the displayed date in the activity timezone across midnight and year boundaries', () => {
    expect(botLocalTime('2026-12-06T16:30:00Z', 'Asia/Taipei')).toBe('2026-12-07 星期一 00:30');
    expect(botLocalTime('2026-12-07T01:30:00Z', 'America/New_York')).toBe('2026-12-06 星期日 20:30');
    expect(botLocalTime('2026-12-31T16:30:00Z', 'Asia/Tokyo')).toBe('2027-01-01 星期五 01:30');
    expect(botLocalTime('2026-12-07T00:30:00+08:00', 'UTC')).toBe('2026-12-06 星期日 16:30');
    expect(botLocalTime('2026-12-07T19:00:00', 'Asia/Taipei')).toBe('2026-12-07 星期一 19:00');
    expect(botLocalTime('2026-12-07T19:00:00', 'America/New_York')).toBe('2026-12-07 星期一 19:00');
  });

  it('preserves naive DST gaps, invalid-value fallbacks and the old format for frozen comparisons', () => {
    expect(botLocalTime('2026-03-08T02:30:00', 'America/New_York')).toBe('2026-03-08 星期日 02:30');
    expect(botLocalTime('2026-11-01T01:30:00', 'America/New_York')).toBe('2026-11-01 星期日 01:30');
    expect(botLocalTime('2026-12-06T16:30:00Z', 'invalid zone')).toBe('2026-12-06 星期日 16:30');
    expect(botLocalTime(null)).toBe('未设定');
    expect(botLocalTime('invalid time')).toBe('invalid time');
    expect(botLocalTime('2026-12-07T19:00:00', 'Asia/Taipei', false)).toBe('2026-12-07 19:00');
  });
});
