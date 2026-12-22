import type { AnimeCatalog, AnimePreference } from '@qgroup/contracts';
import type { z } from 'zod';

type Entry = z.infer<typeof AnimeCatalog>['entries'][number];
type Preference = z.infer<typeof AnimePreference>;
export const animeStatuses = [
  ['unknown', '未標記'], ['planned', '想看'], ['watching', '正在看'],
  ['completed', '看過'], ['paused', '擱置'], ['dropped', '棄番'],
] as const;
export const animeSortOptions = [
  ['year-new', '年份：新到舊'], ['year-old', '年份：舊到新'],
  ['recent', '最近加入'], ['viewers', '觀看人數：多到少'],
] as const;
export type AnimeSort = typeof animeSortOptions[number][0];

export function myAnimeEntries(entries: readonly Entry[], preferences: readonly Preference[], status: string) {
  const mine = new Map(preferences.map(value => [value.entryId, value]));
  return entries.flatMap(entry => {
    const preference = mine.get(entry.id);
    if (!preference || preference.status === 'unknown' && preference.liking === 0 && preference.progress === null ||
        status !== 'all' && preference.status !== status) return [];
    return [{ ...entry, preference, name: entry.title,
      aliases: [entry.originalTitle, ...entry.aliases].filter(Boolean),
      popularity: entry.viewerCount, created: Date.parse(entry.createdAt) || 0 }];
  });
}

export function compareAnimeEntries(sort: AnimeSort) {
  return (a: Entry, b: Entry) => {
    const recent = b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
    if (sort === 'viewers') return (b.viewerCount ?? -1) - (a.viewerCount ?? -1) || recent;
    if (sort === 'year-new' || sort === 'year-old') {
      if (!a.airDate || !b.airDate) return a.airDate ? -1 : b.airDate ? 1 : recent;
      return (sort === 'year-new' ? b.airDate.localeCompare(a.airDate) : a.airDate.localeCompare(b.airDate)) || recent;
    }
    return recent;
  };
}
