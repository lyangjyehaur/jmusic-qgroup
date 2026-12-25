import {useQuery} from '@tanstack/react-query';
import {Navigate,useLocation,Link} from 'react-router-dom';
import {groupPagePath} from '@qgroup/domain/group-navigation';
import type {Viewer} from '@qgroup/contracts';
import {scopedHttp} from './http';
import {LoadingNotice,ErrorNotice} from './notices';
export {isSharedAccountPage} from '@qgroup/domain/group-navigation';
export function legacyActivityTarget(pathname:string,search:string){
 const activity=/^\/(?:beta\/)?activities\/([^/]+)(?:\/(access|invitations|delegation|claims)\/([A-Za-z0-9_-]{32}))?/.exec(pathname),poll=/^\/time-polls\/([^/]+)/.exec(pathname),params=new URLSearchParams(search);
 if(activity&&!['new','participation'].includes(activity[1]!)&&!(pathname.startsWith('/beta/')&&activity[1]==='drafts'))return {kind:'activity' as const,id:decodeURIComponent(activity[1]!),...activity[2]?{purpose:{access:'access_accept',invitations:'roster_accept',delegation:'delegation_accept',claims:'claim_request'}[activity[2]!] as 'access_accept'|'roster_accept'|'delegation_accept'|'claim_request',token:activity[3]}:{}};
 if(poll&&poll[1]!=='new')return {kind:'poll' as const,id:decodeURIComponent(poll[1]!)};
 const resources:[RegExp,'profile'|'entry'|'shout'|'anime'][]=[[/^\/people\/shouts\/([^/]+)(?:\/|$)/,'shout'],[/^\/(?:music\/entries|me\/music\/entries)\/([^/]+)(?:\/|$)/,'entry'],[/^\/anime\/([^/]+)(?:\/|$)/,'anime'],[/^\/people\/([^/]+)(?:\/|$)/,'profile']];
 for(const [pattern,kind] of resources){const match=pattern.exec(pathname);if(match&&!['new','history','matches','circles','shouts','anime'].includes(match[1]!))return {kind,id:decodeURIComponent(match[1]!)};}
 const reference=pathname==='/activities/new'?params.get('copyFrom'):pathname==='/tools/room-lab'?params.get('eventId'):pathname==='/inbox'?params.get('event'):null;
 return reference?{kind:'activity' as const,id:reference}:null;
}
export function LegacyGroupEntry({viewer}:{viewer:Viewer}){
 const location=useLocation(),returnTo=location.pathname+location.search+location.hash;
 const query=useQuery({queryKey:['legacy-group-entry',viewer.scope,returnTo],staleTime:0,retry:false,queryFn:async({signal})=>{
  const resource=legacyActivityTarget(location.pathname,location.search),http=scopedHttp(viewer);
  if(resource){const result=await http.requestContract('GET /api/v2/navigation/resource',{query:resource,signal});return groupPagePath(result.groupId,returnTo);}
  if(!viewer.authenticated)return '/groups?returnTo='+encodeURIComponent(returnTo);
  const {groups}=await http.requestContract('GET /api/v2/me/groups',{signal});let preferred:string|null=null;try{preferred=localStorage.getItem('qgroup:preferred-group:'+viewer.scope);}catch{/* No preference is required. */}
  const group=groups.length===1?groups[0]:groups.find(group=>group.id===preferred);return group?groupPagePath(group.id,returnTo):'/groups?returnTo='+encodeURIComponent(returnTo);
 }});
 if(query.isPending||query.isFetching)return <main className="main"><LoadingNotice>正在確認群空間…</LoadingNotice></main>;
 if(query.error)return <main className="main"><ErrorNotice actions={<Link to={'/groups?returnTo='+encodeURIComponent(returnTo)}>選擇群空間</Link>}>找不到資源或沒有存取權限。</ErrorNotice></main>;
 return <Navigate replace to={query.data}/>;
}
