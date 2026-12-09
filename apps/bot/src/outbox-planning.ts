import { botContentProblem,botHasUnapprovedLink,botLength,botReplaceButtonLinks,botStrip,renderBotLinkKeyboard } from '@qgroup/domain';
import { object,type APIObject } from './protocol';
export { reminderKinds,outboxPayload,outboxSkipReason } from '../../api/src/bot-delivery-rules';
export { deliveryContext,prepareOutboxPayload } from '../../api/src/bot-delivery-plan';
const notificationLinks:Record<string,string>={
  activity_published:'查看安排并报名',formation_confirmed:'查看活动',
  conditions_changed:'核对新版安排',event_started:'查看活动',event_finished:'查看结算',
  event_cancelled:'查看款项',deadline_reminder:'查看安排并报名',estimated_over_reminder:'管理活动',
  registration_paused:'查看报名',registration_resumed:'查看报名',
  registration_added:'查看报名名单',registration_changed:'查看报名名单',
  ownership_changed:'查看活动',finance_closed:'查看账本',finance_reopened:'查看账本',settlement_updated:'查看结算',
};
/** Older API producers may omit keyboards. Use only their frozen entrance;
 * never reconstruct a notification's facts or destination from the current event.
 * Existing buttons keep their IDs and actions; only a missing entrance is added.
 */
export function withNotificationButtons(payload:APIObject,kind:string,enabled:boolean):APIObject {
  if(!enabled||(payload.msg_type??0)!==0
    ||!Object.hasOwn(notificationLinks,kind)||!object(payload._template_context))return payload;
  const url=payload._template_context.url;
  if(typeof url!=='string'||!url)return payload;
  const entrance=renderBotLinkKeyboard([[notificationLinks[kind]!,url]]);
  if(payload.keyboard===undefined)return {...payload,keyboard:entrance};
  const keyboard=payload.keyboard;
  // Do not repair malformed keyboards or exceed platform limits. Validation
  // and the body link fallback remain the existing delivery path's responsibility.
  if(!object(keyboard)||!object(keyboard.content)||!Array.isArray(keyboard.content.rows))return payload;
  const rows=keyboard.content.rows;
  if(rows.length>5||rows.some(row=>!object(row)||!Array.isArray(row.buttons)||row.buttons.length>2))return payload;
  const buttons=rows.flatMap(row=>row.buttons) as unknown[];
  if(buttons.some(button=>!object(button)||!object(button.action)))return payload;
  if(buttons.some(button=>object(button)&&object(button.action)&&button.action.type===0&&button.action.data===url)
    ||buttons.length>=10)return payload;
  const button=entrance.content.rows[0]!.buttons[0]!;
  let id='notification-entrance';
  while(buttons.some(existing=>object(existing)&&existing.id===id))id+='-url';
  button.id=id;button.render_data.style=buttons.length?0:1;
  const last=rows.at(-1);
  const merged=last&&last.buttons.length<2
    ?[...rows.slice(0,-1),{...last,buttons:[...last.buttons,button]}]
    :[...rows,{buttons:[button]}];
  if(merged.length>5)return payload;
  return {...payload,keyboard:{...keyboard,content:{...keyboard.content,rows:merged}}};
}
export function outboxBody(
  payload: APIObject,
  markdown: boolean,
  hosts: readonly string[],
  replaceButtonLinks=false,
): { body: APIObject; problem?: undefined } | { problem: string; body?: undefined } {
  let body: APIObject = { msg_type: payload.msg_type ?? 0 };
  const rich = payload.markdown_text;
  if (body.msg_type === 0 && markdown && typeof rich === 'string' && !botContentProblem(rich, hosts))
    body = { msg_type: 2, markdown: { content: rich } };
  else if (body.msg_type === 0) {
    const text = payload.text;
    if (typeof text !== 'string' || !botStrip(text)) return { problem: '文字内容为空，拒绝发送' };
    if (/[\x00-\x08\x0b-\x1f]/.test(text)) return { problem: '文字含控制字符，拒绝发送' };
    if (botLength(text) > 4000) return { problem: '文字超过 4000 字，拒绝发送' };
    if (botHasUnapprovedLink(text, hosts)) return { problem: '文字含未报备域名，拒绝发送' };
    body.content = text;
  } else {
    const extra = Object.fromEntries(
      Object.entries(payload).filter(([key]) =>
        ['content', 'media', 'file_info', 'markdown', 'image'].includes(key),
      ),
    );
    if (object(payload._settlement_image)) body.media = { settlement_image: payload._settlement_image.kind };
    else if (Object.keys(extra).length) Object.assign(body, extra);
    else return { problem: '非文字消息缺少内容字段，拒绝发送' };
  }
  if (payload.keyboard) {
    if (
      !object(payload.keyboard) ||
      !object(payload.keyboard.content) ||
      !Array.isArray(payload.keyboard.content.rows)
    )
      return { problem: '按钮格式无效，拒绝发送' };
    for (const row of payload.keyboard.content.rows) {
      if (!object(row) || !Array.isArray(row.buttons)) return { problem: '按钮格式无效，拒绝发送' };
      for (const button of row.buttons) {
        if (!object(button) || !object(button.action)) return { problem: '按钮格式无效，拒绝发送' };
        if (button.action.type === 0 && botHasUnapprovedLink(String(button.action.data ?? ''), hosts))
          return { problem: '按钮含未报备域名，拒绝发送' };
      }
    }
    body.keyboard = payload.keyboard;
    if(replaceButtonLinks&&body.msg_type===2&&object(body.markdown)&&typeof body.markdown.content==='string')
      body.markdown={...body.markdown,content:botReplaceButtonLinks(body.markdown.content,payload.keyboard)};
  }
  return { body };
}
