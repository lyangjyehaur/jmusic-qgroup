import {pageBinding} from './page-binding';
import { Link } from './router';
import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import type { Member } from './member-access';
import { createWebHttpClient } from './http';

const scopedHttp=(viewer:Member)=>(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope})}));
export function InboxLink({viewer}:{viewer?:Member}){
  return viewer&&(!viewer.navigationMode||viewer.navigationMode!=='group_isolated'||pageBinding(viewer))?<MemberInboxLink viewer={viewer}/>:<InboxButton/>;
}
function InboxButton({unreadCount=0,failed=false}:{unreadCount?:number;failed?:boolean}){
  return <Link to="/inbox" className="inbox-button icon-button" title="收件匣" aria-label={failed?'收件匣（讀取失敗）':'收件匣'+(unreadCount?'，'+unreadCount+' 則未讀':'')}><Bell size={19} aria-hidden="true"/>{unreadCount>0&&<span className="unread-count" aria-hidden="true">{unreadCount}</span>}</Link>;
}
function MemberInboxLink({viewer}:{viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'notification-count'],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/me/notifications/count',{}),refetchInterval:30000});
  return <InboxButton unreadCount={query.data?.unreadCount} failed={!!query.error}/>;
}
