export function wall(value:string):string {
 if(!value)return ''
 if(/(?:Z|[+-]\d\d:\d\d)$/.test(value)){
  const time=Date.parse(value);if(Number.isFinite(time))return new Date(time+8*3600000).toISOString().slice(0,16)
 }
 return value.slice(0,16)
}
const dayPattern=/^\d{4}-\d{2}-\d{2}$/
export function instant(day:string,time:string):string {
 if(!dayPattern.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw new Error('请选择完整有效的日期和时间')
 return day+'T'+time+':00+08:00'
}
