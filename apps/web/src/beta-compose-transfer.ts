import {useLayoutEffect,useRef} from 'react';
import {activityCategories} from './activity-categories';
import type {useDurableRecord} from './durable-record';

type Shared={title:string;category:string;location:string;description:string};
type Mode='formal'|'survey';
type Category=typeof activityCategories[number][0];
type Values=Shared & {category:Category};
type Transfer={incoming?:Values;formal?:string;survey?:string};
export type ComposeSwitch={session:{current:Transfer};go:(mode:Mode)=>void};
type RecordState=Pick<ReturnType<typeof useDurableRecord>,'canLeave'|'active'|'loading'|'busy'|'readError'|'needsRestore'|'hasPending'|'restore'|'dirty'>;

// The hand-off lives only while this account is on the create page. Do not
// serialize draft contents into navigation history or change either draft key.
export function useComposeTransfer(mode:Mode,bridge?:ComposeSwitch){
 const switching=useRef(false);
 function blocks(){return !switching.current}
 return {blocks,switching,mode,bridge};
}
export function useComposeFields(transfer:ReturnType<typeof useComposeTransfer>,record:RecordState,fields:Shared,edit:(v:Values)=>void){
 const {mode,bridge,switching}=transfer;
 const {title,category,location,description}=fields;
 const signature=JSON.stringify([title,category,location,description]);
 useLayoutEffect(()=>{
  if(!bridge||record.loading||switching.current)return;
  const state=bridge.session.current;
  if(!state.incoming)return;
  if(record.readError||record.hasPending||(record.needsRestore&&state[mode]!==signature)){
   // An independent draft or a pending operation takes precedence.
   bridge.session.current={};
   return;
  }
  if(record.needsRestore){record.restore();return}
  const values=state.incoming;
  delete state.incoming;
  if(title!==values.title||category!==values.category||location!==values.location||description!==values.description)edit(values);
 });
 return async()=>{
  if(!bridge||switching.current||record.loading||record.busy||record.hasPending||record.readError)return;
  const option=activityCategories.find(([key])=>key===category);
  if(record.dirty&&!record.needsRestore&&!await record.canLeave())return;
  if(!record.active.current||switching.current)return;
  if(option&&!record.needsRestore){
   const state=bridge.session.current;
   state[mode]=signature;
   if(record.dirty||title||location||description||state[mode==='formal'?'survey':'formal']!==undefined)state.incoming={title,category:option[0],location,description};
  }
  switching.current=true;
  bridge.go(mode==='formal'?'survey':'formal');
 };
}
