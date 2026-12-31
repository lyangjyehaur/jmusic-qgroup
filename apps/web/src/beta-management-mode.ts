import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { useGroupPage } from './group-page-context';
import { useBetaActivityFeed } from './beta-activity-feed';

// Display preference only. Keep it out of session credentials and server permissions.
export function useManagementMode(viewer: Viewer | undefined) {
  const client=useQueryClient(), group=useGroupPage();
  const admin=!!viewer?.authenticated && viewer.administrator;
  const key=['private',viewer?.scope,'beta-management-mode',group?.session?.group.id ?? 'original'];
  const storage=JSON.stringify(key);
  const {data}=useQuery<boolean>({
    queryKey:key,queryFn:skipToken,staleTime:Infinity,
    initialData:()=>{
      try { return admin && sessionStorage.getItem(storage)==='on'; }
      catch { return false; }
    },
  });
  function setEnabled(on:boolean) {
    if(!admin)return;
    client.setQueryData(key,on);
    try {
      if(on)sessionStorage.setItem(storage,'on');
      else sessionStorage.removeItem(storage);
    } catch { /* In restricted webviews use the in-memory setting. */ }
  }
  return {admin,enabled:admin && data===true,setEnabled};
}

// isOwner in the capabilities response includes administrators. Only the personal
// listing distinguishes the actual organizer. Reuse the existing hosted feed.
export function useActivityMode(viewer:Viewer,id:string) {
  const {admin,enabled,setEnabled}=useManagementMode(viewer);
  const restricted=admin&&!enabled;
  const hosted=useBetaActivityFeed(viewer,2,'','all',undefined,restricted);
  const organizer=hosted.data?.pages.some(page=>page.events.some(e=>e.id===id&&e.isOrganizer));
  return {enable:setEnabled,participant:restricted&&!organizer,checking:restricted&&!organizer&&!hosted.isError&&(hosted.isPending||hosted.hasNextPage)};
}
