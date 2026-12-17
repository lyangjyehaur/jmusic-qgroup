import { BetaButton } from './beta-ui';
import { useContext } from 'react';
import { BetaDialog, BetaSurface } from './beta-dialog';
import { Dialog, Text } from 'yahha-ui';
import type { useBlocker } from 'react-router-dom';
import { Button } from './kimi-ui';

export type DraftNavigation = {
  blocker?: ReturnType<typeof useBlocker>;
  busy: boolean;
  loading: boolean;
  saving?: boolean;
  hasPending?: boolean;
  canDiscard?: boolean;
  storageError?: string;
  readError?: string;
  leaveHint?: string;
  leave?: () => Promise<void>;
  discardAndLeave?: () => Promise<void>;
};

/** Navigation decisions have their own focus trap, independent of the form's scroll. */
export function DraftLeaveConfirmation({ form }: { form: DraftNavigation }) {
  const beta=useContext(BetaSurface);
  if (form.blocker?.state !== 'blocked') return null;
  const pending = !!form.hasPending, locked = form.busy || form.loading || !!form.saving;
  if(beta)return <BetaDialog title={pending?'等待伺服器回覆':'尚未提交的修改'}
    closeLabel="取消離開" locked={locked} onClose={()=>form.blocker?.reset?.()}
    footer={<>
      <BetaButton disabled={locked} onClick={()=>form.blocker?.reset?.()}>繼續編輯</BetaButton>
      <BetaButton variant="secondary" disabled={locked} onClick={()=>void form.leave?.()}>{pending?'保留操作並離開':'保留原稿並離開'}</BetaButton>
      {!pending&&form.discardAndLeave&&<BetaButton variant="quiet" className="discard" disabled={locked||!form.canDiscard} onClick={()=>void form.discardAndLeave?.()}>捨棄並離開</BetaButton>}
    </>}>
    <p>{pending?'伺服器尚未回覆。可以離開，回到此頁後請重試取得結果。':'保留原稿後，可以在這台裝置上繼續編輯。捨棄後，這次未提交的修改會消失。'}</p>
    {form.leaveHint&&<p>{form.leaveHint}</p>}
    {form.readError&&<p role="alert">{form.readError}</p>}
    {form.storageError&&<p role="alert">{form.storageError}</p>}
  </BetaDialog>;
  return <Dialog open title={pending ? '等待伺服器回覆' : '尚未提交的修改'}
    className="kimi draft-confirm-dialog" closeLabel="取消離開" disablePointerDismissal
    onOpenChange={open => { if (!open && !locked) form.blocker?.reset?.(); }}
    footer={<div className="draft-leave-actions">
      <Button variant="secondary" disabled={locked} onClick={() => form.blocker?.reset?.()}>繼續編輯</Button>
      <Button variant="secondary" disabled={locked} onClick={() => void form.leave?.()}>{pending ? '保留操作並離開' : '保留原稿並離開'}</Button>
      {!pending && form.discardAndLeave && <Button variant="danger" disabled={locked || !form.canDiscard} onClick={() => void form.discardAndLeave?.()}>捨棄並離開</Button>}
    </div>}>
    <Text>{pending ? '伺服器尚未回覆。可以離開，回到此頁後請重試取得結果。' : '可以保留本機草稿稍後繼續，或捨棄這次未提交的修改；已提交的資料不受影響。'}</Text>
    {form.leaveHint && <Text>{form.leaveHint}</Text>}
    {form.readError && <Text role="alert">{form.readError}</Text>}
    {form.storageError && <Text role="alert">{form.storageError}</Text>}
  </Dialog>;
}
