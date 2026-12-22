import { useQueryClient } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import type { z } from 'zod';
import { useDurableRecord } from './durable-record';
import { AnimeDraft, AnimePending, blankAnimeDraft } from './anime-record';
import { clearAnimeOperation, requestAnimeOperation, stageAnimeOperation } from './anime-operation';
import { ApiError } from './api-errors';
import { reportOperationFailure } from './operation-failure';

// Beta uses the existing original-page record and operation protocol.
export function useAnimeRecord(viewer: Viewer, id: string) {
  const client = useQueryClient();
  const record = useDurableRecord({
    key: 'qgroup:rebuild:anime-draft:v1:' + viewer.scope + ':' + id,
    scope: viewer.scope, seed: blankAnimeDraft,
    parse: raw => AnimeDraft.parse(JSON.parse(raw)),
    dirty: value => !!value.progress || !!value.themeSelection?.keys.length ||
      value.mode !== 'none' && (!!value.fields.title || value.mode === 'metadata'),
    pending: value => !!value.pending,
  });

  async function refresh() {
    await Promise.all(['anime', 'anime-entry', 'anime-catalog', 'anime-matches'].map(key =>
      client.invalidateQueries({ queryKey: ['private', viewer.scope, key] })));
  }
  async function run(operation: z.infer<typeof AnimePending>, retry = false) {
    if (!viewer.authenticated || !record.begin()) return;
    record.setMessage('');
    const pending = retry ? record.value.pending : operation;
    if (!pending) { record.setBusy(false); return; }
    let accepted = false;
    try {
      if (!retry) {
        const next = stageAnimeOperation(record.value, pending);
        if (!await record.persist(next)) return;
        record.replace(next);
      }
      const result = await requestAnimeOperation(viewer, pending);
      accepted = true;
      if (!record.active.current) return;
      const cleared = clearAnimeOperation(record.value, pending, result.revision);
      if (!await record.persist(cleared, false, '已保存，但本機記錄失敗。請重新載入頁面。')) throw Error('storage');
      record.replace(cleared);
      await refresh();
      record.setMessage(result.duplicate ? '番劇已在詞庫中，已開啟現有詞條。' :
        !result.sourceComplete ? '已保存。部分音樂來源未完成，稍後可再次更新歌曲。' : '已保存。',
        result.sourceComplete ? 'success' : 'info');
      return result;
    } catch (error) {
      if (!record.active.current) return;
      if (!accepted && error instanceof ApiError && [400, 401, 403, 404, 409, 503].includes(error.status)) {
        const cleared = { ...record.value, pending: undefined };
        if (await record.persist(cleared)) record.replace(cleared);
        await refresh();
      }
      reportOperationFailure(record.setMessage, error, accepted, '重試保存');
    } finally { record.setBusy(false); }
  }
  return { record, run };
}
