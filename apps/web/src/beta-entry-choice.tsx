import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {MusicCatalog,MusicProfile} from '@qgroup/contracts';
import type {z} from 'zod';
import {Link,useLocation} from './router';
import {BetaButton} from './beta-ui';
import {BetaDialog} from './beta-dialog';
import {useSession,Failure} from './shared';
import {scopedHttp} from './http';
import {useMusicSelection} from './music-selection-controller';
import {musicLevels,musicLevelLabel} from './music-levels';
import {DraftFeedback} from './draft-feedback';
import type {Member} from './member-access';
import {sameMusicSelections} from './draft-equality';

type Entry=z.infer<typeof MusicCatalog>['entries'][number];
export function EntryChoice({entry,entries}:{entry:Entry;entries:Entry[]}){
  const session=useSession(),viewer=session.data;
  if(!viewer?.authenticated||session.error)return null;
  return <Loader key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer} entry={entry} entries={entries}/>;
}
function Loader({viewer,entry,entries}:{viewer:Member;entry:Entry;entries:Entry[]}){
  const query=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],refetchOnMount:'always',
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal})});
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  if(!query.isSuccess||!query.isFetchedAfterMount)return null;
  return <Choice viewer={viewer} entry={entry} entries={entries} initial={query.data}/>;
}
function Choice({viewer,entry,entries,initial}:{viewer:Parameters<typeof useMusicSelection>[0]['viewer'];entry:Entry;entries:Entry[];initial:MusicProfile}){
  const form=useMusicSelection({viewer,initial,entries,workspace:'beta'});
  const [open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null),location=useLocation();
  const edit=<Link className="quiet" to="/beta/me/music" state={{betaFrom:location.pathname+location.search+location.hash}}>繼續編輯我的成分</Link>;
  const inspected=useRef(false),[requiresReview,setRequiresReview]=useState(false);
  const pending=form.draft.requestKey;
  const otherChanges=!sameMusicSelections(form.draft.selections.filter(pick=>pick.entryId!==entry.id),(form.saved?.selections??[]).filter(pick=>pick.entryId!==entry.id));
  const stored=requiresReview||otherChanges||form.record.needsRestore||form.record.expired||form.record.conflict;
  useEffect(()=>{if(!form.record.loading&&!inspected.current){inspected.current=true;setRequiresReview(!!pending||form.record.needsRestore||form.record.expired||form.record.conflict);}},[form.record.loading,pending,form.record.needsRestore,form.record.expired,form.record.conflict]);
  const level=form.selected.get(entry.id),saved=form.saved?.selections.find(pick=>pick.entryId===entry.id)?.level;
  function close(){if(!form.sending&&!form.record.saving)setOpen(false);}
  return <>
    <div className="discovery-detail-actions">
      <BetaButton ref={trigger} variant="secondary" disabled={form.record.loading||form.record.saving} onClick={()=>setOpen(true)}>
        {saved?'我的選擇 · '+musicLevelLabel(saved):'選取此詞條'}
      </BetaButton>
      {(stored||pending)&&edit}
    </div>
    {open&&<BetaDialog title={entry.name+' · 我的選擇'} closeLabel="關閉我的選擇" onClose={close} returnFocus={trigger}
      locked={form.sending||form.record.saving} footer={stored?<>{edit}</>:<>
        <BetaButton variant="quiet" disabled={form.locked} onClick={()=>form.choose(entry,null)}>移除選擇</BetaButton>
        {form.needsRebase?<BetaButton disabled={form.locked} onClick={()=>void form.rebase()}>讀取最新版本</BetaButton>:
          <BetaButton disabled={form.unavailable||form.sending||!form.dirty&&!pending} onClick={async()=>{if(await form.save())setOpen(false);}}>{pending?'重試保存':'保存成分'}</BetaButton>}
      </>}>
      <DraftFeedback form={{...form.record,message:form.message}} navigation placement="inline"/>
      {stored?<p>這台裝置有未完成的成分原稿，請先核對原稿再修改。</p>:<>
        <div className="discovery-choice-levels" role="group" aria-label="喜歡程度">{musicLevels.map(option=><BetaButton key={option.value} variant="secondary"
          aria-pressed={level===option.value} disabled={form.locked} onClick={()=>form.choose(entry,option.value)}>{option.label}</BetaButton>)}</div>
        {form.dirty&&<p className="discovery-detail-meta">保存後才會同步到我的成分。</p>}
      </>}
    </BetaDialog>}
    {!open&&<DraftFeedback form={{...form.record,message:form.message}} navigation placement="inline"/>}
  </>;
}
