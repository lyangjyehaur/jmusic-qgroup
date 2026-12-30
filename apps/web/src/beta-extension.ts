import { wallDate, wallToISO } from './activity-schedule';
import { uiText } from './language';

export function extensionWindow(start:string,zone:string,hours:string,now:number){
  try{
    const from=Date.parse(wallToISO(start,zone)),old=Math.round(Number(hours)*60);
    if(!Number.isFinite(now)||!Number.isFinite(old)||old<60)return null;
    // Round up once, in elapsed minutes, even across midnight or a DST change.
    const base=Math.max(old,Math.ceil((now-from)/60000));
    const local=(minutes:number)=>wallDate(from+minutes*60000,zone).slice(0,16).replace('T',' ');
    return {old,base,remaining:1440-base,local};
  }catch{return null;}
}

export function durationOptions(value:string,options:readonly (readonly [string,string])[]){
  const minutes=Math.round(Number(value)*60);
  if(!Number.isFinite(minutes)||minutes%60===0)return options;
  return [...options,[value,Math.floor(minutes/60)+uiText(' 小時 ')+minutes%60+uiText(' 分鐘')] as const];
}
