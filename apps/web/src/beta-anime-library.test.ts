import { expect, it } from 'vitest';
import { AnimeCatalog, AnimePreference } from '@qgroup/contracts';
import { compareAnimeEntries, myAnimeEntries } from './beta-anime-library';

const entries = AnimeCatalog.parse({ entries: [
  { id: 'new', title: '新番', originalTitle: 'New Anime', aliases: ['新番別名'], sourceId: null, airDate: '2024-01-01', format: 'TV', episodes: 12, summary: '', posterUrl: null, revision: 0, createdAt: '2024-02-01', viewerCount: 0 },
  { id: 'old', title: '舊番', originalTitle: '', aliases: [], sourceId: null, airDate: '2000-01-01', format: 'TV', episodes: null, summary: '', posterUrl: null, revision: 0, createdAt: '2024-01-01', viewerCount: 3 },
  { id: 'undated', title: '未定', originalTitle: '', aliases: [], sourceId: null, airDate: '', format: '', episodes: null, summary: '', posterUrl: null, revision: 0, createdAt: '2025-01-01', viewerCount: null },
] }).entries;
const preference = (entryId: string, patch = {}) => AnimePreference.parse({ entryId, status: 'unknown', liking: 0, progress: null, revision: 0, ...patch });

it('includes status, liking and zero progress records, but excludes cleared and absent catalog entries', () => {
  const mine = [preference('new', { status: 'watching' }), preference('old', { liking: 2 }), preference('undated', { progress: 0 }), preference('missing', { status: 'completed' })];
  expect(myAnimeEntries(entries, mine, 'all').map(entry => entry.id)).toEqual(['new', 'old', 'undated']);
  expect(myAnimeEntries(entries, mine, 'watching').map(entry => entry.id)).toEqual(['new']);
  expect(myAnimeEntries(entries, mine, 'unknown').map(entry => entry.id)).toEqual(['old', 'undated']);
  expect(myAnimeEntries(entries, [preference('new')], 'all')).toEqual([]);
  expect(myAnimeEntries(entries, mine, 'all')[0]).toMatchObject({ aliases: ['New Anime', '新番別名'] });
});

it('keeps undated entries last in both year directions and sorts recent and viewer counts deterministically', () => {
  const sorted = (sort: Parameters<typeof compareAnimeEntries>[0]) => [...entries].sort(compareAnimeEntries(sort)).map(entry => entry.id);
  expect(sorted('year-new')).toEqual(['new', 'old', 'undated']);
  expect(sorted('year-old')).toEqual(['old', 'new', 'undated']);
  expect(sorted('recent')).toEqual(['undated', 'new', 'old']);
  expect(sorted('viewers')).toEqual(['old', 'new', 'undated']);
});
