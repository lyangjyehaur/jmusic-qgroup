import { useQuery } from '@tanstack/react-query';
import type { Viewer,SaveMyAnime } from '@qgroup/contracts';
import type { z } from 'zod';
import { MonitorPlay } from 'lucide-react';
import { useState } from 'react';
import { Link,useLocation,useParams } from './router';
import { BetaBack,BetaShell } from './beta-shell';
import { BetaButton,BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { betaDiscoveryReturn } from './beta-discovery-navigation';
import { betaLoginLink } from './beta-navigation';
import { betaMyAnime } from './beta-personal-navigation';
import { useSession,Failure,LoadingNotice } from './shared';
import { scopedHttp } from './http';
import { useAnimeRecord } from './use-anime-record';
import { animeStatuses as statuses } from './beta-anime-library';
import { DraftFeedback } from './draft-feedback';
import './beta-discovery.css';
import './beta-discovery-detail.css';
function Detail({viewer,id}:{viewer:Viewer;id:string}){
  const location=useLocation(),[failed,setFailed]=useState('');
  const query=useQuery({queryKey:['private',viewer.scope,'anime-entry',id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime/:id',{signal,params:{id}}),refetchOnMount:'always'});
  const own=useQuery({queryKey:['private',viewer.scope,'anime'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/anime',{signal}),enabled:viewer.authenticated,refetchOnMount:'always'});
  const {record,run}=useAnimeRecord(viewer,id);
  const saved=own.data?.preferences.find(value=>value.entryId===id)??{entryId:id,status:'unknown' as const,liking:0,progress:null,revision:0};
  const busy=record.locked||viewer.authenticated&&(own.isPending||!!own.error||!own.isFetchedAfterMount);
  function watch(patch:Partial<Extract<z.infer<typeof SaveMyAnime>,{command:'watch'}>>){void run({path:'mine',key:crypto.randomUUID(),input:{command:'watch',...saved,...patch}});}
  if(query.isPending||!query.isFetchedAfterMount)return <LoadingNotice>正在讀取番劇…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const {entry,canEdit,songs}=query.data,progress=record.value.progress;
  const draft=progress?.entryId===id?progress.value:saved.progress?.toString()??'';
  const progressNumber=draft===''?null:Number(draft),valid=progressNumber===null||Number.isInteger(progressNumber)&&progressNumber>=0&&progressNumber<=Math.min(entry.episodes??10000,10000);
  return <><section className="sheet"><div className="discovery-detail-heading"><span className="discovery-poster" aria-hidden="true">{entry.posterUrl&&failed!==entry.posterUrl?<img alt="" src={'/api/v2/anime/poster?source='+encodeURIComponent(entry.posterUrl)} referrerPolicy="no-referrer" onError={()=>setFailed(entry.posterUrl!)}/>:<MonitorPlay/>}</span><div><h1>{entry.title}</h1>{entry.originalTitle&&entry.originalTitle!==entry.title&&<p className="discovery-detail-meta">{entry.originalTitle}</p>}<p className="discovery-detail-meta">{[entry.airDate.slice(0,4),entry.format,entry.episodes!==null?entry.episodes+' 話':'集數未定'].filter(Boolean).join(' · ')}</p></div></div>
    {entry.aliases.length>0&&<details><summary>別名</summary><p>{entry.aliases.join('、')}</p></details>}{entry.summary&&<details><summary>作品簡介</summary><p className="discovery-detail-note">{entry.summary}</p></details>}
    <div className="discovery-detail-actions"><Link className="quiet" to={betaMyAnime} state={{betaFrom:location.pathname+location.search+location.hash}}>我的番劇</Link>{canEdit&&<Link className="quiet" to={'/anime/'+encodeURIComponent(id)}>編輯番劇與歌曲（舊版）</Link>}</div>
  </section>
  <section className="sheet discovery-watch"><h2>觀看記錄</h2><DraftFeedback form={record} placement="inline"/>
    {record.value.pending&&!record.busy&&<BetaButton variant="secondary" disabled={record.unavailable} onClick={()=>void run(record.value.pending!,true)}>重試保存</BetaButton>}
    {record.value.mode!=='none'&&<Link className="quiet" to={'/anime/'+encodeURIComponent(id)}>繼續編輯原稿（舊版）</Link>}
    {!viewer.authenticated?<Link className="btn" to={betaLoginLink(location.pathname+location.search)}>登入保存觀看記錄</Link>:own.error?<Failure error={own.error} retry={()=>void own.refetch()}/>:<>
      <div className="discovery-autosave">
      <BetaSelect label="觀看狀態" value={saved.status} options={statuses} disabled={busy} onChange={value=>watch({status:value as typeof saved.status})}/>
      <BetaSelect label="喜好程度" value={String(saved.liking)} options={['未標記喜好','喜歡','很喜歡','本命'].map((label,index)=>[String(index),label])} disabled={busy} onChange={value=>watch({liking:Number(value)})}/>
      <small>狀態和喜好會自動保存</small></div>
      <form className="discovery-progress" onSubmit={event=>{event.preventDefault();if(!busy&&valid)watch({progress:progressNumber,revision:saved.revision});}}>
        <label>已看集數<BetaInput type="number" min={0} max={entry.episodes??10000} step={1} aria-label="已看集數" value={draft} disabled={busy} onChange={event=>record.change(old=>({...old,progress:{entryId:id,value:event.target.value,revision:old.progress?.revision??saved.revision}}))}/></label>
        <BetaButton type="submit" disabled={busy||!valid}>保存進度</BetaButton>
      </form>{!valid&&<p role="alert">集數須為 0 到 {entry.episodes??10000} 的整數。</p>}
    </>}
  </section>
  <section className="sheet"><h2>歌曲 · {songs.length}</h2>{songs.length?<ul className="discovery-picks">{songs.slice(0,12).map(song=><li key={song.id}><span>{song.title}<small className="discovery-detail-meta">{song.artist?' · '+song.artist:''}</small></span><small>{song.role}{['OP','ED'].includes(song.role)?song.sequence:''}</small></li>)}</ul>:<p>暫無收錄歌曲。</p>}<Link className="quiet" to={'/anime/'+encodeURIComponent(id)}>歌曲與相關作品（舊版）</Link></section></>;
}
export default function BetaAnimeEntry(){const {id=''}=useParams(),session=useSession(),location=useLocation(),back=betaDiscoveryReturn(location.state?.betaFrom,'/beta/interests/anime');return <BetaShell focusPage legacy={'/anime/'+encodeURIComponent(id)}><div className="discovery-detail"><BetaBack to={back} label={null}>返回</BetaBack>{session.isPending?<LoadingNotice>正在確認帳號…</LoadingNotice>:session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:<Detail key={session.data.scope+':'+id} viewer={session.data} id={id}/>}</div></BetaShell>;}
