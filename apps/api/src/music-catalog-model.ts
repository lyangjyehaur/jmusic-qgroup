import {z} from 'zod';
import {musicText,type MusicNames} from '@qgroup/domain';
import {hash} from './security';
import {musicEntryTranslations} from './music-entry-names';

export const entryCategories = [
  '歌手',
  '乐队',
  '组合',
  '偶像',
  'Vocaloid P',
  '作曲家',
  '社团',
  '企划',
  '其他',
];
export type MusicCatalogRow = {
  id: string;
  name: string;
  kind: 'main' | 'sub';
  category: string;
  aliases_json: string;
  created_by: string;
  created_at_json: string;
  updated_at_json: string;
  count: number;
  names?: MusicNames;
};

export const musicCatalogRevision = (row: MusicCatalogRow) =>
  hash(
    JSON.stringify([
      row.id,
      row.name,
      row.kind,
      row.category,
      row.aliases_json,
      row.created_by,
      row.created_at_json,
      row.updated_at_json,
      ...(row.names ? [row.names] : []),
    ]),
  );

export const serializeMusicCatalogEntry = (row: MusicCatalogRow, names: Map<string, string>) => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  category: row.category || '其他',
  ...(row.names ? {names:row.names,translations:musicEntryTranslations(row.names)} : {}),
  aliases: z
    .array(z.string())
    .parse(JSON.parse(row.aliases_json))
    .filter((v) => musicText(v)),
  count: row.count,
  creatorName: names.get(row.created_by) ?? '',
  createdAt:
    typeof JSON.parse(row.created_at_json) === 'number' ? (JSON.parse(row.created_at_json) as number) : null,
});
// Python string order compares Unicode code points, independently of host locale.
export function musicTextOrder(a: string, b: string) {
  const x = Array.from(a),
    y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}
