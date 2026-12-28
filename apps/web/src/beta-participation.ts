import type { ActivityView } from '@qgroup/contracts';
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
