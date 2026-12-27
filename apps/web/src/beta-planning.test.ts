import {describe,expect,it} from 'vitest';
import {initial,interval,preview} from './beta-planning';

describe('Beta activity planning',()=>{
  const overnight={day:'2099-12-31',start:'23:30',end:'03:30',offset:'0'};
  it('carries the end time over midnight and respects next-day slots',()=>{
    const {start,end}=interval(overnight);
    expect(Date.parse(end)-Date.parse(start)).toBe(4*3600000);
    const early=interval({...overnight,start:'01:00',offset:'1'});
    expect(Date.parse(early.end)).toEqual(Date.parse(end));
  });
  it('rejects duplicate slots and a cutoff that overlaps a proposed start',()=>{
    const draft={...initial('poll'),title:'跨年',slots:[overnight,{...overnight}]};
    expect(typeof preview(draft)).toBe('string');
    draft.slots[1]={...overnight,start:'22:45'};
    expect(preview(draft)).toMatchObject({action:'create'});
    expect(typeof preview({...draft,deadline:'2099-12-31T22:45'})).toBe('string');
  });
  it('does not round a partial hour or add the organizer when opening signup',()=>{
    const draft={...initial('formal'),title:'跨年',location:'會場',time:overnight};
    expect(preview(draft)).toMatchObject({action:'publish',values:{durationHours:4,joinOwner:false,botEnabled:false}});
    expect(typeof preview({...draft,time:{...overnight,end:'03:31'}})).toBe('string');
  });
});
