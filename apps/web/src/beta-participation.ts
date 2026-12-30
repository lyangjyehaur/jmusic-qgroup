import { uiText } from './language';
import { activityListStatus, type ActivityView } from '@qgroup/contracts';
import { shiftCalendarDate, wallDate } from './activity-schedule';

type Timing=Pick<ActivityView,'phase'|'startsAt'|'timezone'|'archived'|'estimatedOver'>;

// Only presentation depends on the device clock. Permission and phase come
// from the server, including an early start or an overnight session.
export function participationStage(event:Timing,now=Date.now()){
  if(event.phase==='cancelled')return 'cancelled';
  if(event.phase==='ended'||event.archived)return 'ended';
  if(event.estimatedOver)return 'elapsed';
  if(event.phase==='ongoing')return 'live';
  if(event.phase!=='scheduled')return 'later';
  try{
    const today=wallDate(now,event.timezone).slice(0,10);
    const day=/(?:Z|[+-]\d\d:\d\d)$/.test(event.startsAt)?wallDate(event.startsAt,event.timezone).slice(0,10):event.startsAt.slice(0,10);
    if(today===day)return 'today';
    if(shiftCalendarDate(today,1)===day)return 'tomorrow';
  }catch{/* A legacy date without a valid zone has no relative label. */}
  return 'later';
}

// The browse API groups overdue activities with history. That does not
// imply the organizer has finished them, even on a registration deep link.
export function closedActivity(event:Parameters<typeof activityListStatus>[0]){
  if(event.phase==='draft')return {badge:uiText('草稿'),title:uiText('活動尚未發布')};
  if(activityListStatus(event)==='unformed')return {badge:uiText('未成團'),title:uiText('活動未成團')};
  if(event.phase==='cancelled')return {badge:uiText('已取消'),title:uiText('活動已取消')};
  if(event.archived)return {record:event.phase==='ended',badge:uiText('已歸檔'),title:uiText('活動已歸檔')};
  if(event.phase==='ended')return {record:true,badge:uiText('已結束'),title:uiText('活動已結束')};
  if(event.estimatedOver)return {badge:uiText('已超時'),title:uiText('已過預定結束時間')};
  return null;
}
