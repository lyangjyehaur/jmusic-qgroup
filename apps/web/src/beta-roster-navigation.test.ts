import { describe,expect,it } from 'vitest';
import { betaRosterDestination,betaRosterTodo } from './beta-roster-navigation';

describe('Beta roster navigation',()=>{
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
  it.each(['/me/legacy-operation-results/original','/activities/e/claims','/activities/e/conditions','/activities/e/invitations','/activities/e/registration/other','https://example.com/activities/e/history'])('leaves unreviewed destinations unchanged: %s',path=>{
    expect(betaRosterDestination(path)).toBe(path);
  });
  it('opens withdrawal management without deciding or selecting an attendee',()=>{
    expect(betaRosterTodo({eventId:'e/f',kind:'withdrawal',title:'活動'})).toBe('/beta/activities/e%2Ff?view=roster');
    expect(betaRosterTodo({eventId:'e',kind:'claims',title:'活動'})).toBeNull();
  });
});
