import {createContext,useContext,useMemo} from 'react';
import type {createGroupPageServices} from './group-page-http';
import {createWebHttpClient} from './http';
export const GroupPageContext=createContext<ReturnType<typeof createGroupPageServices>|null>(null);
export function useGroupPage(){return useContext(GroupPageContext);}
export function usePageHttp(){const page=useGroupPage();return useMemo(()=>page?.http??createWebHttpClient(),[page]);}
