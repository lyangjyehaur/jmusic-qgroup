import { describe,expect,it } from 'vitest';
import { betaRosterIntent,betaRosterDestination,betaRosterTodo,betaConditionsNotification,betaConditionsPaging } from './beta-roster-navigation';

describe('Beta roster navigation',()=>{
  it('opens the list unless the link identifies an operation',()=>{
    const intent=(query:string)=>betaRosterIntent(new URLSearchParams(query));
    expect(intent('view=roster')).toBe('participants');
    expect(intent('view=roster&mode=manage&preset=approve')).toBe('participants');
    expect(intent('view=roster&person=p&preset=approve')).toBe('manage');
    expect(intent('view=roster&preset=withdraw')).toBe('manage');
    expect(intent('view=roster&preset=recover')).toBe('manage');
    for(const mode of ['conditions','attendance','signup'])expect(intent('view=roster&person=p&mode='+mode)).toBe(mode);
    expect(intent('view=songs&person=p')).toBeNull();
  });
  it('keeps exact attendee targets, presets, query parameters and anchors',()=>{
    expect(betaRosterDestination('/activities/e%2Ff/registration?person=second&preset=approve&from=inbox#participants')).toBe('/beta/activities/e%2Ff?person=second&preset=approve&from=inbox&view=roster#participants');
    expect(betaRosterDestination('/activities/e/signup?preset=party')).toBe('/beta/activities/e?preset=party&view=roster&mode=signup');
    expect(betaRosterDestination('/activities/e/attendance?person=second&preset=onsite')).toBe('/beta/activities/e?person=second&preset=onsite&view=roster&mode=attendance');
    expect(betaRosterDestination('/activities/e/history?from=inbox#entry')).toBe('/beta/activities/e?from=inbox&view=history#entry');
  });
  it('retains the original explicit group and chooses the requested controller',()=>{
    const group='/g/g_'+'a'.repeat(32);
    expect(betaRosterDestination(group+'/activities/e/registration?mode=attendance')).toBe(group+'/beta/activities/e?view=roster');
    expect(betaRosterDestination(group+'/activities/e/attendance')).toBe(group+'/beta/activities/e?view=roster&mode=attendance');
  });
  it('keeps condition targets, history pages and group authority without importing a decision',()=>{
    const group='/g/g_'+'b'.repeat(32);
    expect(betaRosterDestination('/activities/e/conditions?person=p%2F2&page=2#previous')).toBe('/beta/activities/e?person=p%2F2&page=2&view=roster&mode=conditions#previous');
    expect(betaRosterDestination(group+'/activities/e/conditions')).toBe(group+'/beta/activities/e?view=roster&mode=conditions');
    expect(betaRosterTodo({eventId:'e/f',kind:'conditions',title:'活動',count:2})).toBe('/beta/activities/e%2Ff?view=roster&mode=conditions');
  });
  it('opens only reviewed arrangement notices in confirmation',()=>{
    expect(betaConditionsNotification('e/f','conditions_changed')).toBe('/beta/activities/e%2Ff?view=roster&mode=conditions');
    expect(betaConditionsNotification('e','conditions_declined')).toBe('/beta/activities/e?view=roster&mode=conditions');
    expect(betaConditionsNotification('e','claim_requested')).toBe('/beta/activities/e');
    expect(betaConditionsNotification('e','unknown')).toBe('/beta/activities/e');
  });
  it('keeps paging inside the draft while changes of person, mode, group or anchor remain guarded',()=>{
    const current={pathname:'/g/g_'+'a'.repeat(32)+'/beta/activities/e',search:'?view=roster&mode=conditions&person=p',hash:''};
    expect(betaConditionsPaging(current,{...current,search:current.search+'&page=2'})).toBe(true);
    for(const next of [{...current,search:'?view=history'}, {...current,search:'?view=roster&mode=conditions&person=q&page=2'}, {...current,pathname:current.pathname.replace('a'.repeat(32),'b'.repeat(32))}, {...current,hash:'#participants'}])expect(betaConditionsPaging(current,next)).toBe(false);
  });
  it.each(['/me/legacy-operation-results/original','/activities/e/claims/invalid','/activities/e/invitations/callback/extra','/activities/e/registration/other','/activities/e/conditions/callback?token=original','https://example.com/activities/e/history'])('leaves unreviewed destinations unchanged: %s',path=>{
    expect(betaRosterDestination(path)).toBe(path);
  });
  it('opens withdrawal management without deciding or selecting an attendee',()=>{
    expect(betaRosterTodo({eventId:'e/f',kind:'withdrawal',title:'活動'})).toBe('/beta/activities/e%2Ff?view=roster');
    expect(betaRosterTodo({eventId:'e',kind:'claims',title:'活動'})).toBe('/beta/activities/e/claims');
  });
  it('keeps invitations scoped and never opens a destructive action from a task',()=>{
    const group='/g/g_'+'b'.repeat(32),token='a'.repeat(32);
    for(const kind of ['claims','invitations']){
      expect(betaRosterDestination('/activities/e/'+kind)).toBe('/beta/activities/e/'+kind);
      expect(betaRosterDestination(group+'/activities/e/'+kind+'/'+token)).toBe(group+'/beta/activities/e/'+kind+'/'+token);
    }
    for(const kind of ['formation','finish'] as const)
      expect(betaRosterTodo({eventId:'e/f',kind,title:'活動'})).toBe('/beta/activities/e%2Ff?preset='+kind);
  });
});
