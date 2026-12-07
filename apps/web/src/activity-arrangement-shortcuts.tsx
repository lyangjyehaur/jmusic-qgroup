import { Pencil } from 'lucide-react';
import { ActivityLink } from './activity-operation-link';
import { uiText } from './language';

export const arrangementShortcuts = {
  time: { title: uiText('修改時間'), control: 'activity-date', fields: ['startsAt', 'eventDate', 'startTime', 'startDayOffset', 'durationHours', 'deadline', 'deadlineFollowsEnd', 'withdrawalDeadline'], ownerOnly: false },
  location: { title: uiText('修改地點'), control: 'activity-location', fields: ['location'], ownerOnly: false },
  description: { title: uiText('修改注意事項'), control: 'activity-description', fields: ['description'], ownerOnly: false },
  fee: { title: uiText('修改費用規則'), control: 'activity-fee', fields: ['feePolicy'], ownerOnly: true },
  capacity: { title: uiText('修改人數設定'), control: 'activity-capacity', fields: ['capacity', 'minimumParticipants'], ownerOnly: false },
  deadline: { title: uiText('修改報名截止'), control: 'activity-deadline', fields: ['deadline', 'deadlineFollowsEnd', 'withdrawalDeadline'], ownerOnly: false },
  withdrawal: { title: uiText('修改退出期限'), control: 'activity-withdrawal', fields: ['withdrawalDeadline'], ownerOnly: true },
};
export type ArrangementShortcutField = keyof typeof arrangementShortcuts;
export function arrangementShortcut(value: string | null) {
  return value && Object.hasOwn(arrangementShortcuts, value) ? value as ArrangementShortcutField : null;
}
export function ArrangementShortcut({ eventId, field, canEdit, isOwner }: { eventId: string; field: ArrangementShortcutField; canEdit?: boolean; isOwner?: boolean }) {
  const entry = arrangementShortcuts[field];
  if (!canEdit || entry.ownerOnly && !isOwner) return null;
  return <ActivityLink className="activity-arrangement-shortcut" aria-label={entry.title} to={'/activities/' + encodeURIComponent(eventId) + '/arrangements?edit=' + field}><Pencil size={13} aria-hidden="true"/>修改</ActivityLink>;
}
