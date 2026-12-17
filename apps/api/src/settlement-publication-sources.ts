import type {EventRow} from './activity-arrangements';
import type {Invoice} from './settlement-calculation';
import type {settlementDetail,SettlementUser} from './settlement-context';
import type {ResolvedPaymentCode} from './payment-codes';

/** Explicit business writes; callers retain the original publication algorithm. */
export interface SettlementPublicationSources {
  detail():ReturnType<typeof settlementDetail>;
  bill():{total_cents:number}|undefined;
  history(version:number,snapshot:Invoice,stamp:string,user:SettlementUser,kind:string,fields:string):void;
  insertDetail(version:number,json:string):void;
  attachCodes(version:number,codes:ResolvedPaymentCode[],now:Date):void;
  insertReceipt(version:number,itemId:string,raw:Buffer,now:Date):void;
  saveBill(snapshot:Invoice,stamp:string):void;
  insertExpense(id:string,json:string,occurredAt:string,user:SettlementUser,stamp:string):void;
  audit(event:EventRow,user:SettlementUser,action:string,before:unknown,after:unknown,reason:string,stamp:string):void;
  recipients():{manager_id:string}[];
  notify(userId:string,title:string,version:number,stamp:string):void;
  current():EventRow;
}
