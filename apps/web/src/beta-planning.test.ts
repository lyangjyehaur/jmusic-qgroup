import {describe,expect,it} from 'vitest';
import {initial,interval,preview,toggleDate,newSlot,editorSchema} from './beta-planning';

describe('Beta activity planning',()=>{
  const overnight={day:'2099-12-31',start:'23:30',end:'03:30',offset:'0'};
  it('carries the end time over midnight and respects next-day slots',()=>{
    const {start,end}=interval(overnight);
    expect(Date.parse(end)-Date.parse(start)).toBe(4*3600000);
    const early=interval({...overnight,start:'01:00',offset:'1'});
    expect(Date.parse(early.end)).toEqual(Date.parse(end));
  });
  it('rejects duplicate slots and a cutoff that overlaps a proposed start',()=>{
    const draft={...initial('poll'),dateOnly:false,title:'跨年',slots:[overnight,{...overnight}]};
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

it('keeps nonconsecutive dates sorted across months, caps at eight, and preserves custom times',()=>{
 const edited={...newSlot('2100-01-06'),start:'19:30'};
 const both=toggleDate([edited],'2099-12-31');
 expect(both.map(s=>s.day)).toEqual(['2099-12-31','2100-01-06']);
 expect(toggleDate(both,'2099-12-31')).toEqual([edited]);
 const full=Array.from({length:8},(_,i)=>newSlot('2099-12-2'+i));
 expect(toggleDate(full,'2100-01-01')).toEqual(full);
});
it('publishes genuine date choices, retains earlier exact drafts, and checks the local cutoff',()=>{
 const d={...initial('poll'),title:'選日期',slots:[newSlot('2099-12-31'),newSlot('2100-01-06')]};
 expect(preview(d)).toMatchObject({round:{slots:[{day:'2099-12-31'},{day:'2100-01-06'}]}});
 expect(typeof preview({...d,deadline:'2099-12-31T00:00'})).toBe('string');
 const old=editorSchema.parse({...d,dateOnly:undefined});
 expect(preview(old)).toMatchObject({round:{slots:d.slots.map(interval)}});
});
