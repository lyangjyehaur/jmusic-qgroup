import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f\u007f]/.test(value));
const revision = z.number().int().nonnegative();
export const AnimeSourceId = z.number().int().positive().max(2147483647);
export const AnimeThemeSourceId = z.union([AnimeSourceId, z.string().max(160).regex(/^[a-z][a-z0-9_]*$/)]);
export const AnimeStatus = z.enum(['unknown', 'planned', 'watching', 'completed', 'paused', 'dropped']);
export const AnimeSongLevel = z.enum(['unknown', 'yes', 'partial', 'no']);
export const AnimeRole = z.enum(['OP', 'ED', 'insert', 'character', 'image', 'soundtrack', 'other']);
export const AnimePoster = z.string().max(2048).regex(/^https:\/\/lain\.bgm\.tv\/(?:r\/\d+\/)?pic\/cover\/[a-zA-Z0-9_./-]+$/).refine(value => !value.split('/').some(part => part === '.' || part === '..')).nullable();
export const AnimePosterQuery = z.object({ source: AnimePoster.unwrap() }).strict();
export const AnimeMetadata = z.object({
  sourceId: AnimeSourceId.nullable(), title: text(240).min(1), originalTitle: text(240), aliases: z.array(text(240)).max(32),
  airDate: z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/), format: text(40), episodes: z.number().int().nonnegative().max(10000).nullable(),
  summary: z.string().max(6000), posterUrl: AnimePoster,
});
export const AnimeEntry = AnimeMetadata.extend({ id: z.string(), revision, createdAt: z.string() });
export const AnimeCatalog = z.object({ entries: z.array(AnimeEntry.extend({ viewerCount: z.number().int().nonnegative().nullable().default(null) })) });
export const AnimeSearchQuery = z.object({ term: text(100).min(1) }).strict();
export const AnimeSearch = z.object({ available: z.boolean(), entries: z.array(AnimeMetadata), message: z.string() });
export const AnimeRelated = z.object({ sourceId: AnimeSourceId, title: z.string(), relation: z.string() });
export const AnimeSong = z.object({ id: z.string(), title: text(240).min(1), artist: text(240), version: text(100), role: AnimeRole, sequence: z.number().int().min(1).max(10000), note: text(400), sourceUrl: z.string(), musicEntryId: z.string().nullable() });
export const AnimeDetail = z.object({ entry: AnimeEntry, canEdit: z.boolean(), songs: z.array(AnimeSong), related: z.array(AnimeRelated) });
export const AnimePreference = z.object({ entryId: z.string(), status: AnimeStatus, liking: z.number().int().min(0).max(3), progress: z.number().int().min(0).max(10000).nullable(), revision });
export const AnimeSkill = z.object({ songId: z.string(), level: AnimeSongLevel, revision });
export const MyAnime = z.object({ shared: z.boolean(), revision, preferences: z.array(AnimePreference), skills: z.array(AnimeSkill) });
const songFields = { title: text(240).min(1), artist: text(240), version: text(100), role: AnimeRole, sequence: z.number().int().min(1).max(10000), note: text(400) };
export const AnimeSongInput = z.object(songFields).strict();
export const AnimeCreate = z.discriminatedUnion('command', [
  z.object({ command: z.literal('import'), sourceId: AnimeSourceId, confirm: z.literal(true) }).strict(),
  z.object({ command: z.literal('manual'), title: text(240).min(1), originalTitle: text(240), aliases: z.array(text(240)).max(32), airDate: z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/), format: text(40), episodes: z.number().int().min(0).max(10000).nullable() }).strict(),
]);
export const AnimeEdit = z.discriminatedUnion('command', [
  z.object({ command: z.literal('source'), revision, sourceId: AnimeSourceId, confirm: z.literal(true) }).strict(),
  z.object({ command: z.literal('metadata'), revision, title: text(240).min(1), originalTitle: text(240), aliases: z.array(text(240)).max(32), airDate: z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/), format: text(40), episodes: z.number().int().min(0).max(10000).nullable() }).strict(),
  z.object({ command: z.literal('song'), revision, ...songFields }).strict(),
  z.object({ command: z.literal('remove-song'), revision, songId: z.string().min(1).max(80), role: AnimeRole, sequence: z.number().int().min(1).max(10000) }).strict(),
  z.object({ command: z.literal('themes'), revision, sourceId: AnimeThemeSourceId, selectedKeys: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(5000).default([]), confirm: z.literal(true) }).strict(),
  z.object({ command: z.literal('link-music'), revision, songId: z.string().min(1).max(80), musicEntryId: z.string().min(1).max(80).nullable() }).strict(),
]);
export const SaveMyAnime = z.discriminatedUnion('command', [
  z.object({ command: z.literal('sharing'), revision, shared: z.boolean() }).strict(),
  AnimePreference.extend({ command: z.literal('watch') }).strict(),
  AnimeSkill.extend({ command: z.literal('skill') }).strict(),
]);
export const AnimeResult = z.object({ id: z.string(), revision, duplicate: z.boolean(), sourceComplete: z.boolean().default(true) });
export const AnimeThemeQuery = z.object({ sourceId: z.union([z.coerce.number().int().positive().max(2147483647), z.string().max(160).regex(/^[a-z][a-z0-9_]*$/)]) }).strict();
export const AnimeThemeCandidate = z.object({ sourceId: AnimeThemeSourceId, title: text(240), originalTitle: text(240), year: z.number().int().nullable(), format: text(40) });
export const AnimeThemeSearch = z.object({ available: z.boolean(), candidates: z.array(AnimeThemeCandidate), message: z.string() });
export const AnimeThemePreview = z.object({ available: z.boolean(), candidate: AnimeThemeCandidate.nullable(), songs: z.array(AnimeSongInput.extend({ selectionKey: z.string().regex(/^[a-f0-9]{64}$/) })), message: z.string(), complete: z.boolean().default(true) });
export const AnimeMatches = z.object({ shared: z.boolean(), matches: z.array(z.object({
  name: z.string(), musicProfileId: z.string().nullable(),
  anime: z.array(z.object({ id: z.string(), title: z.string(), myStatus: AnimeStatus, theirStatus: AnimeStatus, bothLiked: z.boolean() })),
  songs: z.array(z.object({ id: z.string(), title: z.string(), artist: z.string(), myLevel: AnimeSongLevel, theirLevel: AnimeSongLevel })),
})) });

export const GroupAnimeOperationResult = z.discriminatedUnion('state', [
 z.object({state:z.literal('completed'),result:AnimeResult}).strict(),
 z.object({state:z.literal('not_found')}).strict(),
]);
