import {assertGroupSchema,GROUP_SCHEMA_VERSION} from '@qgroup/database';
import {createApplicationHost,registerApplicationRequests,registerApplicationHealth,registerApplicationFrontend,type HttpApplicationOptions} from '../src/http-application';
import {createGroupApplicationServices,type GroupServiceOptions} from '../src/group-application-services';
import {registerGroupApplicationRoutes,type GroupRouteOptions} from '../src/group-routes';
import {createSecurity} from '../src/security';
import {registerAuth} from '../src/auth';
import {registerAccountDevices} from '../src/account-devices';
import {registerPrivacyConsent} from '../src/privacy-consent';
import {registerPersonalSongs} from '../src/personal-songs';
import {registerPaymentCodeLibrary} from '../src/payment-codes';
import {paymentCodeSourceForSchema} from '../src/group-payment-library';
import {registerAnimePosters} from '../src/anime-poster';
import type {QQProvider} from '../src/qq-provider';

export interface GroupAppOptions extends HttpApplicationOptions,GroupRouteOptions,GroupServiceOptions {
 now?:()=>Date;csrfSecret?:string;qq?:QQProvider;animePosterFetcher?:typeof fetch;animePosterTransform?:(filename:string)=>Promise<Buffer>;
 songSearch?:Parameters<typeof registerPersonalSongs>[4];songArtwork?:Parameters<typeof registerPersonalSongs>[5];
}
/** Integration/rehearsal bootstrap only. The native entry and createApp still
 * refuse schema 20; this is not a release flag or a production environment mode. */
export function createGroupRehearsalApp(options:GroupAppOptions){
 const {db}=options;assertGroupSchema(db);
 const now=options.now??(()=>new Date()),origin=new URL(options.origin).origin,security=createSecurity(db,origin,now,options.csrfSecret),services=createGroupApplicationServices(db,security,now,options),app=createApplicationHost(options);
 services.attach(app);
 app.register(async function routes(app){
  registerApplicationRequests(app,services.guard);
  registerApplicationHealth(app,options,GROUP_SCHEMA_VERSION);
  registerAuth(app,db,security,now,options.qq,services.musicClaims);
  registerAccountDevices(app,db,security,now);
  registerPrivacyConsent(app,db,security,now);
  registerPersonalSongs(app,db,security,now,options.songSearch,options.songArtwork,options.playlistParser);
  registerPaymentCodeLibrary(app,db,security,now,paymentCodeSourceForSchema(db));
  registerAnimePosters(app,options.animePosterFetcher,{db,transform:options.animePosterTransform});
  registerGroupApplicationRoutes(app,db,security,now,{...options,musicQQClient:options.qq?.clientId??options.qqProfileClientId},services);
  await registerApplicationFrontend(app,options);
 });
 return {app,services};
}
