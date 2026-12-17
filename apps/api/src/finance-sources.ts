import type {EventRow} from './activity-arrangements';
import type {FinanceContextSources} from './finance-context';

export type FinanceUser={id:string;nickname:string};
/** The original algorithm receives explicit data operations, never a SQL adapter. */
export interface FinanceCommandSources extends FinanceContextSources {
 identityExists(id:string):boolean;
 insertEntry(eventId:string,user:FinanceUser,id:string,kind:string,json:string,occurredAt:string,stamp:string,source:string|null,reversal:string|null):void;
 insertReport(eventId:string,user:FinanceUser,id:string,json:string,stamp:string):void;
 insertDecision(eventId:string,user:FinanceUser,reportId:string,decision:string,reason:string,stamp:string):void;
 audit(event:EventRow,user:FinanceUser,action:string,before:unknown,after:unknown,reason:string,stamp:string,serialize:(value:unknown)=>string|undefined):void;
 recipientRoles(eventId:string):{user_id:string}[];
 manager(eventId:string,personId:string):string|undefined;
 reporter(eventId:string,reportId:string):string;
 notify(eventId:string,userId:string,message:string,stamp:string):void;
 current(eventId:string):EventRow;
}
