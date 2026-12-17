import {registerBlockedVisits} from './blocked-visits';
import {registerGroupAdmissionHooks} from './group-admission-hooks';
import {createGroupAdmission,type GroupAdmissionOptions} from './group-admission';
import {originalAdmissionScope} from './group-original-admission-scope';
import {originalGroupSource} from './group-original-source';
import {createOriginalGroupAdministration} from './group-original-administration';
import {originalActivityAccessMusicGate} from './group-original-activity-access';
import {assertGroupSchema,GROUP_SCHEMA_VERSION} from '@qgroup/database';
import {createApplicationHost,registerApplicationRequests,registerApplicationHealth,registerApplicationFrontend,type HttpApplicationOptions} from './http-application';
import {createGroupApplicationServices,type GroupServiceOptions} from './group-application-services';
import {registerGroupApplicationRoutes,type GroupRouteOptions} from './group-routes';
import {createSecurity} from './security';
import {registerAuth} from './auth';
import {registerAccountDevices} from './account-devices';
import {registerPrivacyConsent} from './privacy-consent';
import {registerPersonalSongs} from './personal-songs';
import {registerPaymentCodeLibrary} from './payment-codes';
import {paymentCodeSourceForSchema} from './group-payment-library';
import {registerAnimePosters} from './anime-poster';
import type {QQProvider} from './qq-provider';
import {registerPublicAPI} from './public-api';
import {createOriginalPublicSource} from './group-original-public-source';

export interface GroupAppOptions extends HttpApplicationOptions,GroupRouteOptions,GroupServiceOptions {
 groupAdmission?:GroupAdmissionOptions;
 now?:()=>Date;csrfSecret?:string;qq?:QQProvider;publicAPIKeys?:()=>string;animePosterFetcher?:typeof fetch;animePosterTransform?:(filename:string)=>Promise<Buffer>;
 songSearch?:Parameters<typeof registerPersonalSongs>[4];songArtwork?:Parameters<typeof registerPersonalSongs>[5];
}
/** Complete schema 22 application assembly. Storage is prepared offline;
 * construction never migrates it or starts a network listener. */
export function createGroupApplication(options:GroupAppOptions){
 const {db}=options;assertGroupSchema(db);
 const now=options.now??(()=>new Date()),origin=new URL(options.origin).origin,admission=createGroupAdmission(db,options.groupAdmission,now),applies=originalAdmissionScope(db);
 if(options.groupAdmission&&(options.qq?.clientId!==options.groupAdmission.clientId||!originalGroupSource(db)))throw Error('Group admission requires the original source and bound QQ login application');
 const security=createSecurity(db,origin,now,options.csrfSecret,admission,applies),services=createGroupApplicationServices(db,security,now,{...options,membershipSnapshot:admission.snapshot}),app=createApplicationHost({...options,originalMusicAccess:request=>{if(originalAdmin)originalActivityAccessMusicGate(db,originalAdmin.binding,security,request);}});
 const originalAdmin=createOriginalGroupAdministration(db,security,origin,now,options.adminCredentialHash,()=>services.backups);
 const recordBlockedLogin=registerBlockedVisits(app,db,security,now);
 registerGroupAdmissionHooks(app,db,security,admission,{applies,adminAuthority:async request=>{if(!originalAdmin)throw Error('No original administration');await originalAdmin.binding.onRequest(request);originalAdmin.admin.authority(request);},publicAPIKeys:options.publicAPIKeys??(()=>process.env.KANBAN_PUBLIC_API_KEYS??'')});
 services.attach(app);
 const originalPublicSource=createOriginalPublicSource(db);
 if(originalPublicSource)registerPublicAPI(app,db,now,options.publicAPIKeys??(()=>process.env.KANBAN_PUBLIC_API_KEYS??''),services.guard,originalPublicSource);
 app.register(async function routes(app){
  registerApplicationRequests(app,services.guard);
  registerApplicationHealth(app,options,GROUP_SCHEMA_VERSION);
  registerAuth(app,db,security,now,options.qq,services.musicClaims,recordBlockedLogin);
  registerAccountDevices(app,db,security,now);
  registerPrivacyConsent(app,db,security,now);
  registerPersonalSongs(app,db,security,now,options.songSearch,options.songArtwork,options.playlistParser);
  registerPaymentCodeLibrary(app,db,security,now,paymentCodeSourceForSchema(db));
  registerAnimePosters(app,options.animePosterFetcher,{db,transform:options.animePosterTransform});
  registerGroupApplicationRoutes(app,db,security,now,{...options,qqProfileClientId:options.qq?.clientId??options.qqProfileClientId,musicQQClient:options.qq?.clientId??options.qqProfileClientId},services,admission);
  await registerApplicationFrontend(app,options);
 });
 return {app,services};
}
