import {expect,it} from 'vitest';
import {homeTodos} from './beta-home-todos';
import type {InboxTodo} from './inbox-todo';

it('groups each event once and prioritizes personal tasks without mutating the inbox',()=>{
  const item=(eventId:string,kind:InboxTodo['kind'])=>({eventId,title:eventId,kind});
  const rows=[item('old','payment'),item('next','formation'),item('future','settlement'),item('future','refund'),item('future','conditions')];
  const initial=rows.map(row=>({...row}));
  expect(homeTodos(rows,[{id:'next'},{id:'future'}])).toMatchObject([
    {first:rows[4],count:2},{first:rows[0],count:1},
  ]);
  expect(rows).toEqual(initial);
  expect(homeTodos([],[])).toEqual([]);
});
