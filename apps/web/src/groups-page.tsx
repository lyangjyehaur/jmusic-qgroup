import {useQuery} from '@tanstack/react-query';
import {Link,useSearchParams} from 'react-router-dom';
import {accountSessionQuery} from './page-session';
import {scopedHttp} from './http';
import {LoadingNotice,ErrorNotice,EmptyNotice} from './notices';
import {groupPagePath} from '@qgroup/domain/group-navigation';
export function GroupsPage(){
 const account=useQuery(accountSessionQuery),[params]=useSearchParams();
 const groups=useQuery({queryKey:['authorized-groups',account.data?.scope],enabled:!!account.data?.authenticated,staleTime:0,queryFn:({signal})=>scopedHttp(account.data!).requestContract('GET /api/v2/me/groups',{signal}),retry:false});
 const requested=params.get('returnTo'),returnTo=requested?.startsWith('/')&&!requested.startsWith('//')&&!/[\\\u0000-\u0020]/.test(requested)&&!requested.startsWith('/g/')?requested:'/activities';
 return <main id="main" className="main"><h1>群空間</h1>{account.isPending||account.data?.authenticated&&(groups.isPending||groups.isFetching)?<LoadingNotice>正在確認群資格…</LoadingNotice>:account.error||groups.error?<ErrorNotice>無法讀取群空間，請重新整理。</ErrorNotice>:!account.data?.authenticated?<ErrorNotice actions={<Link to={'/login?returnTo='+encodeURIComponent('/groups?returnTo='+encodeURIComponent(returnTo))}>登入</Link>}>請登入有群資格的帳號。</ErrorNotice>:!groups.data?.groups.length?<EmptyNotice>目前帳號沒有可存取的群空間。</EmptyNotice>:<ul>{groups.data.groups.map(group=><li key={group.id}><Link to={groupPagePath(group.id,returnTo)}>{group.name}</Link></li>)}</ul>}</main>;
}
