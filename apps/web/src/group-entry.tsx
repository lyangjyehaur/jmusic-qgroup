import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useParams,Link,useLocation,Navigate} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {GroupId,type Viewer} from '@qgroup/contracts';
import {parseGroupPagePath,isSharedAccountPage} from '@qgroup/domain/group-navigation';
import {createGroupClient} from './group-client';
import {createGroupPageServices} from './group-page-http';
import {readGroupPageBootstrap,activityPageTarget,type GroupPageBootstrap} from './group-page-bootstrap';
import {GroupPageContext} from './group-page-context';
import {PageSessionContext,accountSessionQuery} from './page-session';
import {ErrorNotice,LoadingNotice} from './notices';
import {Failure} from './shared';
import {Layout} from './layout';
import {ApiError} from './api-errors';
import { PageLoading } from './page-loading';
import { isBetaPath } from './beta-navigation';

/** The outer cache contains only bootstrap reads. Every mounted group owns a
 * separate client, page tree and cache, including retained background pages. */
export function GroupEntry(){
 const {groupId=''}=useParams(),location=useLocation(),path=parseGroupPagePath(location.pathname)?.path??'/',shared=isSharedAccountPage(path);
 const parsed=GroupId.safeParse(groupId),account=useQuery({...accountSessionQuery,refetchInterval:30000}),outer=useQueryClient();
 const target=activityPageTarget(path);
 // Recheck a denied admission when its destination changes. Once membership
 // is confirmed, ordinary navigation keeps the same page owner and cache.
 const lookupIdentity=[account.data?.scope,account.data?.csrf,groupId].join(':'),lookup=useRef({identity:lookupIdentity,path,member:false});
 if(lookup.current.identity!==lookupIdentity||!lookup.current.member&&lookup.current.path!==path)lookup.current={identity:lookupIdentity,path,member:false};
 const memberOptions={queryKey:['group-membership',account.data?.scope,account.data?.csrf,groupId,lookup.current.path],queryFn:async({signal}:{signal:AbortSignal})=>{
  const viewer=account.data!,client=createGroupClient({groupId,account:viewer});
  try{return await client.http.requestContract('GET /api/v2/groups/:groupId/session',{params:{groupId},signal,cache:'no-store'});}finally{client.close();}
 },enabled:parsed.success&&!!account.data?.authenticated&&!shared,staleTime:0,structuralSharing:false,refetchOnWindowFocus:'always' as const,refetchInterval:30000,retry:false};
 const member=useQuery(memberOptions),membership=member.isError?undefined:member.data,entryPath=membership&&!target?.token?'member':path;
 lookup.current.member=!!membership;
 const current=useRef({groupId,entryPath,scope:account.data?.scope,csrf:account.data?.csrf});current.current={groupId,entryPath,scope:account.data?.scope,csrf:account.data?.csrf};
 const read=async(viewer:Viewer,signal?:AbortSignal,known?:{session?:typeof member.data})=>{
  const client=createGroupClient({groupId,account:viewer,assertCurrent:()=>{const next=current.current;if(next.groupId!==groupId||next.entryPath!==entryPath||next.scope!==viewer.scope||next.csrf!==viewer.csrf)throw Error('帳號或群範圍已變更');}});
  try{return await readGroupPageBootstrap(client,viewer,entryPath==='member'?'/activities':path,signal,known);}finally{client.close();}
 };
 const membershipReady=!account.data?.authenticated||!member.isPending;
 const options={queryKey:['group-entry',account.data?.scope,account.data?.csrf,groupId,entryPath,membership?.scope,membership?.musicEpoch],queryFn:({signal}:{signal:AbortSignal})=>read(account.data!,signal,{session:membership}),enabled:parsed.success&&!!account.data&&!shared&&membershipReady&&(!member.error||member.error instanceof ApiError&&member.error.status===404),staleTime:0,structuralSharing:false,refetchOnWindowFocus:'always' as const,refetchInterval:30000,retry:false};
 const group=useQuery(options);
 if(!parsed.success)return <main className="main"><ErrorNotice>群連結不完整。</ErrorNotice></main>;
 if(shared)return <Navigate replace to={path+location.search+location.hash}/>;
 if(account.isPending||!membershipReady)return isBetaPath(path) ? <PageLoading message="正在確認群空間…"/> : <main className="main"><LoadingNotice>正在確認群空間…</LoadingNotice></main>;
 if(account.error)return <main className="main"><Failure error={account.error} retry={()=>void account.refetch()}/></main>;
 if(member.error&&!(member.error instanceof ApiError&&member.error.status===404))return <main className="main"><Failure error={member.error} retry={()=>void member.refetch()}/></main>;
 if(group.isPending)return isBetaPath(path) ? <PageLoading message="正在確認群空間…"/> : <main className="main"><LoadingNotice>正在確認群空間…</LoadingNotice></main>;
 if(group.error||!group.data)return <main className="main">{group.error instanceof ApiError&&[401,404].includes(group.error.status)?<ErrorNotice actions={<>{!account.data?.authenticated&&<Link to={'/login?returnTo='+encodeURIComponent(location.pathname+location.search+location.hash)}>登入</Link>}<Link to="/groups">選擇群空間</Link></>}>找不到群空間或沒有存取權限。</ErrorNotice>:<Failure error={group.error??Error('群資料無法讀取')} retry={()=>void group.refetch()}/>}</main>;
 const identity=[groupId,account.data!.scope,account.data!.csrf,group.data.entryKey,group.data.authorityScope,group.data.session?.scope,group.data.session?.musicEpoch].join(':');
 return <GroupPage key={identity} groupId={groupId} account={account.data!} bootstrap={group.data} refresh={async()=>{
  const fresh=await outer.fetchQuery({...accountSessionQuery,staleTime:0});
  if(fresh.scope!==account.data!.scope||fresh.csrf!==account.data!.csrf)throw Error('帳號已變更');
  const next=await read(fresh);
  // Publish fresh admission/membership to the outer owner before retiring the
  // old page. A completed claim can open its profile without waiting for polling.
  if(next.session)outer.setQueryData(memberOptions.queryKey,next.session);
  outer.setQueryData(options.queryKey,next);return {account:fresh,bootstrap:next};
 }}/>
}
function GroupPage({groupId,account,bootstrap,refresh}:{groupId:string;account:Viewer;bootstrap:GroupPageBootstrap;refresh:()=>Promise<{account:Viewer;bootstrap:GroupPageBootstrap}>}){
 const createOwned=()=>{const page=createGroupPageServices({groupId,account,bootstrap,refresh}),client=new QueryClient({defaultOptions:{queries:{retry:false,structuralSharing:false}}});client.setQueryData(['session'],page.viewer);return {page,client,key:crypto.randomUUID()};};
 const [owned,setOwned]=useState(createOwned),{page,client}=owned;
 useLayoutEffect(()=>{
  // A development remount gets fresh services; retired clients stay retired.
  const current=owned.page.isActive()?owned:createOwned();if(current!==owned)setOwned(current);
  return()=>{current.page.close();void current.client.cancelQueries();current.client.clear();};
 },[]);
 useEffect(()=>{if(bootstrap.mode!=='member')return;try{localStorage.setItem('qgroup:preferred-group:'+account.scope,page.client.id);}catch{/* Preference failure does not change authority. */}},[account.scope,page,bootstrap.mode]);
 const sessionQuery={...accountSessionQuery,queryFn:()=>page.http.requestContract('GET /api/v2/session',{})};
 return <GroupPageContext.Provider value={page}><PageSessionContext.Provider value={sessionQuery}><QueryClientProvider key={owned.key} client={client}><Layout/></QueryClientProvider></PageSessionContext.Provider></GroupPageContext.Provider>;
}
