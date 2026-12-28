import { useQuery } from '@tanstack/react-query';
import type { Viewer,SaveMyAnime } from '@qgroup/contracts';
import type { z } from 'zod';
import { MonitorPlay } from 'lucide-react';
import { useState } from 'react';
import { Link,useLocation,useNavigate,useParams,useSearchParams } from './router';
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
import { useBetaListPosition } from './beta-list-navigation';
import { DiscoveryTools } from './beta-discovery-tools';
import './beta-discovery.css';
const roleLabels={OP:'OP',ED:'ED',insert:'插入曲',character:'角色曲',image:'印象曲',soundtrack:'原聲帶',other:'相關曲目'};
import './beta-discovery-detail.css';
function Detail({viewer,id}:{viewer:Viewer;id:string}){
  const location=useLocation(),navigate=useNavigate(),[params]=useSearchParams(),[failed,setFailed]=useState('');
  const query=useQuery({queryKey:['private',viewer.scope,'anime-entry',id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime/:id',{signal,params:{id}}),refetchOnMount:'always'});
  const own=useQuery({queryKey:['private',viewer.scope,'anime'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/anime',{signal}),enabled:viewer.authenticated,refetchOnMount:'always'});
  const needsCatalog=!!query.data?.related.length;
  const catalog=useQuery({queryKey:['private',viewer.scope,'anime-catalog','exclude-removed'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime',{signal,query:{excludeRemoved:'1'}}),enabled:needsCatalog,staleTime:0,refetchOnMount:'always'});
  const {record,run}=useAnimeRecord(viewer,id);
  const saved=own.data?.preferences.find(value=>value.entryId===id)??{entryId:id,status:'unknown' as const,liking:0,progress:null,revision:0};
  const busy=record.locked||viewer.authenticated&&(own.isPending||!!own.error||!own.isFetchedAfterMount);
  useBetaListPosition(query.isSuccess&&query.isFetchedAfterMount&&(!viewer.authenticated||own.isSuccess&&own.isFetchedAfterMount)&&(!needsCatalog||catalog.isSuccess&&catalog.isFetchedAfterMount),viewer.scope);
  function watch(patch:Partial<Extract<z.infer<typeof SaveMyAnime>,{command:'watch'}>>){void run({path:'mine',key:crypto.randomUUID(),input:{command:'watch',...saved,...patch}});}
  if(query.isPending||!query.isFetchedAfterMount)return <LoadingNotice>正在讀取番劇…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const {entry,canEdit,songs}=query.data,progress=record.value.progress;
  const songQuery=params.get('songQ')??'',songRole=params.get('songRole')??'all',role=Object.prototype.hasOwnProperty.call(roleLabels,songRole)?songRole:'all';
  const needle=songQuery.normalize('NFKC').trim().toLowerCase(),filtered=songs.filter(song=>(role==='all'||song.role===role)&&[song.title,song.artist,song.version,song.note].some(value=>value.normalize('NFKC').toLowerCase().includes(needle)));
  const requested=Number(params.get('songs')),take=Number.isSafeInteger(requested)&&requested>=12?Math.min(requested,Math.max(12,filtered.length)):12;
  function setSongParams(next:URLSearchParams){void navigate({search:next.size?'?'+next.toString():'',hash:location.hash},{replace:true,preventScrollReset:true,state:location.state});}
  function updateSongs(key:string,value:string){const next=new URLSearchParams(params);if(key!=='songs')next.delete('songs');if(value)next.set(key,value);else next.delete(key);setSongParams(next);}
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
  <section className="sheet discovery-songs"><h2>歌曲 · {needle||role!=='all'?filtered.length+' / ':''}{songs.length}</h2>
    {songs.length>0&&<DiscoveryTools q={songQuery} label="搜尋歌曲" placeholder="歌名、歌手、版本或曲目資料" change={value=>updateSongs('songQ',value)}>
      <details className="discovery-filters" open={role!=='all'||undefined}><summary>篩選{role!=='all'?' · 1':''}</summary><div>
        <BetaSelect label="曲目用途" value={role} disabled={false} options={[["all","全部曲目"],...Object.entries(roleLabels)]} onChange={value=>updateSongs('songRole',value==='all'?'':value)}/>
        {role!=='all'&&<BetaButton variant="quiet" onClick={()=>updateSongs('songRole','')}>清除篩選</BetaButton>}
      </div></details>
    </DiscoveryTools>}
    {filtered.length?<ul className="discovery-song-list" aria-label="歌曲">{filtered.slice(0,take).map(song=>{
    const skill=own.data?.skills.find(value=>value.songId===song.id)??{songId:song.id,level:'unknown' as const,revision:0};
    return <li key={song.id+':'+song.role+':'+song.sequence}>
      <div className="discovery-song-heading"><div><strong>{song.title}</strong>{song.artist&&<small>{song.artist}</small>}{song.version&&<small>{song.version}</small>}</div>
        <small>{roleLabels[song.role]}{['OP','ED'].includes(song.role)?song.sequence:''}</small></div>
      {viewer.authenticated&&<div className="discovery-song-skills" role="group" aria-label={song.title+'會唱程度'}>
        {([['yes','會唱'],['partial','部分會'],['no','不會'],['unknown','未標記']] as const).map(([level,label])=><BetaButton key={level} variant="quiet"
          aria-pressed={skill.level===level} disabled={busy} onClick={()=>void run({path:'mine',key:crypto.randomUUID(),input:{command:'skill',...skill,level}})}>{label}</BetaButton>)}
      </div>}
      {song.musicEntryId&&<Link className="quiet" to={'/beta/interests/music/'+encodeURIComponent(song.musicEntryId)}
        state={{betaFrom:location.pathname+location.search+location.hash}}>音樂詞條</Link>}
      {song.note&&<details><summary>曲目資料</summary><p>{song.note}</p></details>}
    </li>;
  })}</ul>:songs.length?<div><p role="status">沒有符合的歌曲。</p><BetaButton variant="quiet" onClick={()=>{const next=new URLSearchParams(params);for(const key of ['songQ','songRole','songs'])next.delete(key);setSongParams(next);}}>清除歌曲條件</BetaButton></div>:<p>暫無收錄歌曲。</p>}
    {filtered.length>take&&<BetaButton variant="quiet" onClick={()=>updateSongs('songs',String(take+12))}>更多歌曲（{take} / {filtered.length}）</BetaButton>}
    <Link className="quiet" to={'/anime/'+encodeURIComponent(id)}>歌曲與相關作品（舊版）</Link>
  </section>
  {query.data.related.length>0&&<section className="sheet"><h2>相關作品</h2>
    {catalog.isPending||!catalog.isFetchedAfterMount&&!catalog.error?<LoadingNotice>正在核對已收錄作品…</LoadingNotice>:catalog.error?<Failure error={catalog.error} retry={()=>void catalog.refetch()}/>:null}
    <ul className="discovery-related" aria-label="相關作品">{query.data.related.map(value=>{
      const target=catalog.isSuccess&&catalog.isFetchedAfterMount?catalog.data.entries.find(entry=>entry.sourceId===value.sourceId):undefined;
      return <li key={value.sourceId}><span>{value.relation}</span>{catalog.isSuccess&&catalog.isFetchedAfterMount?target?<Link to={'/beta/interests/anime/'+encodeURIComponent(target.id)} state={{betaFrom:location.pathname+location.search+location.hash}}>{value.title}</Link>:<a href={'https://bgm.tv/subject/'+value.sourceId} target="_blank" rel="noreferrer">{value.title}<small>Bangumi</small></a>:<span>{value.title}</span>}</li>;
    })}</ul>
  </section>}</>;
}
export default function BetaAnimeEntry(){const {id=''}=useParams(),session=useSession(),location=useLocation(),back=betaDiscoveryReturn(location.state?.betaFrom,'/beta/interests/anime');return <BetaShell focusPage legacy={'/anime/'+encodeURIComponent(id)}><div className="discovery-detail"><BetaBack to={back} label={null}>返回</BetaBack>{session.isPending?<LoadingNotice>正在確認帳號…</LoadingNotice>:session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:<Detail key={session.data.scope+':'+id} viewer={session.data} id={id}/>}</div></BetaShell>;}
