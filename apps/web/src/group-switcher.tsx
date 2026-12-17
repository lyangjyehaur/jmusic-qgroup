import {useQuery} from '@tanstack/react-query';
import {useCallback} from 'react';
import {Link} from './router';
import {useGroupPage} from './group-page-context';
import {PopupMenu} from './kimi-ui';
import {LoadingNotice,ErrorNotice} from './notices';
import {groupPagePath} from '@qgroup/domain/group-navigation';
export function GroupSwitcher(){
 const page=useGroupPage();
 const groups=useQuery({queryKey:['authorized-groups',page?.viewer.scope],enabled:!!page?.session,staleTime:0,refetchOnWindowFocus:'always',queryFn:({signal})=>page!.http.requestContract('GET /api/v2/me/groups',{signal}),retry:false});
 const refetch=groups.refetch;
 const onOpenChange=useCallback((value:boolean)=>{if(value)void refetch();},[refetch]);
 if(!page||!page.session)return null;
 if(!groups.data||groups.data.groups.length<2)return <span className="shell-group-label" aria-label="群空間">{page.session.group.name}</span>;
 return <PopupMenu label="切換群空間" heading={page.session.group.name} title={page.session.group.name} onOpenChange={onOpenChange}><div className="shell-popover">{groups.isPending||groups.isFetching?<LoadingNotice>正在確認群資格…</LoadingNotice>:groups.error?<ErrorNotice>無法讀取群空間。</ErrorNotice>:groups.data.groups.map(group=><Link key={group.id} to={groupPagePath(group.id,'/activities')} aria-current={group.id===page.client.id?'page':undefined}>{group.name}</Link>)}</div></PopupMenu>;
}
