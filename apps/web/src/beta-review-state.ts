import { createContext,useContext,useLayoutEffect } from 'react';

type State='ready'|'saving'|'unsafe';
export const ReviewState=createContext<((value:State)=>void)|null>(null);
export function useReviewState(record:{busy:boolean;saving:boolean;storageError:string;dirty:boolean}){
  const set=useContext(ReviewState);
  const value=record.busy||record.saving?'saving':record.storageError&&record.dirty?'unsafe':'ready';
  useLayoutEffect(()=>{
    set?.(value);
    return ()=>set?.('ready');
  },[set,value]);
}
