import type { z } from 'zod';
import type { ActivityLifecycle, ActivityLifecycleAction } from '@qgroup/contracts';

export type BetaLifecycleAction = Exclude<z.infer<typeof ActivityLifecycleAction>, 'remove'>;
export const betaLifecycleActions: readonly BetaLifecycleAction[] = ['pause','resume','formation','start','finish','cancel','archive','unarchive'];
export function betaLifecycleAction(value: string): BetaLifecycleAction | null {
  return betaLifecycleActions.find(action=>action===value) ?? null;
}
export function betaLifecycleMenuActions(data: z.infer<typeof ActivityLifecycle>) {
  return data.actions.filter(item=>{
    if (!betaLifecycleAction(item.action) || item.blockedReason) return false;
    switch (item.action) {
      case 'pause': return data.registrationOpen;
      case 'resume': return !data.registrationOpen;
      case 'formation': return data.formationState!=='confirmed';
      case 'start': return !data.actualStartedAt;
      case 'finish': return data.lifecycle!=='ended'&&!data.actualEndedAt;
      case 'archive': return !data.archivedAt;
      case 'unarchive': return !!data.archivedAt;
      default: return true;
    }
  });
}
type Draft = { action: string; finishThenSettle?: boolean; continueToSettlement?: boolean; settlementEntry?: 'beta' };
/** The continuation belongs to the explicit entry that created it. */
export function betaLifecycleDraftMatches(draft: Draft, action: BetaLifecycleAction, finishThenSettle=false) {
  if(finishThenSettle&&action==='finish')return draft.settlementEntry==='beta'&&
    (draft.continueToSettlement?draft.action==='':draft.action==='finish'&&!!draft.finishThenSettle);
  return draft.action === action && !draft.finishThenSettle && !draft.continueToSettlement && !draft.settlementEntry;
}
export function legacyLifecycleRecoveryPath(id: string, draft: Draft) {
  return '/activities/'+encodeURIComponent(id)+'/lifecycle'+
    (draft.finishThenSettle||draft.continueToSettlement?'?preset=finish&next=settlement':'');
}
