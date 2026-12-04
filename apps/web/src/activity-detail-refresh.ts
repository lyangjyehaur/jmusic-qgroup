import { useContext, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { InactivePageContext } from './inactive-page';

/** Match the legacy visible-detail refresh without remounting forms or writing data. */
export function useActivityDetailRefresh(id:string,scope:string|undefined,visible:boolean,combined=false) {
  const client=useQueryClient(),inactive=useContext(InactivePageContext);
  useEffect(()=>{
    if(!scope||!visible||inactive)return;
    const read=(keys:string[])=>{
      if(document.visibilityState!=='visible')return;
      for(const key of keys)
        void client.refetchQueries({queryKey:['private',scope,key,id],type:'active'});
    };
    const authority=combined?['activity','activity-registration']:['activity-registration','activity-lifecycle','activity-delegation'];
    const content=combined?['activity-roster','room-overview']:['activity','activity-roster','room-overview'];
    const refresh=()=>read([...authority,...content]);
    // Duty revocation and action permissions keep their original 30s check.
    const authorityTimer=window.setInterval(()=>read(authority),30000);
    const contentTimer=window.setInterval(()=>read(content),60000);
    document.addEventListener('visibilitychange',refresh);
    return()=>{window.clearInterval(authorityTimer);window.clearInterval(contentTimer);document.removeEventListener('visibilitychange',refresh);};
  },[client,id,scope,visible,inactive,combined]);
}
