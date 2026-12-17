import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useParams,Link} from './router';
import {useGroupPage} from './group-page-context';
import {listDurableDrafts,listDurableVersions,openDraft,saveDraft} from './draft-store';
import {readAdministrationDraft,resolvedAdministrationDraft,administrationTarget} from './group-administration-record';
import {Button} from './kimi-ui';
import {Failure,LoadingNotice,ErrorNotice,InfoNotice,PageIntro} from './shared';

function sessionOriginals(scope:string,groupId:string){
 const rows:{key:string;raw:string}[]=[];
 for(let i=0;i<sessionStorage.length;i++){const key=sessionStorage.key(i);if(!key||administrationTarget(key,scope)?.groupId!==groupId)continue;const raw=sessionStorage.getItem(key);if(raw!==null)rows.push({key,raw});}
 return rows;
}
type AdministrationOriginal=NonNullable<ReturnType<typeof administrationTarget>>&{key:string;requestId?:string;damaged:boolean};

export function useAdministrationOriginals(){
 const page=useGroupPage()!;
 return useQuery({queryKey:['administration-originals'],queryFn:async():Promise<AdministrationOriginal[]>=>{
  const saved=await listDurableDrafts(page.viewer.scope,page.client.id);page.assertCurrent();
  const rows=[...saved,...sessionOriginals(page.viewer.scope,page.client.id).filter(row=>!saved.some(s=>s.key===row.key))];
  return rows.filter(row=>administrationTarget(row.key,page.viewer.scope)).flatMap<AdministrationOriginal>(row=>{
   const target=administrationTarget(row.key,page.viewer.scope)!;
   try{const data=readAdministrationDraft(row.key,row.raw,page.viewer.scope);return !data||data.pending.resolved?[]:[{key:row.key,...target,requestId:data.pending.key,damaged:false}];}
   catch{return [{key:row.key,...target,requestId:undefined,damaged:true}];}
  });
 },refetchOnWindowFocus:'always',staleTime:0});
}
/** This page can only confirm the original bytes. It has no mutation/retry
 * path, including when the caller is no longer a group administrator. */
export function GroupAdministrationRecovery(){
 const page=useGroupPage()!,{key=''}=useParams(),[results,setResults]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const query=useQuery({queryKey:['administration-recovery',key],queryFn:async()=>{
  const [saved,versions]=await Promise.all([listDurableDrafts(page.viewer.scope,page.client.id),listDurableVersions(page.viewer.scope,page.client.id)]);page.assertCurrent();
  const rows=[...saved.map(row=>({...row,id:row.key,saved:true})),...sessionOriginals(page.viewer.scope,page.client.id).filter(row=>!saved.some(s=>s.key===row.key)).map(row=>({...row,id:row.key,saved:true})),...versions.map(row=>({...row,saved:false}))];
  return rows.filter(row=>administrationTarget(row.key,page.viewer.scope)).flatMap(row=>{
   try{const data=readAdministrationDraft(row.key,row.raw,page.viewer.scope);return data?.pending.key===key?[{...row,...data}]:[];}catch{return [];}
  });
 },refetchOnWindowFocus:'always',staleTime:0});
 async function confirm(row:NonNullable<typeof query.data>[number]){
  if(busy)return;setBusy(row.id);setError('');
  try{const receipt=await page.http.requestContract('POST /api/v2/groups/:groupId/me/administration-receipt',{params:{groupId:page.client.id},groupScope:page.client.authorityScope!,body:row.query});page.assertCurrent();if(active.current)setResults(prior=>({...prior,[row.id]:receipt.committed}));}
  catch(e){if(active.current)setError(e instanceof Error?e.message:'無法確認原操作結果');}finally{if(active.current)setBusy('');}
 }
 async function resolve(row:NonNullable<typeof query.data>[number]){
  if(busy||!results[row.id]||!row.saved)return;setBusy(row.id);setError('');
  try{
   page.assertCurrent();const original=await openDraft(row.key,page.viewer.scope);page.assertCurrent();
   if(original.raw!==row.raw)throw Error('其他分頁已更新原稿，請重新讀取後核對');
   await saveDraft(original.handle,resolvedAdministrationDraft(row.key,row.raw,page.viewer.scope),true);
   page.assertCurrent();if(active.current)await query.refetch();
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'尚未保存確認狀態，原稿仍保留');}finally{if(active.current)setBusy('');}
 }
 return <><PageIntro title="群管理操作結果"/><InfoNotice>依原操作編號與內容核對結果。原稿保留；此處不重新送出管理操作。</InfoNotice>{query.isPending?<LoadingNotice>正在讀取原稿…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:query.data.length?<ul>{query.data.map(row=><li key={row.id}>
  <p>{row.operation==='policy'?(row.field==='nameRegistrationAllowed'?'名稱註冊設定':'成分門檻設定'):'成員權限'} · {row.pending.resolved?'結果已確認':row.saved?'原操作':'保全版本'}</p>
  {!row.pending.resolved&&<><Button disabled={!!busy} onClick={()=>void confirm(row)}>唯讀核對原結果</Button>{results[row.id]===true?<><p role="status">原編號與內容已有提交回執。</p>{row.saved&&<Button disabled={!!busy} onClick={()=>void resolve(row)}>保全原稿並結束此操作</Button>}</>:results[row.id]===false?<p role="status">尚未查到原回執；原稿保留，請核對後再處理。</p>:null}</>}
 </li>)}</ul>:<InfoNotice>本瀏覽器沒有此操作的群管理原稿。</InfoNotice>}{error&&<ErrorNotice>{error}</ErrorNotice>}<Link to="/inbox">回到收件匣</Link></>;
}
