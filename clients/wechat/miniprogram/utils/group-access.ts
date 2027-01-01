import { Viewer } from './models'
export function groupAccessMessage(viewer: Viewer): string {
 if(viewer.boardRequired)return '请先建立或加入看板，再查看活动与看板内喜好。'
 if (!viewer.groupAccess || viewer.groupAccess.mode !== 'enforce' || viewer.groupAccess.allowed) return ''
 if (!viewer.authenticated) return '请先微信登录，再绑定已确认群资格的网站账号。'
 const messages: Record<string, string> = {
  qq_required: '当前网站账号尚未绑定群内 QQ。请在网站使用同一账号绑定入群的 QQ，再重新核对。',
  pending: '群资格尚未确认。请用已绑定的 QQ 在群里发送一条消息，再重新核对。',
  removed: '已离开群组。重新入群后，请用同一 QQ 在群里发送一条消息，再重新核对。',
  unavailable: '暂时无法核对群资格，请稍后重试；已有授权会保留。',
  conflict: 'QQ 身份资料有冲突，请联系群管理员核对当前网站账号。',
 }
 return messages[viewer.groupAccess.state] || '群资格尚未确认，请在网站核对当前账号后重试。'
}
