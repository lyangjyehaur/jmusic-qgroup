// Calendar values are wall dates. UTC here is only for arithmetic on the grid.
export function validDay(value:string) {
  if(!/^\d{4}-\d\d-\d\d$/.test(value)||value.startsWith('0000'))return false;
  const date=new Date(value+'T12:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}
export const two=(n:number)=>String(n).padStart(2,'0');
export function monthDays(day:string) {
  const first=day.slice(0,8)+'01';
  const date=new Date(first+'T12:00:00Z');
  const gap=date.getUTCDay();
  date.setUTCMonth(date.getUTCMonth()+1,0);
  return {gap,days:Array.from({length:date.getUTCDate()},(_,i)=>first.slice(0,8)+two(i+1))};
}
export function moveDay(day:string,days:number,months=0){
  const d=new Date(day+'T12:00:00Z');
  if(months){
    const target=d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()+months+1,0);
    d.setUTCDate(Math.min(target,d.getUTCDate()));
  }
  d.setUTCDate(d.getUTCDate()+days);
  return d.getUTCFullYear()<1||d.getUTCFullYear()>9999?day:d.toISOString().slice(0,10);
}
export function clockValue(parts:string[]) {
  if(parts.length!==2||parts.some((part,i)=>!/^\d{1,2}$/.test(part)||Number(part)>(i?59:23)))return null;
  return parts.map(x=>two(Number(x))).join(':');
}

// Period boundaries follow the existing 00:00–06:59 early-session rule.
export const periods=[
  {start:0,end:7,preset:1}, {start:7,end:12,preset:9},
  {start:12,end:18,preset:14}, {start:18,end:24,preset:19},
];
export function periodOf(hour:number) {
  return periods.findIndex(p=>hour>=p.start&&hour<p.end);
}
export const minuteText=(value:string)=>value.replace(/(\d\d:\d\d):\d\d$/,'$1');
