import { useParticipantView } from './activity-action-context';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Copy, Ellipsis, ListMusic, LockKeyhole, Mic2, Music2, Plus, Settings2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from './router';
import { Heading, Text } from 'yahha-ui';
import { Dialog, PopupMenu, RadioGroup, Tabs } from './beta-compatible-workspace';
import { Button, Field, Select } from './beta-compatible-controls';
import { useContext } from 'react';
import { BetaSurface } from './beta-dialog';
import { useWorkspaceSelf } from './beta-workspace-loader';
import { PlaylistSources } from './beta-playlist-sources';
import { BetaPlaylistView } from './beta-playlist-view';
import { betaLoginLink } from './beta-navigation';
import { z } from 'zod';
import { PlaylistCommand, PlaylistSongInput, SongLevel, PlaylistImportDraft, blankPlaylistImport, type Viewer, type ActivityPlaylist } from '@qgroup/contracts';
import { Badge } from './kimi-ui';
import { scopedHttp } from './http';
import { authHttp, loginLink } from './auth-session';
import { ApiError } from './api';
import { Failure, EmptyNotice, ErrorNotice, LoadingNotice, WarningNotice } from './shared';
import { uiText } from './language';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { PlaylistImportDialog } from './playlist-import';
import './activity-playlist.css';

const blankSong = () => ({title:'',artist:'',version:'',sourceId:null as string|null,durationMs:null as number|null});
const Draft = z.object({import:PlaylistImportDraft.optional(),song:z.object({title:z.string(),artist:z.string(),version:z.string(),sourceId:z.string().nullable(),durationMs:z.number().nullable()}),editId:z.string(),pending:z.object({key:z.string().uuid(),input:PlaylistCommand,fromSearch:z.boolean().optional()}).optional()});
type DraftValue=z.infer<typeof Draft>;
const blank=():DraftValue=>({song:blankSong(),editId:''});
const levels:Record<z.infer<typeof SongLevel>,string>={unknown:uiText('未填'),yes:uiText('會唱'),partial:uiText('會部分'),no:uiText('不會')};
type Data=z.infer<typeof ActivityPlaylist>;
type Song=Data['songs'][number];
const duration=(ms:number|null)=>ms==null?'':Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const normalized=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
function SongCover({url}:{url?:string|null}){
  const [failed,setFailed]=useState('');
  return <span className="playlist-cover" aria-hidden="true">{url&&failed!==url?<img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(url)}/>:<Music2 size={22}/>}</span>;
}

export function ActivityPlaylistSection({eventId,viewer}:{eventId:string;viewer:Viewer}){
  const participant=useParticipantView();
  const query=useQuery({queryKey:['private',viewer.scope,'playlist',eventId],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist',{params:{id:eventId}})});
  if(query.isPending)return <LoadingNotice>正在讀取歌單…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  // The server treats administrator submissions as direct additions, not proposals.
  const data=participant&&query.data.canManage?{...query.data,canManage:false,canSuggest:false,
    songs:query.data.enabled?query.data.songs.map(song=>({...song,canRemove:false})):[]}:query.data;
  return <Playlist key={viewer.scope+':'+eventId} data={data} viewer={viewer}/>;
}

function Playlist({data,viewer}:{data:Data;viewer:Viewer}){
  const beta=useContext(BetaSurface),client=useQueryClient();
  const record=useDurableRecord({key:'qgroup:rebuild:activity-draft:playlist:v1:'+viewer.scope+':'+data.id,scope:viewer.scope,seed:blank,parse:raw=>Draft.parse(JSON.parse(raw)),dirty:value=>!!value.editId||!!value.song.title||!!value.song.artist||!!value.song.version||!!value.import?.url||!!value.import?.preview,pending:value=>!!value.pending});
  const [message,setMessage]=useOperationMessage(),[showAdd,setShowAdd]=useState(false),[term,setTerm]=useState(''),[searched,setSearched]=useState(''),[personId,setPersonId]=useState(''),[filter,setFilter]=useState('all'),[copyFrom,setCopyFrom]=useState('');
  const [mode,setMode]=useState('mine'),[editorMode,setEditorMode]=useState('search'),[settingsOpen,setSettingsOpen]=useState(false),[copyOpen,setCopyOpen]=useState(false),[showImport,setShowImport]=useState(false),[expanded,setExpanded]=useState<string|null>(null);
  // Beta restores draft data without opening a dialog when its playlist tab mounts.
  useEffect(()=>{if(!beta&&!record.loading&&record.value.import)setShowImport(true);},[beta,record.loading,record.epoch]);
  const seat=useWorkspaceSelf();
  const own=data.people.filter(p=>p.canReply),person=own.find(p=>p.id===(personId||seat))??own[0];
  const selected=data.songs.filter(s=>s.status==='selected'),proposed=data.songs.filter(s=>s.status==='proposed');
  const blocked=!!data.blocker||data.locked||!data.enabled;
  const search=useQuery({queryKey:['private',viewer.scope,'song-search',data.id,searched],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist/search',{params:{id:data.id},query:{term:searched}}),enabled:!!searched,staleTime:3600000});
  const sourceIds=[...new Set(data.songs.flatMap(s=>s.sourceId?[s.sourceId]:[]))].sort();
  const artwork=useQuery({queryKey:['private',viewer.scope,'playlist-artwork',data.id,sourceIds],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist/artwork',{params:{id:data.id}}),enabled:sourceIds.length>0,staleTime:3600000,retry:false});
  const covers=new Map(artwork.data?.songs.map(s=>[s.sourceId,s.artworkUrl]));
  for(const song of search.data?.songs??[])if(song.sourceId&&song.artworkUrl)covers.set(song.sourceId,song.artworkUrl);
  function edit(song:DraftValue['song'],editId=''){record.change({...record.value,song,editId});setShowAdd(true);setEditorMode('manual');setMessage('');}
  async function run(input:z.infer<typeof PlaylistCommand>,retry=false,fromSearch=false){
    if(!record.begin())return;
    setMessage('');
    const pending=retry?record.value.pending:{key:crypto.randomUUID(),input,...(fromSearch?{fromSearch:true}:{})};
    if(!pending){record.setBusy(false);return;}
    const next={...record.value,pending};
    let accepted = false;
    try{
      if(!retry){if(!await record.persist(next))return;record.replace(next);}
      const result=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/playlist',{params:{id:data.id},body:pending.input,requestId:pending.key,requestScope:viewer.scope});
      accepted = true;
      if(!record.active.current)return;
      const cleared=pending.input.command==='import'?{...record.value,import:undefined,pending:undefined}:['add','edit'].includes(pending.input.command)&&!pending.fromSearch?{...blank(),import:record.value.import}:{...record.value,pending:undefined};
      if(!await record.persist(cleared,false,uiText('歌單已保存，但本機記錄失敗。請重新載入頁面。')))throw Error('storage');
      record.replace(cleared);if(['add','edit'].includes(pending.input.command)&&!pending.fromSearch)setShowAdd(false);if(pending.input.command==='import')setShowImport(false);
      await client.invalidateQueries({queryKey:['private',viewer.scope,'playlist',data.id]});
      if(['add','import'].includes(pending.input.command)&&!data.canManage)setMode('proposals');
      setMessage(pending.input.command==='import'?uiText('已匯入 ')+result.added+uiText(' 首，略過重複 ')+result.duplicates+uiText(' 首。'):result.duplicate?uiText('這首歌已在歌單中，請直接查看或回覆。'):pending.input.command==='reply'?'':uiText('歌單已保存。'), 'success');
    }catch(error){
      if(!record.active.current)return;
      if(!accepted&&error instanceof ApiError&&[400,403,404,409].includes(error.status)){
        const cleared={...record.value,pending:undefined};if(await record.persist(cleared))record.replace(cleared);
        await client.invalidateQueries({queryKey:['private',viewer.scope,'playlist',data.id]});
      }
      reportOperationFailure(setMessage,error,accepted,uiText('重試保存'));
    }finally{record.setBusy(false);}
  }
  const action=(input:z.infer<typeof PlaylistCommand>)=>void run(input);
  function reply(song:Song,patch:{level?:z.infer<typeof SongLevel>;wants?:boolean}){
    if(!person)return;const old=song.replies.find(r=>r.attendeeId===person.id);
    action({command:'reply',songId:song.id,attendeeId:person.id,revision:old?.revision??0,level:patch.level??old?.level??'unknown',wants:patch.wants??old?.wants??false});
  }
  const displayed=selected.filter(song=>filter==='nobody'?song.counts.yes===0&&song.counts.partial===0:filter==='mine'?!!person&&song.replies.some(r=>r.attendeeId===person.id&&r.wants):filter==='unanswered'?!!person&&(!song.replies.some(r=>r.attendeeId===person.id&&r.level!=='unknown')):true);
  const disabled=record.locked||blocked;
  const feedback=<><DraftFeedback placement="inline" form={{...record,message:message||record.message}}/>{record.value.pending&&<><Button variant="secondary" size="sm" disabled={record.busy||record.unavailable} onClick={()=>void run(record.value.pending!.input,true)}>重試保存</Button></>}</>;
  const activeMode=mode==='mine'&&!person?'stats':mode;
  const answered=selected.filter(s=>s.replies.some(r=>r.attendeeId===person?.id&&r.level!=='unknown')).length;
  const dirty=!!record.value.editId||!!record.value.song.title||!!record.value.song.artist||!!record.value.song.version;
  const participantCount=data.people.length?data.people.filter(p=>p.status==='confirmed').length:selected[0]?selected[0].counts.yes+selected[0].counts.partial+selected[0].counts.no+selected[0].counts.unknown:0;
  const editorTitle=record.value.editId?uiText('修正歌曲資料'):data.canManage?uiText('新增歌曲'):uiText('投稿歌曲');
  function openEditor(){setShowAdd(true);setEditorMode(dirty?'manual':'search');setMessage('');}
  function countsDetail(song:Song){
    return <div className="playlist-detail" id={'song-detail-'+song.id}>
      <div className="playlist-counts" aria-label="正式參加者回覆">
        {Object.entries(levels).map(([level,label])=><span key={level}>{label} <strong>{song.counts[level as keyof typeof levels]}</strong></span>)}
        <span>想唱 <strong>{song.counts.wants}</strong></span>
      </div>
      {song.counts.waitingYes+song.counts.waitingWants>0&&<Text tone="muted">候補：{song.counts.waitingYes} 會唱 · {song.counts.waitingWants} 想唱</Text>}
      {data.people.length>0&&<ul className="playlist-person-list">{data.people.map(p=>{
        const r=song.replies.find(r=>r.attendeeId===p.id);
        return <li key={p.id}><span>{p.name}{p.status!=='confirmed'&&<small>{p.status==='waiting'?'候補':'待確認'}</small>}</span><span>{levels[r?.level??'unknown']}{r?.wants?' · 想唱':''}</span></li>;
      })}</ul>}
    </div>;
  }
  function songRow(song:Song,index:number){
    const mine=song.replies.find(r=>r.attendeeId===person?.id),counts=song.counts,isExpanded=expanded===song.id;
    const hasReplies=counts.yes+counts.partial+counts.no>0;
    return <article className="playlist-song" key={song.id} data-answered={mine?.level&&mine.level!=='unknown'||undefined}>
      <div className="playlist-song-main">
        <SongCover url={song.sourceId?covers.get(song.sourceId):null}/>
        <div className="playlist-song-info">
          <Heading level={3}>{song.title}</Heading>
          {(song.artist||song.version||song.durationMs!=null)&&<Text tone="muted">{[song.artist,song.version,duration(song.durationMs)].filter(Boolean).join(' · ')}</Text>}
          <Button size="sm" variant="ghost" className="playlist-summary" aria-label={'查看 '+song.title+' 的回覆'} aria-expanded={isExpanded} aria-controls={'song-detail-'+song.id} onClick={()=>setExpanded(isExpanded?null:song.id)}>
            {hasReplies||counts.wants?<>{counts.yes>0&&<span>{counts.yes} 人會唱</span>}{counts.partial>0&&<span>{counts.partial} 人會部分</span>}{counts.wants>0&&<span>{counts.wants} 人想唱</span>}{counts.yes+counts.partial+counts.wants===0&&<span>{counts.no} 人不會</span>}</>:<span>尚無會唱回覆</span>}
            <ChevronDown size={13} className={isExpanded?'is-expanded':''}/>
          </Button>
        </div>
        {activeMode==='mine'&&person?<div className="playlist-quick-reply">
          <RadioGroup label={person.name+'的會唱程度：'+song.title} value={mine?.level??'unknown'} disabled={disabled} highlightSelected
            options={[{value:'unknown',label:uiText('未填')},{value:'yes',label:uiText('會唱')},{value:'partial',label:uiText('部分')},{value:'no',label:uiText('不會')}]}
            onValueChange={level=>reply(song,{level:SongLevel.parse(level)})}
            className="playlist-levels" classNames={{legend:'sr-only',options:'playlist-level-options',option:'playlist-level-option',input:'playlist-level-input',label:'playlist-level-label'}}/>
          <Button variant="ghost" className="playlist-wants" aria-label={'想唱 '+song.title} aria-pressed={mine?.wants??false} disabled={disabled} onClick={()=>reply(song,{wants:!mine?.wants})}><Mic2 size={15}/><span>想唱</span></Button>
        </div>:<div className="playlist-stat-values" aria-label="正式參加者回覆">
          <span data-positive={counts.yes>0||undefined}><small>會唱</small>{counts.yes}</span><span><small>部分</small>{counts.partial}</span><span><small>不會</small>{counts.no}</span><span><small>未填</small>{counts.unknown}</span><span data-positive={counts.wants>0||undefined}><small>想唱</small>{counts.wants}</span>
        </div>}
        {data.canManage&&<PopupMenu key={song.id+':'+data.revision+':'+showAdd} className="playlist-row-menu" title={<Ellipsis size={18}/>} label={'管理 '+song.title}>
          <div className="playlist-menu-actions">
            <Button variant="ghost" disabled={disabled||index===0||filter!=='all'} onClick={()=>action({command:'move',revision:data.revision,songId:song.id,direction:'up'})}>上移</Button>
            <Button variant="ghost" disabled={disabled||index===selected.length-1||filter!=='all'} onClick={()=>action({command:'move',revision:data.revision,songId:song.id,direction:'down'})}>下移</Button>
            <Button variant="ghost" disabled={disabled} onClick={()=>edit({title:song.title,artist:song.artist,version:song.version,sourceId:song.sourceId,durationMs:song.durationMs},song.id)}>修正資料</Button>
            <Button variant="ghost" disabled={disabled} onClick={()=>action({command:'remove',revision:data.revision,songId:song.id})}>移除歌曲</Button>
          </div>
        </PopupMenu>}
      </div>
      {isExpanded&&countsDetail(song)}
    </article>;
  }
  return <section className="activity-playlist" aria-label="活動歌單">
    {beta?<BetaPlaylistView viewer={viewer} data={data} authenticated={viewer.authenticated} own={own} person={person} personId={personId} setPersonId={setPersonId}
      mode={activeMode} setMode={setMode} filter={filter} setFilter={setFilter} disabled={disabled} locked={record.locked} busy={record.busy} dirty={dirty}
      feedback={!showAdd&&!showImport?feedback:null} cover={song=><SongCover url={song.sourceId?covers.get(song.sourceId):null}/>}
      openEditor={openEditor} openSettings={()=>setSettingsOpen(true)} openCopy={()=>{setCopyFrom('');setCopyOpen(true);}}
      openImport={()=>{if(!record.value.import)record.change({...record.value,import:blankPlaylistImport(data.revision)});setShowImport(true);setMessage('');}}
      action={action} reply={reply} edit={song=>edit({title:song.title,artist:song.artist,version:song.version,sourceId:song.sourceId,durationMs:song.durationMs},song.id)}/>:<><header className="playlist-header">
      <div className="playlist-heading"><ListMusic size={23}/><Heading level={2}>歌單</Heading>{data.enabled&&<span>{selected.length} 首</span>}{data.locked&&<Badge><LockKeyhole size={12}/> 已鎖定</Badge>}</div>
      <div className="playlist-header-actions">
        {data.canManage&&<Button variant="ghost" aria-label="歌單設定" onClick={()=>setSettingsOpen(true)}><Settings2 size={18}/></Button>}
        {!data.enabled&&data.canManage&&<Button disabled={record.locked||!!data.blocker} onClick={()=>action({command:'settings',revision:data.revision,enabled:true,locked:data.locked})}>啟用歌單</Button>}
        {data.enabled&&(data.canManage||data.canSuggest)&&<Button variant="secondary" disabled={disabled} onClick={()=>{if(!record.value.import)record.change({...record.value,import:blankPlaylistImport(data.revision)});setShowImport(true);setMessage('');}}>匯入歌單</Button>}
        {data.enabled&&(data.canManage||data.canSuggest)&&<Button disabled={disabled} onClick={openEditor}><Plus size={17}/>{dirty?'繼續草稿':data.canManage?'新增歌曲':'投稿歌曲'}</Button>}
      </div>
    </header>
    {!showAdd&&!showImport&&feedback}
    {data.blocker&&<WarningNotice>{data.blocker}</WarningNotice>}
    {data.enabled&&data.locked&&!data.blocker&&<WarningNotice>歌單已鎖定，暫停投稿與回覆。</WarningNotice>}
    {!data.enabled?<WarningNotice>這場活動尚未啟用歌單。</WarningNotice>:<>
      {!viewer.authenticated&&<WarningNotice><Link to={(beta?betaLoginLink('/beta/activities/'+encodeURIComponent(data.id)+'?view=songs'):loginLink('/activities/'+encodeURIComponent(data.id)+'?view=songs'))}>登入</Link>並報名後可投稿與填寫會唱程度。</WarningNotice>}
      {viewer.authenticated&&!own.length&&!data.canManage&&<WarningNotice>本人或同行報名後可投稿與填寫回覆。</WarningNotice>}
        <Tabs listClassName="playlist-view-bar" label="歌單檢視" value={activeMode} onChange={value=>{setMode(value);setFilter('all');}}
          items={[...(person?[{value:'mine',label:uiText('我的回覆')}]:[]),{value:'stats',label:uiText('回覆統計')},...(data.canSuggest||data.canManage||proposed.length?[{value:'proposals',label:uiText('候選投稿'),count:proposed.length}]:[])]}>
      {activeMode!=='proposals'&&<div className="playlist-controls-bar">
      {activeMode==='mine'&&person&&<div className="playlist-person-bar">
        {own.length>1?<Select aria-label="替誰填寫" value={person.id} disabled={record.locked} onChange={e=>setPersonId(e.target.value)}>{own.map(p=><option key={p.id} value={p.id}>{p.name}{p.status==='waiting'?'（候補）':p.status==='tentative'?'（待確認）':''}</option>)}</Select>:<span>{person.name}{person.status==='waiting'?'（候補）':person.status==='tentative'?'（待確認）':''}</span>}
        <div className="playlist-progress"><span role="status">已填 {answered} / {selected.length}</span><progress aria-label="歌曲填寫進度" value={answered} max={selected.length||1}/></div>
      </div>}
        {activeMode==='stats'&&<span className="playlist-stat-note">{participantCount} 位正式參加者</span>}
        <Select aria-label="篩選歌曲" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">全部歌曲</option><option value="nobody">沒人會唱</option>{person&&<><option value="mine">我想唱的</option><option value="unanswered">我尚未填寫</option></>}
        </Select>
      </div>}
      {activeMode==='stats'&&<div className="playlist-stats-heading"><span/><div><span>會唱</span><span>部分</span><span>不會</span><span>未填</span><span>想唱</span></div>{data.canManage&&<span/>}</div>}
      {activeMode==='proposals'?<section className="playlist-proposals" aria-label="候選投稿">
        {proposed.length===0?<EmptyNotice>暫無投稿。{data.canManage?'報名者投稿後，可在這裡採納。':'投稿歌曲後，等待發起者採納。'}</EmptyNotice>:proposed.map(s=><article className="playlist-proposal" key={s.id}>
          <div className="playlist-proposal-info"><SongCover url={s.sourceId?covers.get(s.sourceId):null}/><div><Heading level={3}>{s.title}</Heading>{(s.artist||s.version)&&<Text tone="muted">{[s.artist,s.version].filter(Boolean).join(' · ')}</Text>}{s.submittedBy&&<small>投稿：{s.submittedBy}</small>}</div></div>
          <div className="playlist-proposal-actions">{data.canManage&&<Button size="sm" disabled={disabled} onClick={()=>action({command:'decide',revision:data.revision,songId:s.id,selected:true})}>採納</Button>}{s.canRemove&&<Button size="sm" variant="ghost" disabled={disabled} onClick={()=>action({command:'remove',revision:data.revision,songId:s.id})}>{data.canManage?'略過':'撤回'}</Button>}</div>
        </article>)}
      </section>:selected.length===0?<EmptyNotice>尚無歌曲。{data.canManage?'新增歌曲或採納投稿後即可填寫回覆。':'可先投稿想唱的歌曲。'}</EmptyNotice>:displayed.length===0?<EmptyNotice>沒有符合篩選條件的歌曲。</EmptyNotice>:<div className={'playlist-songs playlist-mode-'+activeMode}>{displayed.map(s=>songRow(s,selected.indexOf(s)))}</div>}</Tabs>
    </>}</>}
    <Dialog locked={record.busy} open={showAdd} title={editorTitle} closeLabel="關閉歌曲編輯" className="kimi yj-dialog playlist-editor-dialog" disablePointerDismissal onOpenChange={setShowAdd}>
      {showAdd&&<>
        {feedback}
        {editorMode==='search'&&!record.value.editId?<>
          <form className="playlist-search-form" onSubmit={e=>{e.preventDefault();if(term.trim().length>=2)setSearched(term.trim());}}>
            <Field label="歌名或歌手"><input placeholder="輸入歌名或歌手" autoFocus value={term} maxLength={100} disabled={record.locked} onChange={e=>setTerm(e.target.value)}/></Field>
            <Button type="submit" variant="secondary" loading={search.isFetching} disabled={record.locked||term.trim().length<2}>搜尋</Button>
          </form>
          {search.error&&<ErrorNotice actions={<><Button variant="ghost" size="sm" disabled={record.locked} onClick={()=>void search.refetch()}>重試搜尋</Button></>}>搜尋暫時無法使用，可重試或自訂輸入。</ErrorNotice>}
          {search.data&&!search.data.available&&<ErrorNotice actions={<><Button variant="ghost" size="sm" disabled={record.locked} onClick={()=>void search.refetch()}>重試搜尋</Button></>}>{search.data.message}</ErrorNotice>}
          {search.data?.available&&search.data.songs.length===0&&<EmptyNotice>查無歌曲。</EmptyNotice>}
          {!!search.data?.songs.length&&<ul className="playlist-search-results">{search.data.songs.map(s=>{
            const existing=data.songs.find(song=>!!s.sourceId&&s.sourceId===song.sourceId||normalized(song.title)===normalized(s.title)&&normalized(song.artist)===normalized(s.artist)&&normalized(song.version)===normalized(s.version));
            const label=existing?existing.status==='selected'?'已加入':'已投稿':data.canManage?'加入':'投稿';
            return <li key={s.sourceId}><Button variant="ghost" type="button" className="playlist-search-pick" aria-label={label+' '+s.title+' · '+s.artist} disabled={disabled||!!existing||search.isFetching} onClick={()=>{
              const {artworkUrl:_,...song}=s;void run({command:'add',revision:data.revision,song},false,true);
            }}><SongCover url={s.artworkUrl}/><span className="playlist-search-info"><strong>{s.title}</strong><span>{s.artist}</span>{duration(s.durationMs)&&<small>{duration(s.durationMs)}</small>}</span><span className="playlist-search-action">{existing?<Check size={16}/>:<Plus size={16}/>}<span>{label}</span></span></Button></li>;
          })}</ul>}
          <div className="playlist-search-fallback"><Button variant="ghost" disabled={record.locked} onClick={()=>{setEditorMode('manual');setMessage('');}}>找不到歌曲？自訂輸入</Button></div>
        </>:<form onSubmit={e=>{
          e.preventDefault();const song=PlaylistSongInput.safeParse(record.value.song);
          if(!song.success){setMessage(uiText('請填寫歌名並核對欄位長度。'), 'error');return;}
          action(record.value.editId?{command:'edit',revision:data.revision,songId:record.value.editId,song:song.data}:{command:'add',revision:data.revision,song:song.data});
        }}>
          {!record.value.editId&&<Button variant="ghost" className="playlist-back-search" disabled={record.locked} onClick={()=>{setEditorMode('search');setMessage('');}}><ArrowLeft size={15}/>返回搜尋</Button>}
          <div className="playlist-song-fields">
            <Field label="歌名" required><input autoFocus value={record.value.song.title} maxLength={160} disabled={record.locked} onChange={e=>record.change({...record.value,song:{...record.value.song,title:e.target.value}})}/></Field>
            <Field label="歌手"><input value={record.value.song.artist} maxLength={160} disabled={record.locked} onChange={e=>record.change({...record.value,song:{...record.value.song,artist:e.target.value}})}/></Field>
            <Field label="版本／點歌編號" hint="選填，例如 TV size 或 JOYSOUND 編號"><input value={record.value.song.version} maxLength={100} disabled={record.locked} onChange={e=>record.change({...record.value,song:{...record.value.song,version:e.target.value}})}/></Field>
          </div>
          {record.value.editId&&<Text tone="muted">修正會保留回覆；換歌請移除後新增。</Text>}
          <div className="playlist-editor-actions"><Button variant="ghost" disabled={record.locked} onClick={()=>{record.change({...blank(),import:record.value.import});setShowAdd(false);}}>取消</Button><Button type="submit" disabled={disabled||!record.value.song.title.trim()} loading={record.busy}>{record.value.editId?'儲存修正':data.canManage?'加入歌單':'送出投稿'}</Button></div>
        </form>}
      </>}
    </Dialog>
    <PlaylistImportDialog open={showImport} onOpenChange={setShowImport} draft={record.value.import??blankPlaylistImport(data.revision)}
      onChange={draft=>record.change({...record.value,import:draft})} existing={data.songs} limit={200} revision={data.revision} locked={disabled} feedback={feedback} candidate={!data.canManage}
      parse={async url=>{if(!record.begin())throw Error(uiText('請先處理目前的歌單操作。'));try{return await authHttp(viewer).requestContract('POST /api/v2/activities/:id/playlist/parse',{params:{id:data.id},body:{url},requestScope:viewer.scope});}finally{if(record.active.current)record.setBusy(false);}}}
      submit={(songs,revision)=>action({command:'import',revision,songs})}/>
    <Dialog locked={record.busy} open={settingsOpen} title="歌單設定" closeLabel="關閉歌單設定" className="kimi yj-dialog playlist-settings-dialog" onOpenChange={setSettingsOpen}>
      <div className="playlist-setting-row"><div><strong>投稿與回覆</strong><Text tone="muted">鎖定後保留歌單，暫停修改。</Text></div><Button variant="secondary" disabled={record.locked||!!data.blocker||!data.enabled} onClick={()=>{setSettingsOpen(false);action({command:'settings',revision:data.revision,enabled:true,locked:!data.locked});}}>{data.locked?'解鎖歌單':'鎖定歌單'}</Button></div>
      {!beta&&<div className="playlist-setting-row"><div><strong>複製其他活動的歌單</strong><Text tone="muted">僅複製歌曲，不帶入回覆。</Text></div><Button variant="secondary" disabled={disabled} onClick={()=>{setSettingsOpen(false);setCopyOpen(true);}}><Copy size={15}/>複製</Button></div>}
      <div className="playlist-setting-row"><div><strong>歌單功能</strong><Text tone="muted">停用後隱藏歌單，資料仍保留。</Text></div><Button variant="ghost" disabled={record.locked||!!data.blocker} onClick={()=>{setSettingsOpen(false);action({command:'settings',revision:data.revision,enabled:!data.enabled,locked:data.locked});}}>{data.enabled?'停用歌單':'啟用歌單'}</Button></div>
    </Dialog>
    <Dialog locked={record.busy} open={copyOpen} title="複製歌單" closeLabel="關閉複製歌單" className="kimi yj-dialog playlist-settings-dialog" onOpenChange={setCopyOpen}>
      <form onSubmit={e=>{e.preventDefault();const source=copyFrom.trim().match(/\/activities\/([^/?#]+)/)?.[1]??copyFrom.trim();if(source){setCopyOpen(false);action({command:'copy',revision:data.revision,sourceEventId:source});}}}>
        {beta&&<p className="task-hint">僅複製正式歌曲，不帶入回覆。</p>}
        {beta&&copyOpen&&<PlaylistSources viewer={viewer} current={data.id} value={copyFrom} choose={setCopyFrom} disabled={disabled}/>}
        {beta?<details className="task-details"><summary>貼上其他活動連結</summary>
          <Field label="來源活動 ID 或網址"><input value={copyFrom} disabled={disabled} onChange={e=>setCopyFrom(e.target.value)}/></Field>
        </details>:<Field label="來源活動 ID 或網址"><input value={copyFrom} disabled={disabled} onChange={e=>setCopyFrom(e.target.value)}/></Field>}
        <div className="playlist-editor-actions"><Button type="submit" disabled={disabled||!copyFrom.trim()}>複製正式歌曲</Button></div>
      </form>
    </Dialog>
  </section>;
}
