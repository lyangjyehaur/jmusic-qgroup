import { displayLocale, uiText } from './language';

const labels: Record<string, string> = {
  conditions_changed: uiText('安排變更'), conditions_declined: uiText('安排回覆'),
  event_started: uiText('活動開始'), event_finished: uiText('活動結束'),
  event_cancelled: uiText('活動取消'), formation_confirmed: uiText('確認成團'),
  promoted: uiText('候補遞補'), removed: uiText('報名撤銷'),
  withdrawal_request: uiText('退出申請'), withdrawal_decision: uiText('退出結果'),
  settlement_updated: uiText('結算更新'), finance_updated: uiText('款項更新'),
  claim_requested: uiText('報名認領'), claim_decided: uiText('認領結果'),
  ownership_transferred: uiText('發起者變更'), cohost_accepted: uiText('協辦接受'),
  cohost_removed: uiText('協辦變更'), admin_event_updated: uiText('管理員修改'),
  time_poll_finalized: uiText('投票定案'),
};

export const notificationLabel = (kind: string) => labels[kind] ?? uiText('活動通知');

export function notificationDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return uiText('時間未知');
  return new Intl.DateTimeFormat(displayLocale(), {
    timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
}
