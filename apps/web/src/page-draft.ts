import {draftKeyIdentity} from './group-draft-key';
import {z} from 'zod';
import {GroupId} from '@qgroup/contracts';
import {pageBinding,type PageBinding} from './page-binding';
import type {Viewer} from '@qgroup/contracts';
export const PageDraftEnvelope=z.object({version:z.literal('group_page_draft_v1'),groupId:GroupId,accountScope:z.string().regex(/^[a-f0-9]{64}$/),authorityScope:z.string().regex(/^[a-f0-9]{64}$/),raw:z.string()}).strict();
export const LegacyPageDraftEnvelope=z.object({version:z.literal('legacy_group_page_draft_v1'),groupId:GroupId,accountScope:z.string().regex(/^[a-f0-9]{64}$/),sourceId:z.string().min(1).max(128),sourceDigest:z.string().regex(/^[a-f0-9]{64}$/),namespace:z.literal('rebuild_v2'),raw:z.string()}).strict();
export class LegacyDraftRecoveryRequired extends Error {}
/** Damaged recovery records must not fall through to ordinary blank-form recovery. */
export function isLegacyPageDraft(raw:string|null):boolean {
 if(raw===null)return false;
 try{return JSON.parse(raw)?.version==='legacy_group_page_draft_v1';}
 catch{return /"version"\s*:\s*"legacy_group_page_draft_v1"/.test(raw);}
}
export function encodePageDraft(raw:string,page?:PageBinding){
 if(!page)return raw;page.assertCurrent();return JSON.stringify(PageDraftEnvelope.parse({version:'group_page_draft_v1',groupId:page.client.id,accountScope:page.client.accountScope,authorityScope:page.client.authorityScope,raw}));
}
export function decodePageDraft<T>(raw:string,page:PageBinding|undefined,parse:(raw:string)=>T,pending:(value:T)=>boolean):T {
 if(!page)return parse(raw);page.assertCurrent();
 if(isLegacyPageDraft(raw))throw new LegacyDraftRecoveryRequired('舊操作結果尚未確認；請先唯讀核對原結果，原稿與操作編號已保留');
 const stored=PageDraftEnvelope.parse(JSON.parse(raw));
 if(stored.groupId!==page.client.id||stored.accountScope!==page.client.accountScope)throw Error('原稿的帳號或群組不符');
 const value=parse(stored.raw);
 if(pending(value)&&stored.authorityScope!==page.client.authorityScope)throw Error('原操作的群權限已變更；請保全原稿並核對原結果');
 return value;
}
export function decodeViewerDraft<T>(raw:string,viewer:Viewer,parse:(raw:string)=>T,pending:(value:T)=>boolean){return decodePageDraft(raw,pageBinding(viewer),parse,pending);}

/** Read-only inventory preserves the original authority. It never upgrades a pending operation. */
export function inspectPageDraft(raw:string,key:string,accountScope:string):{raw:string;groupId?:string;authorityScope?:string;recoveryOnly?:true}{
 const identity=draftKeyIdentity(key);
 if(!identity.groupId)return {raw};
 const value=JSON.parse(raw),legacy=LegacyPageDraftEnvelope.safeParse(value),stored=legacy.success?legacy.data:PageDraftEnvelope.parse(value);
 if(stored.groupId!==identity.groupId||stored.accountScope!==accountScope)throw Error('原稿的帳號或群組不符');
 return {raw:stored.raw,groupId:stored.groupId,...'authorityScope' in stored?{authorityScope:stored.authorityScope}:{recoveryOnly:true as const}};
}
export function pageDraftRaw(raw:string,page?:PageBinding){
 if(!page)return raw;page.assertCurrent();const value=JSON.parse(raw),legacy=LegacyPageDraftEnvelope.safeParse(value),stored=legacy.success?legacy.data:PageDraftEnvelope.parse(value);
 if(stored.groupId!==page.client.id||stored.accountScope!==page.client.accountScope)throw Error('原稿的帳號或群組不符');
 return stored.raw;
}
