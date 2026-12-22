import type { z } from 'zod';
import type { Viewer } from '@qgroup/contracts';
import { authHttp } from './auth-session';
import { AnimeDraft,AnimePending,blankAnimeDraft } from './anime-record';
type Pending=z.infer<typeof AnimePending>;
export async function requestAnimeOperation(viewer:Extract<Viewer,{authenticated:true}>,pending:Pending){
  const transport=authHttp(viewer),common={requestId:pending.key,requestScope:viewer.scope};
  return pending.path==='create'?transport.requestContract('POST /api/v2/anime',{body:pending.input,...common}):pending.path==='entry'?transport.requestContract('POST /api/v2/anime/:id',{params:{id:pending.id},body:pending.input,...common}):transport.requestContract('POST /api/v2/me/anime',{body:pending.input,...common});
}
export function clearAnimeOperation(value:z.infer<typeof AnimeDraft>,pending:Pending,revision:number){
  let progress=value.progress;
  if(progress&&pending.path==='mine'&&pending.input.command==='watch'&&progress.entryId===pending.input.entryId&&progress.revision===pending.input.revision){
    progress=pending.input.progress===(progress.value===''?null:Number(progress.value))?undefined:{...progress,revision};
  }
  return pending.path==='create'?blankAnimeDraft():pending.path==='entry'&&['metadata','song'].includes(pending.input.command)?{...blankAnimeDraft(),progress,themeSelection:value.themeSelection}:{...value,pending:undefined,progress,themeSelection:pending.path==='entry'&&pending.input.command==='themes'?undefined:value.themeSelection};
}

export function stageAnimeOperation(value:z.infer<typeof AnimeDraft>,pending:Pending){
  const progress=value.progress;
  // A new explicit save uses the freshly read revision. An unknown-result retry
  // retains its original key, payload and revision without rebasing.
  return {...value,pending,progress:progress&&pending.path==='mine'&&pending.input.command==='watch'&&progress.entryId===pending.input.entryId&&pending.input.progress===(progress.value===''?null:Number(progress.value))?{...progress,revision:pending.input.revision}:progress};
}
