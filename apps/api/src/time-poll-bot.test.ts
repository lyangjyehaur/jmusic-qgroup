import { describe, expect, it } from 'vitest';
import { defaultBotPolicy } from '@qgroup/domain';
import { composeTimePollBotMessage } from './time-poll-bot';

const poll = {
  id: 'weekday-poll', title: '候选日期', timezone: 'Asia/Taipei', time_mode: 'date',
  duration_hours: 3, location: '待定', deadline: '2026-12-06T15:59:00Z', description: '', fee_policy: '',
} as const;

describe('time poll card weekdays', () => {
  it('deduplicates days in the poll timezone and labels both date-only and timed candidates', () => {
    const candidates = [{ starts_at: '2026-12-06T16:00:00Z' }, { starts_at: '2026-12-07T11:00:00Z' }, { starts_at: '2026-12-08T16:00:00Z' }];
    for (const time_mode of ['date', 'exact'] as const) {
      const result = composeTimePollBotMessage({ ...poll, time_mode }, candidates, defaultBotPolicy());
      for (const body of [result.text, result.markdown]) {
        expect(body).toContain('2026-12-07 星期一、2026-12-09 星期三');
        expect(body).toContain('2026-12-06 星期日 23:59');
      }
      expect(result.context.deadline).toBe('2026-12-06 星期日 23:59');
      expect(result.context.starts_at).toBe('待投票确定');
    }
  });

  it('labels both endpoints of a long non-contiguous range without listing every date', () => {
    const candidates = [7, 9, 11, 13, 15, 17].map(day => ({ starts_at: '2026-12-' + String(day).padStart(2, '0') + 'T19:00:00+08:00' }));
    const result = composeTimePollBotMessage(poll, candidates, defaultBotPolicy());
    for (const body of [result.text, result.markdown]) {
      expect(body).toContain('2026-12-07 星期一 至 2026-12-17 星期四（日期可不连续）');
      expect(body).not.toContain('2026-12-09');
    }
  });
});
