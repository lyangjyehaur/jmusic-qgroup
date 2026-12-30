import { expect,it } from 'vitest';
import { guardActivity,emptyLedger,noticeTimeline } from './beta-organize';
import { homeTodos } from './beta-home-todos';

const finish={eventId:'event',title:'A',kind:'finish'} as const;
const settle={...finish,kind:'settlement'} as const;
const event={id:'event',title:'A',revision:1,lifecycle:'ongoing',archivedAt:null,removed:false,
  registrationOpen:true,actualStartedAt:null,actualEndedAt:null,formationState:'',cancellationReason:'',
  actions:[{action:'finish',blockedReason:'',requiresReason:false},{action:'archive',blockedReason:'',requiresReason:false}]} satisfies Parameters<typeof guardActivity>[3];

it('leaves historical work out of the agenda without hiding another task for the same activity',()=>{
  expect(homeTodos([finish,settle],[])).toEqual([]);
  expect(homeTodos([settle,{...finish,kind:'payment'}],[])).toMatchObject([{count:1,first:{kind:'payment'}}]);
});
it('checks status, live todo, title, scope and blockers before applying each operation',()=>{
  expect(guardActivity(finish,'finish',[finish],event)).toBe('');
  expect(guardActivity(settle,'archive',[settle],{...event,lifecycle:'ended'})).toBe('');
  for(const changed of [{title:'B'},{removed:true},{actions:[]},{archivedAt:'today'},{lifecycle:'ended'}]){
    expect(guardActivity(finish,'finish',[finish],{...event,...changed})).toBeTruthy();
  }
  expect(guardActivity(finish,'finish',[],event)).toBeTruthy();
  expect(guardActivity(finish,'finish',[finish,{...finish,kind:'withdrawal'}],event)).toBeTruthy();
  expect(guardActivity(settle,'archive',[settle],event)).toBeTruthy();
});
it('only allows unpublished, empty ledgers with management access',()=>{
  const view:Parameters<typeof emptyLedger>[0]={
    id:'event',title:'A',revision:1,rooms:[],close_blockers:[],parties:[],reportable_ids:[],default_custodian_id:'',
    entries:[],reports:[],next_before:null,next_report_before:null,references:[],
    summary:{can_manage:true,can_report:true,state:'unpublished',last_seq:'0',bill_version:0,detailed:false,has_records:false,
      total_due_cents:null,cost_cents:0,held_cents:0,deposit_cents:0,outstanding_cents:null,refund_due_cents:null,my_balance_cents:null,
      my_outstanding_cents:null,my_refund_due_cents:null,pending_count:0,balances:[],custodians:[],room_balances:[]},
  };
  expect(emptyLedger(view)).toBe(true);
  for(const changed of [{state:'closed' as const},{bill_version:2},{held_cents:1},{has_records:true},{pending_count:1},{last_seq:'1'},{can_manage:false}]){
    expect(emptyLedger({...view,summary:{...view.summary,...changed}})).toBe(false);
  }
});
it('groups only adjacent messages by Taipei calendar day and event without reordering',()=>{
  const rows=['a','a','b','a','a'].map((eventId,i)=>({eventId,createdAt:'2026-12-01T'+(i===4?'15:59':'16:01')+':00Z'}));
  const list=noticeTimeline(rows);
  expect(list.map(r=>r.item)).toEqual(rows);
  expect(list.map(r=>r.continued)).toEqual([false,true,false,false,false]);
  expect(list.filter(r=>r.heading)).toHaveLength(2);
});

it('folds only adjacent updates within ten minutes, keeping decisions and read boundaries visible',()=>{
  const rows=['finance_updated','finance_updated','finance_updated','finance_updated','withdrawal_request','withdrawal_request'].map((kind,id)=>({
    eventId:'a',kind,id,createdAt:new Date(Date.UTC(2026,11,4,7,30-[0,7,12,13,14,15][id]!)).toISOString(),readAt:id>=3?'read':null,
  }));
  const list=noticeTimeline(rows);
  expect(list.map(r=>r.size)).toEqual([2,1,1,1,1,1]);
  expect(list.map(r=>r.group)).toEqual(['0','0','2','3','4','5']);
});
