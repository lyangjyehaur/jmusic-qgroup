import {type DB,type GroupContext} from '@qgroup/database';
import type {BotPolicy} from '@qgroup/contracts';
import type {ActivityBotDefaults} from '../../api/src/activity-bot';
import {groupDeliverySkipReason,prepareGroupDeliveryPayload} from '../../api/src/group-bot-delivery-plan';
import {ownsGroupOutbox,type GroupOutboxRow} from './group-outbox-store';
function claimed(db:DB,context:GroupContext,row:GroupOutboxRow){
 if(context.authority!=='bot'||context.groupId!==row.group_id)throw Error('Group outbox authority mismatch');
 return ownsGroupOutbox(db,row);
}
export function groupOutboxSkipReason(db:DB,context:GroupContext,row:GroupOutboxRow,policy:BotPolicy,now:Date){
 if(!claimed(db,context,row))return '投遞工作已取消或領取權威已失效';
 return groupDeliverySkipReason(db,context,row,policy,now);
}
export function prepareGroupOutboxPayload(db:DB,context:GroupContext,row:GroupOutboxRow,policy:BotPolicy,now:Date,defaults:ActivityBotDefaults){
 if(!claimed(db,context,row))throw Error('Group outbox claim lost');
 return prepareGroupDeliveryPayload(db,context,row,policy,now,defaults);
}
