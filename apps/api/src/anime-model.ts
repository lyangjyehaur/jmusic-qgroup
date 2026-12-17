import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AnimeEntry, AnimeSongInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { hash } from './security';
import { withApiError } from './error-display';
import type { AnimeProvider } from './anime-provider';

export type EntryRow = { id: string; source_id: number | null; identity_key: string; title: string; original_title: string; aliases_json: string; air_date: string; format: string; episodes: number | null; summary: string; poster_url: string | null; creator_id: string | null; revision: number; created_at: string };
export const id = (prefix: string) => prefix + randomBytes(12).toString('hex');
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export const identity = (...parts: unknown[]) => hash(JSON.stringify(parts.map(value => typeof value === 'string' ? normalized(value) : value)));
export function entry(value: EntryRow): z.infer<typeof AnimeEntry> {
  return { id: value.id, sourceId: value.source_id, title: value.title, originalTitle: value.original_title, aliases: JSON.parse(value.aliases_json) as string[], airDate: value.air_date, format: value.format, episodes: value.episodes, summary: value.summary, posterUrl: value.poster_url, revision: value.revision, createdAt: value.created_at };
}
export function assertRevision(actual: number, expected: number) {
  if (actual !== expected) throw withApiError(new DomainError('ANIME_CHANGED', '資料已在其他頁面更新，請重新讀取後再修改。', 409));
}
export type ThemeData = Awaited<ReturnType<AnimeProvider['themes']>>;
export function checkThemeSource(value: EntryRow, sourceId: number | string) {
  if (value.source_id !== null && sourceId !== 'bgm_' + value.source_id) throw withApiError(new DomainError('ANIME_SOURCE_BOUND', '歌曲必須來自這個番劇的公開資料，請重新讀取後再取得歌曲。', 409));
}
export function themeSourceUrl(themes: ThemeData, index: number) {
  const sourceId = themes.candidate.sourceId;
  const fallback = typeof sourceId === 'string' && sourceId.startsWith('bgm_') ? 'https://bgm.tv/subject/' + sourceId.slice(4) : (typeof sourceId === 'string' ? 'https://animethemes.moe/anime/' : 'https://myanimelist.net/anime/') + sourceId;
  return themes.sourceUrls?.[index] ?? fallback;
}
export function themeSelectionKey(themes: ThemeData, index: number) {
  return hash(JSON.stringify([themes.candidate.sourceId, AnimeSongInput.parse(themes.songs[index]), themeSourceUrl(themes, index)]));
}
