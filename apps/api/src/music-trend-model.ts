import {musicTimestamp} from './music-stats';
export const musicTrendInterval=1800,musicTrendKeep=48,musicTrendNativeKind='trend_sample';
export function musicTrendIntegerTime(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'string' && !/^[+-]?\p{Decimal_Number}(?:_?\p{Decimal_Number})*$/u.test(value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, ''))) return null;
  if (!['number', 'string', 'boolean'].includes(typeof value)) return null;
  const time = Math.trunc(musicTimestamp(value)); return Number.isSafeInteger(time) ? time : null;
}
