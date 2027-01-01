import { Activity, ActivityVM } from './models'
export const categoryValues = ['约K', '聚餐', '运动', '出游', '游戏', '其他']
export const categoryLabels = ['约K', '聚餐', '运动', '出游', '游戏', '其他']
export const statusLabels: Record<string, string> = { confirmed: '已报名', waiting: '候补', tentative: '待确认', removed: '已退群', restricted: '资格受限', pending: '待审核', unavailable: '资格暂不可用' }
export function dateText(value: string): string { return value ? value.replace('T', ' ').slice(0, 16) : '时间待定' }
export function money(cents: number | null | undefined): string { return cents === null || cents === undefined ? '—' : (cents / 100).toFixed(2) }
function wallTime(value: string, timezone: string | null): string {
  if (timezone && /(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value))
      const values: Record<string, string> = {}
      parts.forEach(p => { values[p.type] = p.value })
      return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
    } catch { /* Older runtimes retain the recorded date. */ }
  }
  return value
}
export function initial(name:string):string { return Array.from(name.trim())[0] || '?' }
export function activityDateText(value:string,timezone:string|null):string { return dateText(wallTime(value,timezone)) }
export function activityVM(e: Activity): ActivityVM {
  const wall = wallTime(e.startsAt, e.timezone), dayKey = wall.slice(0, 10)
  const valid = /^\d{4}-\d{2}-\d{2}/.test(wall)
  const month = valid ? String(Number(wall.slice(5, 7))) : '', dateNumber = valid ? String(Number(wall.slice(8, 10))) : ''
  const weekday = valid ? ['日','一','二','三','四','五','六'][new Date(dayKey+'T12:00:00Z').getUTCDay()] : ''
  const day = valid ? `${month}月${dateNumber}日 · 周${weekday}` : '时间待定'
  const clock = wall.slice(11, 16)
  let clockRange = clock
  if (valid && e.durationHours && e.durationHours > 0) {
    const hasOffset = /(?:Z|[+-]\d\d:\d\d)$/.test(e.startsAt)
    const end = new Date(Date.parse(hasOffset ? e.startsAt : wall.slice(0, 19)+'Z') + e.durationHours*3600000)
    if (Number.isFinite(end.getTime())) {
      let endWall = hasOffset ? wallTime(end.toISOString(), e.timezone) : end.toISOString()
      // A recorded offset without an IANA zone retains that same wall clock.
      if (hasOffset && /Z$/.test(endWall)) {
        const offset = e.startsAt.match(/([+-])(\d\d):(\d\d)$/)
        if (offset) endWall = new Date(end.getTime()+(offset[1]==='+'?1:-1)*(Number(offset[2])*60+Number(offset[3]))*60000).toISOString()
      }
      clockRange += '–'+(endWall.slice(0,10)!==dayKey?'次日 ':'')+endWall.slice(11,16)
    }
  }
  const ended = e.archived || e.estimatedOver || ['ended', 'cancelled'].indexOf(e.phase) >= 0
  const full = e.waiting > 0 || (e.capacity > 0 && e.confirmed >= e.capacity)
  const badge = e.phase === 'cancelled' ? '已取消' : ended ? '已结束' : e.myConfirmationState==='pending' ? '待确认安排' : e.myRegistration ? statusLabels[e.myRegistration] || e.myRegistration : e.phase === 'ongoing' ? '进行中' : !e.registrationOpen ? '报名截止' : full ? '已满额' : '报名中'
  const actionText = ended ? '查看记录' : e.myConfirmationState==='pending' ? '查看变更' : e.myRegistration==='confirmed' ? '我的安排' : e.myRegistration || !e.registrationOpen ? '查看详情' : full ? '加入候补' : '报名'
  return { ...e, day, dayKey, fullDay:valid?wall.slice(0,4)+'年'+day:day, month, dateNumber, clock, clockRange, badge, actionText, tone: ended ? 'muted' : full || e.myRegistration === 'waiting' ? 'warm' : 'green', countText: `${e.confirmed}${e.capacity ? ' / ' + e.capacity : ''} 人参加`, ownerName:e.card?.ownerName||e.capabilities?.ownerName||'', ownerInitial:initial(e.card?.ownerName||e.capabilities?.ownerName||''), ownerAvatar:e.card?.ownerAvatarUrl||e.ownerAvatarUrl||'', faces:(e.card?.faces||[]).map(f=>({...f,initial:initial(f.name)})) }
}
export function errorText(error: unknown): string { return error instanceof Error ? error.message : '读取失败，请重试' }
export function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16) })
}
