import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {z} from 'zod';
import {GroupMusicErasureResult} from '@qgroup/contracts';
import {useGroupPage} from './group-page-context';
import {GroupMusicErasureRecord} from './erasure-record';
import {useErasureLocal,ErasureStorageFeedback} from './erasure-local';
import {createWebHttpClient} from './http';
import {announceMusicErasure} from './account-session';
import {Button,Checkbox} from './kimi-ui';
import {Link} from './router';
import {PageIntro,LoadingNotice,Failure,ErrorNotice} from './shared';
export function GroupPrivacy(){
 const page=useGroupPage()!,viewer=page.viewer,[confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
 const key='group_music:'+viewer.scope+':'+page.client.id;
 const record=useErasureLocal<z.infer<typeof GroupMusicErasureRecord>>(key,key,raw=>GroupMusicErasureRecord.parse(JSON.parse(raw)));
 const summary=useQuery({queryKey:['group-music-privacy'],queryFn:({signal})=>page.http.requestContract('GET /api/v2/groups/:groupId/me/privacy',{params:{groupId:page.client.id},signal}),enabled:record.ready&&!record.value?.result,refetchOnWindowFocus:'always'});
 async function complete(result:z.infer<typeof GroupMusicErasureResult>,original:z.infer<typeof GroupMusicErasureRecord>){const next=GroupMusicErasureRecord.parse({...original,result,cleaned:false});await record.save(next);await announceMusicErasure(original.scope,original.groupId);if(record.active.current)await record.save({...next,cleaned:true});}
 async function submit(){if(!summary.data?.profile||!confirmed||record.value||!record.begin())return;const original=GroupMusicErasureRecord.parse({kind:'group_music',groupId:page.client.id,scope:viewer.scope,authority:page.client.authorityScope,input:{requestId:crypto.randomUUID(),secret:secret(),confirm:true,profileId:summary.data.profile.id,profileRevision:summary.data.profile.revision,musicEpoch:summary.data.musicEpoch},result:null,cleaned:false});setError('');try{await record.save(original);await record.assertCurrent();const result=await page.http.requestContract('POST /api/v2/groups/:groupId/me/privacy/erase',{params:{groupId:original.groupId},groupScope:original.authority,body:original.input});await complete(result,original);}catch(e){setError(e instanceof Error?e.message:'尚未確認刪除結果，請查詢原回執');}finally{record.end();}}
 async function check(){if(!record.value||!record.begin())return;const original=record.value;setError('');try{await record.assertCurrent();const result=await createWebHttpClient().requestContract('POST /api/v2/groups/:groupId/privacy/receipt',{params:{groupId:original.groupId},body:{requestId:original.input.requestId,secret:original.input.secret}});await complete(result,original);}catch(e){setError(e instanceof Error?e.message:'尚未確認刪除結果');}finally{record.end();}}
 return <><PageIntro title="隱私與資料刪除"/><Link to="/account/privacy">關閉全站帳號</Link><ErasureStorageFeedback record={record}/>{!record.ready?<LoadingNotice>正在讀取刪除紀錄…</LoadingNotice>:record.value?<><p>{record.value.result?'本群成分已刪除。':'本群刪除結果尚未確認。'}</p>{record.value.result&&record.value.cleaned?<Button disabled={record.busy} onClick={()=>{if(record.begin())void record.save(null).finally(record.end);}}>完成</Button>:<Button disabled={record.busy} onClick={()=>void check()}>查詢原刪除結果</Button>}</>:summary.isPending?<LoadingNotice>正在確認本群資料…</LoadingNotice>:summary.error?<Failure error={summary.error} retry={()=>void summary.refetch()}/>:!summary.data.profile?<p>本群沒有成分資料。</p>:<><p>刪除本群成分、私人欄位、修改歷史與本機成分草稿；帳號、其他群資料、私人歌單、活動與帳務保留。</p><Checkbox checked={confirmed} disabled={record.busy} onChange={event=>setConfirmed(event.target.checked)} label="確認刪除本群成分；無法直接復原"/><Button disabled={!confirmed||record.busy} onClick={()=>void submit()}>刪除本群成分</Button></>}{error&&<ErrorNotice>{error}</ErrorNotice>}</>;
}
export const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
