import {createContext,useContext} from 'react';
import {createWebHttpClient} from './http';
export const accountSessionQuery={queryKey:['session'],queryFn:()=>createWebHttpClient().requestContract('GET /api/v2/session',{}),staleTime:60000,structuralSharing:false,refetchOnWindowFocus:'always' as const,refetchOnReconnect:'always' as const,refetchInterval:false as const};
export const PageSessionContext=createContext<typeof accountSessionQuery|null>(null);
export function usePageSessionQuery(){return useContext(PageSessionContext)??accountSessionQuery;}
