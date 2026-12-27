import {describe,expect,it} from 'vitest';
import {initial,interval,formalHours,endClock,preview,toggleDate,newSlot,editorSchema,type Plan} from './beta-planning';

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

it('keeps optional dates on one form and submits only the active selection',()=>{
 const d={...initial('poll'),title:'週末',range:'下個月'};
 expect(preview(d)).toMatchObject({action:'create',round:{mode:'interest',range:d.range}});
 const slots=[newSlot('2099-01-01'),newSlot('2099-01-02')];
 expect(typeof preview({...d,slots:slots.slice(0,1)})).toBe('string');
 expect(preview({...d,slots})).toMatchObject({round:{mode:'poll',slots:[{day:'2099-01-01'},{day:'2099-01-02'}]}});
 expect(preview({...d,mode:'interest',slots})).toMatchObject({round:{mode:'interest',range:d.range}});
});

it('preserves the cutoff and appends only new dates without renumbering earlier ballots',()=>{
 const round={mode:'poll',title:'合唱',category:'约K',description:'',location:'',privateNames:true,
  deadline:'2099-01-01T09:15:00.000Z',slots:[{day:'2099-01-03'},{day:'2099-01-06'}]} as const;
 const plan={round:{...round,slots:[...round.slots]},id:'plan-1234567890123456',revision:4,closed:false,
  organizer:true,published:false,history:[],ballot:0,recipients:0,count:0,unavailable:0,undecided:0,
  owner:{name:'',avatar:''},people:[],mine:null,totals:[0,0]} satisfies Plan;
 const d=initial('poll',plan);
 expect(d.deadline).toBe('2099-01-01T17:15');
 expect(typeof preview({...d,slots:[newSlot('2099-01-06')]},plan)).toBe('string');
 expect(preview({...d,slots:[newSlot('2099-01-04')]},plan)).toEqual({
  action:'append',id:plan.id,revision:4,notify:true,slots:[{day:'2099-01-04'}],
 });
});

it('keeps minute precision, computes next-day ends and supports a full day for formal signup',()=>{
 const time={day:'2099-12-31',start:'23:45',offset:'0',end:endClock('23:45','4')};
 expect(time.end).toBe('03:45');
 expect(formalHours(time)).toBe('4');
 expect(formalHours({...time,end:'03:30'})).toBe('');
 const full={...time,end:endClock(time.start,'24')};
 expect(formalHours(full)).toBe('24');
 expect(preview({...initial('formal'),title:'合唱',location:'A',time:full})).toMatchObject({values:{durationHours:24}});
});
