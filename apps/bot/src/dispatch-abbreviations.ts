import { dirname, join } from 'node:path';
import type { QQBotAPI } from './api';
import { AbbreviationDelivery } from './abbreviation-delivery';
import { AbbreviationLookup, type AbbreviationRequest } from './abbreviations';
import type { BotDispatchReply } from './dispatch';
import type { DispatchConfig } from './dispatch-types';
import { checkAbort } from './lifecycle';
import type { BotObserver } from './observability';
import { reference } from './protocol';
import { BotMaskLoader } from './word-mask';

/** Loaded only for abbreviation replies, retaining one dictionary/cache owner. */
export class BotAbbreviationService {
  readonly #lookup:AbbreviationLookup;readonly #delivery:AbbreviationDelivery;
  constructor(config:DispatchConfig,readonly options:{observer:BotObserver;request?:AbbreviationRequest}){
    const loader=new BotMaskLoader({extraFile:config.sensitiveWordsFile||undefined}),loadMask=()=>loader.load();
    this.#lookup=new AbbreviationLookup({loadMask,request:options.request,observer:options.observer});
    this.#delivery=new AbbreviationDelivery(join(dirname(config.database),'bot-abbreviation-results'),{loadMask,pageBytes:config.abbreviationPageBytes,observer:options.observer});
  }
  close(){this.#lookup.close();}
  async reply(request:BotDispatchReply,api:Pick<QQBotAPI,'replyGroup'>,signal:AbortSignal,beforeSend:()=>void,storageScope?:string){
    const {group,argument,msgId,eventId}=request;
    let page=await this.#delivery.continuation(storageScope??group,argument,signal);
    if(!page)page={text:await this.#lookup.answer(argument,signal)};
    checkAbort(signal);
    // No source/quote previews. The delivery service remasks under latest rules.
    this.options.observer.event('reply_prepared',{command:'缩写',group_ref:reference(group),text_hash:reference(String(page.text))});
    beforeSend();await this.#delivery.send(api,group,page,{msgId,eventId,signal,beforeSend,storageScope});
  }
}
