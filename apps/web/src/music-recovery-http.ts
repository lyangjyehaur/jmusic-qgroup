import type {Viewer,QQStart} from '@qgroup/contracts';
import type {z} from 'zod';
import {authHttp} from './auth-session';
import {pageBinding} from './page-binding';
/** Claim authorization is account-scoped, with the original group explicitly
 * bound to the captured page. It is not a group registration request. */
export function startMusicRecoveryAuthorization(viewer:Viewer,input:Omit<z.input<typeof QQStart>,'musicClaimGroupId'|'musicClaimId'>&{musicClaimId:string},signal?:AbortSignal){
 const page=pageBinding(viewer);page?.assertCurrent();
 return (page?.client.http??authHttp(viewer)).requestContract('POST /api/v2/auth/qq/start',{body:{...input,...page?{musicClaimGroupId:page.client.id}:{}},signal});
}
