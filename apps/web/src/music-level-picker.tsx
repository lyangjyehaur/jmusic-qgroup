import { Check } from 'lucide-react';
import { Dialog } from 'yahha-ui';
import { Button } from './kimi-ui';
import type { MusicSelection } from './music-selection';

import { musicLevels } from './music-levels';
export { musicLevels, musicLevelLabel } from './music-levels';

/** One picker serves quick-add, catalog rows and nested term details. */
export function MusicLevelPicker({ selection: form }: { selection: MusicSelection }) {
  const entry = form.entries.find(entry => entry.id === form.levelEntryId);
  if (!entry || !form.selected.has(entry.id)) return null;
  return <Dialog open title={'「' + entry.name + '」的喜歡程度'}
    description="關閉會保留目前選擇；保存成分後才會同步。"
    className="kimi music-level-dialog" closeLabel="關閉喜歡程度"
    onOpenChange={open => { if (!open) form.closeLevelPicker(); }}
    footer={<Button variant="ghost" disabled={form.locked} onClick={() => form.remove(entry.id)}>從已選中移除</Button>}>
    <div className="music-level-options" aria-label="喜歡程度">
      {musicLevels.map(level => <Button key={level.value} variant={form.selected.get(entry.id) === level.value ? 'secondary' : 'ghost'}
        aria-label={level.label} aria-pressed={form.selected.get(entry.id) === level.value} disabled={form.locked}
        onClick={() => { form.level(entry.id, level.value); form.closeLevelPicker(); }}>
        <span><strong>{level.label}</strong><small>{level.hint}</small></span>
        {form.selected.get(entry.id) === level.value && <Check size={18} aria-hidden="true"/>}
      </Button>)}
    </div>
    {(form.readError || form.storageError) && <p role="alert">{form.readError || form.storageError}</p>}
  </Dialog>;
}
