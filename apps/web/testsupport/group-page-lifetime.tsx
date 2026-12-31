import '../src/initial-styles';
import {StrictMode,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {createMemoryRouter,RouterProvider} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {GroupEntry} from '../src/group-entry';
import {useGroupPage} from '../src/group-page-context';
import {usePageSessionQuery} from '../src/page-session';
import {Link,useLocation,Routes,Route} from '../src/router';
import {pageBinding} from '../src/page-binding';
import {openDraft,saveDraft,listDurableDrafts,listDurableVersions,clearDurableDrafts,clearDurableGroupDrafts,discardDraft} from '../src/draft-store';
import {encodePageDraft} from '../src/page-draft';
import {GroupSwitcher} from '../src/group-switcher';
import {AccountProfilePage} from '../src/account-profile';
import {ParticipationSummary} from '../src/participation-summary';
import {OperationToasts} from '../src/operation-toast';
import {PWAProvider} from '../src/pwa';
import {useDurableRecord} from '../src/durable-record';
import {useReviewedDraft} from '../src/reviewed-draft';
import {DraftFeedback} from '../src/draft-feedback';
import {GroupLegacyRecovery} from '../src/group-legacy-recovery';
import {AuthConfirm} from '../src/auth';
import {MusicRecovery} from '../src/music-recovery';
import {ActivityAccessPage} from '../src/activity-access';
import {BetaClaims} from '../src/activity-claims';
import {BetaInvitations} from '../src/activity-invitations';
import BetaActivities from '../src/beta-activities';
import BetaActivityShare from '../src/beta-activity-share';
import BetaInbox from '../src/beta-inbox';
import {KimiActivitiesPage} from '../src/kimi-activities';
import {AdminAccessPage} from '../src/admin-users';
import {z} from 'zod';
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32);
const state={pages:[] as NonNullable<ReturnType<typeof useGroupPage>>[],queryClients:[] as QueryClient[],bindings:[] as (string|undefined)[],router:undefined as ReturnType<typeof createMemoryRouter>|undefined,openDraft,saveDraft,listDurableDrafts,listDurableVersions,clearDurableDrafts,clearDurableGroupDrafts,discardDraft,encodePageDraft,sent:0};
Object.assign(window,{groupLifetime:state});
const probeSchema=z.object({value:z.string(),dirty:z.boolean(),pending:z.object({key:z.string().uuid(),input:z.record(z.string(),z.unknown())}).optional()});
function LegacyProbe(){
 const page=useGroupPage()!,record=useDurableRecord<z.infer<typeof probeSchema>>({key:'qgroup:rebuild:music:v1:'+page.viewer.scope,scope:page.viewer.scope,seed:()=>({value:'',dirty:false}),parse:raw=>probeSchema.parse(JSON.parse(raw)),dirty:value=>value.dirty,pending:value=>!!value.pending});
 return <><input aria-label="原輸入" value={record.value.value} disabled={record.locked} onChange={e=>record.change({value:e.target.value,dirty:true})}/><button disabled={record.locked} onClick={()=>state.sent++}>送出探針</button><DraftFeedback form={record} placement="inline"/></>;
}
function ReviewedLegacyProbe(){
 const page=useGroupPage()!;
 if(!page.viewer.authenticated)throw Error('Member required');
 const record=useReviewedDraft({key:'qgroup:rebuild:music:v1:'+page.viewer.scope,viewer:page.viewer,initial:'',blank:value=>value,valueSchema:z.string(),saveSchema:z.object({label:z.string()}),send:async()=>{state.sent++;},latest:async()=>'',matches:(value,input)=>value===input.label,fromPending:input=>input.label,retryLabel:'重試'});
 return <><input aria-label="原輸入" value={record.draft.value} disabled={record.locked} onChange={e=>record.edit(e.target.value)}/><button disabled={record.locked} onClick={()=>void record.submit({label:record.draft.value})}>送出探針</button><DraftFeedback form={record} placement="inline"/></>;
}
export function Layout(){
 const page=useGroupPage()!,location=useLocation(),session=useQuery(usePageSessionQuery()),client=useQueryClient();
 useEffect(()=>{state.queryClients.push(client);},[client]);
 useEffect(()=>{state.pages.push(page);},[page]);
 useEffect(()=>{state.bindings.push(pageBinding(session.data)?.client.id);},[session.data]);
 const music=useQuery({queryKey:['music'],queryFn:()=>page.http.requestContract('GET /api/v2/me/music',{})});
 if(location.pathname==='/activities'&&new URLSearchParams(window.location.search).has('homeProbe'))return <KimiActivitiesPage/>;
 if(location.pathname.startsWith('/beta/activities'))return <Routes><Route path="beta/activities" element={<BetaActivities/>}/><Route path="beta/activities/:id" element={<BetaActivities/>}/><Route path="beta/activities/:id/claims" element={<BetaActivities overlay={<BetaClaims/>}/>}/><Route path="beta/activities/:id/invitations" element={<BetaActivities overlay={<BetaInvitations/>}/>}/><Route path="beta/activities/:id/share"  element={<BetaActivityShare/>}/></Routes>;
 if(location.pathname==='/beta/inbox')return <BetaInbox/>;
 if(location.pathname==='/admin/access')return <main><AdminAccessPage/></main>;
 if(location.pathname==='/me/music/recover')return <main><MusicRecovery/></main>;
 if(location.pathname==='/me/profile')return <main><AccountProfilePage/></main>;
 if(location.pathname==='/summary'&&session.data)return <main><ParticipationSummary viewer={session.data}/><Link to={'/g/'+b+'/summary'}>切群</Link></main>;
 if(location.pathname==='/legacy-probe')return <main><LegacyProbe/></main>;
 if(location.pathname==='/reviewed-legacy-probe')return <main><ReviewedLegacyProbe/></main>;
 if(location.pathname.includes('/access/')&&page.viewer.authenticated)return <main><Routes><Route path="activities/:id/access/:token" element={<ActivityAccessPage/>}/></Routes></main>;
 if(location.pathname.startsWith('/me/legacy-operation-results'))return <main><GroupLegacyRecovery/></main>;
 return <main><GroupSwitcher/><p data-testid="group">{page.client.id}</p><p data-testid="local">{location.pathname}</p><p data-testid="name">{session.data?.authenticated?session.data.nickname:'guest'}</p><p data-testid="music" data-error={String(music.error)}>{music.isSuccess?'loaded':music.error?'failed':'pending'}</p><Link to={'/g/'+(page.client.id===a?b:a)+'/activities'}>切群</Link><Link to="/music">音樂</Link><Link to="/me/accounts">帳號</Link><button onClick={()=>void session.refetch()}>刷新</button></main>;
}
const router=createMemoryRouter([{path:'/activities',element:<KimiActivitiesPage/>},{path:'/beta/activities',element:<BetaActivities/>},{path:'/auth/confirm',element:<main><AuthConfirm/></main>},{path:'/admin/access',element:<main><AdminAccessPage/></main>},{path:'/g/:groupId/*',element:<GroupEntry/>},{path:'/me/accounts',element:<p>共用帳號</p>}],{initialEntries:[new URLSearchParams(location.search).get('start')??'/g/'+a+'/activities']});state.router=router;
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={new QueryClient()}><OperationToasts/><PWAProvider><RouterProvider router={router}/></PWAProvider></QueryClientProvider></StrictMode>);
