import {StrictMode,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {createMemoryRouter,RouterProvider} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';
import {GroupEntry} from '../src/group-entry';
import {useGroupPage} from '../src/group-page-context';
import {usePageSessionQuery} from '../src/page-session';
import {Link,useLocation} from '../src/router';
import {pageBinding} from '../src/page-binding';
import {openDraft,saveDraft,listDurableDrafts,clearDurableDrafts} from '../src/draft-store';
import {encodePageDraft} from '../src/page-draft';
import {GroupSwitcher} from '../src/group-switcher';
import {AccountProfilePage} from '../src/account-profile';
import {OperationToasts} from '../src/operation-toast';
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32);
const state={pages:[] as NonNullable<ReturnType<typeof useGroupPage>>[],bindings:[] as (string|undefined)[],router:undefined as ReturnType<typeof createMemoryRouter>|undefined,openDraft,saveDraft,listDurableDrafts,clearDurableDrafts,encodePageDraft};
Object.assign(window,{groupLifetime:state});
export function Layout(){
 const page=useGroupPage()!,location=useLocation(),session=useQuery(usePageSessionQuery());
 useEffect(()=>{state.pages.push(page);},[page]);
 useEffect(()=>{state.bindings.push(pageBinding(session.data)?.client.id);},[session.data]);
 const music=useQuery({queryKey:['music'],queryFn:()=>page.http.requestContract('GET /api/v2/me/music',{})});
 if(location.pathname==='/me/profile')return <main><AccountProfilePage/></main>;
 return <main><GroupSwitcher/><p data-testid="group">{page.client.id}</p><p data-testid="local">{location.pathname}</p><p data-testid="name">{session.data?.authenticated?session.data.nickname:'guest'}</p><p data-testid="music" data-error={String(music.error)}>{music.isSuccess?'loaded':music.error?'failed':'pending'}</p><Link to={'/g/'+(page.client.id===a?b:a)+'/activities'}>切群</Link><Link to="/music">音樂</Link><Link to="/me/accounts">帳號</Link><button onClick={()=>void session.refetch()}>刷新</button></main>;
}
const router=createMemoryRouter([{path:'/g/:groupId/*',element:<GroupEntry/>},{path:'/me/accounts',element:<p>共用帳號</p>}],{initialEntries:[new URLSearchParams(location.search).get('start')??'/g/'+a+'/activities']});state.router=router;
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={new QueryClient()}><OperationToasts/><RouterProvider router={router}/></QueryClientProvider></StrictMode>);
