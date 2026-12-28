import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MusicCatalog, MyMusicEntries, MusicEntryCommand } from '@qgroup/contracts';
import { musicEntryKey } from '@qgroup/domain';
import { z } from 'zod';
import { uiText } from './language';
import { authHttp } from './auth-session';
import { scopedHttp } from './http';
import type { Member } from './member-access';
import { useReviewedDraft } from './reviewed-draft';
type Mine = z.infer<typeof MyMusicEntries>;
type Command = z.infer<typeof MusicEntryCommand>['command'];

const Editable = z
  .object({
    command: z.enum(['create', 'update', 'delete']),
    profileId: z.string().nullable(),
    musicEpoch: z.number().int().nonnegative(),
    id: z.string(),
    revision: z.string(),
    name: z.string(),
    kind: z.enum(['main', 'sub']),
    category: z.string(),
  })
  .strict();
type Value = z.infer<typeof Editable>;
export function musicEntryInput(value: Value) {
  const { command, profileId, musicEpoch, id, revision, name, kind, category } = value;
  return MusicEntryCommand.parse(
    command === 'create'
      ? { command, profileId, musicEpoch, name, kind, category, confirm: true }
      : command === 'delete'
        ? { command, profileId, musicEpoch, id, revision, confirm: true }
        : { command, profileId, musicEpoch, id, revision, name, kind, category, confirm: true },
  );
}
export function useMusicEntryEditor({
  viewer,
  command,
  id,
  initial,
  catalog,
}: {
  viewer: Member;
  command: Command;
  id: string;
  initial: Mine;
  catalog: z.infer<typeof MusicCatalog>;
}) {
  const blank = (fresh: Mine): Value => {
    const entry = fresh.entries.find((e) => e.id === id);
    return {
      command,
      profileId: fresh.profileId,
      musicEpoch: fresh.musicEpoch,
      id,
      revision: entry?.revision ?? '',
      name: entry?.name ?? '',
      kind: entry?.kind ?? 'sub',
      category: entry?.category ?? '其他',
    };
  };
  const client = useQueryClient(),
    [confirmed, setConfirmed] = useState(false),
    form = useReviewedDraft({
      retryLabel: uiText('重試詞條操作'),
      key:
        'qgroup:rebuild:music:entries:v1:' +
        viewer.scope +
        ':' +
        (command === 'create' ? 'new' : id + ':' + command),
      viewer,
      initial,
      blank,
      valueSchema: Editable,
      saveSchema: MusicEntryCommand,
      send: (input, requestId) => authHttp(viewer).requestContract('POST /api/v2/me/music/entries', { body: input, requestId, requestScope: viewer.scope }),
      latest: () => scopedHttp(viewer).requestContract('GET /api/v2/me/music/entries', {}),
      fromPending: ({ confirm, ...input }) => ({
        ...blank(initial),
        ...input,
        command: input.command,
        ...(input.command === 'create'
          ? { id: '', revision: '' }
          : { id: input.id, revision: input.revision }),
      }),
      matches: (value, input) => {
        try {
          return (
            value.command === command &&
            value.id === id &&
            JSON.stringify(musicEntryInput(value)) === JSON.stringify(input)
          );
        } catch {
          return false;
        }
      },
      afterRefresh: (fresh) => {
        setConfirmed(false);
        client.setQueryData(['private', viewer.scope, 'music-entries', viewer.musicEpoch], fresh);
      },
      after: (fresh) => {
        setConfirmed(false);
        client.setQueryData(['private', viewer.scope, 'music-entries', viewer.musicEpoch], fresh);
        void client.invalidateQueries({ queryKey: ['catalog'] });
        void client.invalidateQueries({ queryKey: ['music-catalog'] });
        void client.invalidateQueries({ queryKey: ['music-trend'] });
        void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-circles'] });
        void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-trend-members'] });
        void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music'] });
      },
    }),
    value = form.draft.value,
    entry = form.data.entries.find((e) => e.id === id),
    stale =
      value.profileId !== form.data.profileId ||
      value.musicEpoch !== form.data.musicEpoch ||
      (command !== 'create' && value.revision !== entry?.revision);
  const duplicate =
    command !== 'delete' &&
    catalog.entries.find(
      (e) =>
        e.id !== id &&
        [e.name, ...e.aliases].some((name) => musicEntryKey(name) === musicEntryKey(value.name)),
    );
  const editable = command === 'create' || !!entry,
    creatorLocked = command !== 'create' && !!entry?.creatorLocked,
    blocked = creatorLocked || (command === 'delete' && !!entry?.count);
  const edit = (patch: Partial<Value>) => {
    form.edit({ ...value, ...patch });
    setConfirmed(false);
  };
  function refresh() {
    setConfirmed(false);
    void client.invalidateQueries({ queryKey: ['music-catalog'] });
    return form.refresh((old, fresh) => ({ ...old, profileId: fresh.profileId,
      musicEpoch: fresh.musicEpoch, revision: fresh.entries.find(e => e.id === id)?.revision ?? '' }));
  }
  return { form, value, entry, stale, duplicate, editable, creatorLocked, blocked,
    confirmed, setConfirmed, edit, refresh };
}
