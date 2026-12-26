import { expect, test } from 'vitest';
import { ActivityLifecycleAction } from '@qgroup/contracts';
import { betaLifecycleAction, betaLifecycleActions, betaLifecycleMenuActions, betaLifecycleDraftMatches, legacyLifecycleRecoveryPath } from './beta-activity-lifecycle';
import type { z } from 'zod';
import type { ActivityLifecycle } from '@qgroup/contracts';

test('every supported lifecycle action stays distinct; removal uses the original flow', () => {
  expect([...betaLifecycleActions, 'remove'].sort()).toEqual([...ActivityLifecycleAction.options].sort());
  for (const action of betaLifecycleActions) expect(betaLifecycleAction(action)).toBe(action);
  expect(betaLifecycleAction('remove')).toBeNull();
  expect(betaLifecycleAction('unknown')).toBeNull();
});

test('only the matching operation can be restored or retried in the selected dialog', () => {
  for (const action of betaLifecycleActions) for (const selected of betaLifecycleActions)
    expect(betaLifecycleDraftMatches({action}, selected)).toBe(action===selected);
  expect(betaLifecycleDraftMatches({action:''},'cancel')).toBe(false);
  expect(betaLifecycleDraftMatches({action:'remove'},'cancel')).toBe(false);
});

test('legacy finish-and-settle and its completed continuation keep their exact entry', () => {
  for (const draft of [{action:'finish',finishThenSettle:true}, {action:'',continueToSettlement:true}]) {
    expect(betaLifecycleDraftMatches(draft,'finish')).toBe(false);
    expect(betaLifecycleDraftMatches(draft,'finish',true)).toBe(false);
    expect(legacyLifecycleRecoveryPath('event/a',draft)).toBe('/activities/event%2Fa/lifecycle?preset=finish&next=settlement');
  }
  expect(legacyLifecycleRecoveryPath('event/a',{action:'pause'})).toBe('/activities/event%2Fa/lifecycle');
});

test('Beta finish-and-settle resumes only its own explicit operation and completed continuation',()=>{
  const original={action:'finish',finishThenSettle:true,settlementEntry:'beta' as const};
  const completed={action:'',continueToSettlement:true,settlementEntry:'beta' as const};
  for(const draft of [original,completed]){
    for(const action of betaLifecycleActions)expect(betaLifecycleDraftMatches(draft,action,true)).toBe(action==='finish');
    for(const action of betaLifecycleActions)expect(betaLifecycleDraftMatches(draft,action)).toBe(false);
  }
  for(const draft of [{action:'finish'},{...original,action:'cancel'},{...completed,action:'cancel'},{action:'finish',settlementEntry:'beta' as const}])
    expect(betaLifecycleDraftMatches(draft,'finish',true)).toBe(false);
});

test('menu respects server permissions and blockers and omits completed switches', () => {
  const data:z.infer<typeof ActivityLifecycle>={id:'a',title:'a',revision:1,lifecycle:'scheduled',registrationOpen:true,formationState:'pending',actualStartedAt:null,actualEndedAt:null,archivedAt:null,cancellationReason:'',removed:false,actions:ActivityLifecycleAction.options.map(action=>({action,blockedReason:action==='archive'?'not ended':'',requiresReason:false}))};
  const actions=()=>betaLifecycleMenuActions(data).map(item=>item.action);
  expect(actions()).toEqual(['pause','formation','start','finish','cancel']);
  data.registrationOpen=false;data.formationState='confirmed';data.actualStartedAt='now';
  expect(actions()).toEqual(['resume','finish','cancel']);
  data.formationState='formed';expect(actions()).toEqual(['resume','formation','finish','cancel']);
  data.actualEndedAt='later';data.archivedAt='later';data.actions=[{action:'unarchive',blockedReason:'',requiresReason:false}];
  expect(actions()).toEqual(['unarchive']);
  data.lifecycle='ended';data.actualEndedAt=null;data.actions=[{action:'finish',blockedReason:'',requiresReason:false}];
  expect(actions()).toEqual([]);
  data.actions=[];expect(actions()).toEqual([]);
});
