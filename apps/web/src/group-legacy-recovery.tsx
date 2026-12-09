import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useParams,Link} from './router';
import {useGroupPage} from './group-page-context';
import {listDurableDrafts,listDurableVersions,openDraft,retireDraft,confirmLegacyDraftVersion} from './draft-store';
import {legacyDraftRequest,legacyArchiveResolved} from './group-legacy-drafts';
import {isLegacyPageDraft,LegacyPageDraftEnvelope} from './page-draft';
import {PageIntro,Failure} from './shared';
import {Button} from './kimi-ui';
import {LoadingNotice,InfoNotice,ErrorNotice} from './notices';
import type {GroupLegacyRequestReceipt} from '@qgroup/contracts';
import type {z} from 'zod';
type RecoveryRow={id:string;key:string;raw:string;saved:boolean;resolved:boolean;input:ReturnType<typeof legacyDraftRequest>|undefined;problem:string};

export function GroupLegacyRecovery(){
 const page=useGroupPage()!,{key}=useParams();
 const [results,setResults]=useState<Record<string,z.infer<typeof GroupLegacyRequestReceipt>>>({});
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const query=useQuery({queryKey:['legacy-group-recovery',page.client.id,key??'all'],queryFn:async()=>{
  const [saved,versions]=await Promise.all([listDurableDrafts(page.viewer.scope,page.client.id),listDurableVersions(page.viewer.scope,page.client.id)]);
  page.assertCurrent();
  return [...saved.map(row=>({...row,id:row.key,saved:true})),...versions.map(row=>({...row,saved:false}))].flatMap<RecoveryRow>(row=>{
   if(!isLegacyPageDraft(row.raw))return [];
   try{
    const input=legacyDraftRequest(row.key,row.raw,page.viewer.scope,page.client.id);
    return !key||input.requestKey===key?[{...row,input,problem:'',resolved:!row.saved&&legacyArchiveResolved(row.key,row.raw,versions)}]:[];
   }catch(e){
    // Damaged or unsupported records remain downloadable and cannot be reset or sent.
    return key?[]:[{...row,input:undefined,problem:e instanceof Error?e.message:'無法讀取舊操作；請下載原稿保全',resolved:false}];
   }
  });
 },staleTime:0,refetchOnWindowFocus:'always'});
 type Row=NonNullable<typeof query.data>[number];
 async function check(row:Row){
  if(busy||!row.input)return;
  setBusy(row.id);setError('');
  try{
   const result=await page.http.requestContract('POST /api/v2/groups/:groupId/me/legacy-requests/check',{params:{groupId:page.client.id},body:row.input,groupScope:page.client.authorityScope!});
   page.assertCurrent();if(active.current)setResults(old=>({...old,[row.id]:result}));
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'無法確認原操作結果');}
  finally{if(active.current)setBusy('');}
 }
 async function resolve(row:Row){
  if(busy||row.resolved||!row.input||!results[row.id]?.committed)return;
  setBusy(row.id);setError('');
  try{
   page.assertCurrent();const current=await openDraft(row.key,page.viewer.scope);page.assertCurrent();
   if(row.saved){
    if(current.raw!==row.raw)throw Error('其他分頁已更新原稿，請重新讀取後核對');
    await retireDraft(current.handle,row.raw,undefined,true);
   }else await confirmLegacyDraftVersion(current.handle,row.id,row.raw,page.assertCurrent);
   page.assertCurrent();
   if(active.current){setResults(old=>{const next={...old};delete next[row.id];return next;});await query.refetch();}
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'確認狀態尚未保存，原稿保留');}
  finally{if(active.current)setBusy('');}
 }
 function download(row:Row){
  page.assertCurrent();
  let raw=row.raw;try{raw=LegacyPageDraftEnvelope.parse(JSON.parse(raw)).raw;}catch{/* Preserve damaged envelope bytes. */}
  const url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download='qgroup-original-draft.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <><PageIntro title="舊操作結果"/>
  {query.isPending?<LoadingNotice>正在讀取原稿…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:query.data.length?<ul>{query.data.map(row=>{
   const result=results[row.id],target=result?.target;
   return <li key={row.id}>
    <p>{row.input?.path.includes('time-polls')?'時間投票':row.input?.path.includes('/anime')?'番劇操作':row.input?.path.includes('/me/')?'個人成分操作':'活動操作'} · {row.resolved?'結果已確認':row.saved?'結果待確認':'保全版本'}</p>
    {row.problem&&<ErrorNotice>{row.problem}</ErrorNotice>}
    {row.input&&<Button disabled={!!busy} onClick={()=>void check(row)}>唯讀核對原結果</Button>}
    {result&&<p role="status">{result.committed?'原編號與內容已有提交回執。':'尚未查到原回執；原稿保留，請核對後再處理。'}</p>}
    {target&&<Link to={(target.kind==='activity'?'/activities/':target.kind==='anime'?'/anime/':'/time-polls/')+encodeURIComponent(target.id)}>開啟原結果</Link>}
    {!row.resolved&&result?.committed&&<Button disabled={!!busy} onClick={()=>void resolve(row)}>保全原稿並結束此操作</Button>}
    <Button variant="secondary" onClick={()=>download(row)}>下載原稿</Button>
   </li>;
  })}</ul>:<InfoNotice>本瀏覽器沒有此操作的可核對原稿。</InfoNotice>}
  {error&&<ErrorNotice>{error}</ErrorNotice>}
  <div className="page-actions">{key&&<Link to="/me/legacy-operation-results">查看全部舊操作原稿</Link>}
  <Link to="/inbox">回到收件匣</Link></div>
 </>;
}
