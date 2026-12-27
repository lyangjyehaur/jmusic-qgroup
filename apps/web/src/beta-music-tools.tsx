import {useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {SaveMusicFields, type MusicProfile, type MusicCatalog} from '@qgroup/contracts';
import type {z} from 'zod';
import {Link,useLocation} from './router';
import {scopedHttp} from './http';
import {MusicMemberAccess,type Member} from './member-access';
import {Failure,LoadingNotice} from './shared';
import {BetaPersonalPage} from './beta-personal-page';
import {BetaButton,BetaInput,BetaTextarea} from './beta-ui';
import {BetaCheckbox,BetaSelect} from './beta-fields';
import {BetaDialog} from './beta-dialog';
import {DraftFeedback} from './draft-feedback';
import {DraftLeaveConfirmation} from './draft-navigation';
import {useMusicFields} from './music-fields';
import {useMusicContact} from './music-contact';
import {useMusicCatalogQuery} from './music-catalog-query';
import {useMusicSelection} from './music-selection-controller';
import {MusicShareContent} from './music-share';
import {BetaContact} from './beta-contact';
import {betaMyMusic,betaMusicContact} from './beta-personal-navigation';
import {useBetaListPosition} from './beta-list-navigation';
import './beta-music-tools.css';

export function BetaMusicFields(){return <BetaPersonalPage title="成分資料" legacy="/me/music/details" fallback={betaMyMusic}>
  {()=> <MusicMemberAccess purpose="編輯成分資料">{viewer=><FieldsLoader key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}</MusicMemberAccess>}
</BetaPersonalPage>;}
function FieldsLoader({viewer}:{viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'music-fields',viewer.musicEpoch],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music/fields',{signal}),refetchOnMount:'always',refetchOnWindowFocus:false});
  return query.isPending||!query.isFetchedAfterMount&&!query.error?<LoadingNotice>正在讀取成分資料…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<FieldsEditor viewer={viewer} initial={query.data!}/>;
}
function FieldsEditor(props:Parameters<typeof useMusicFields>[0]){
  useBetaListPosition(true,props.viewer.scope);
  const form=useMusicFields(props),{saved,draft,record}=form;
  const [open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null),location=useLocation();
  const customValid=draft.genderChoice!=='custom'||draft.genderCustom===saved.gender;
  const genderOptions:[typeof draft.genderChoice,string][]=[['','不填'],['female','女'],['male','男']];
  if(!['','female','male'].includes(saved.gender)||draft.genderChoice==='custom')genderOptions.push(['custom','保留原值']);
  const busy=form.busy||record.saving,locked=form.locked||record.saving,valid=(!!draft.pending||customValid)&&SaveMusicFields.safeParse({profileId:draft.profileId,musicEpoch:draft.musicEpoch,revision:draft.revision,name:draft.name,note:draft.note,gender:draft.genderChoice==='custom'?draft.genderCustom:draft.genderChoice,genderPublic:draft.genderPublic}).success;
  async function close(){if(!busy&&await record.canLeave())setOpen(false);}
  const feedback=<DraftFeedback form={{...record,message:form.message||record.message}} navigation={false} placement="inline" showProgress/>;
  return <>
    <section className="sheet beta-music-data"><div className="row"><h2>{saved.name}</h2><BetaButton ref={trigger} variant="quiet" disabled={busy||record.loading} onClick={()=>setOpen(true)}>編輯成分資料</BetaButton></div>
      <dl><div><dt>性別</dt><dd>{saved.gender==='female'?'女':saved.gender==='male'?'男':saved.gender||'不填'} · {saved.genderPublic?'公開':'不公開'}</dd></div><div><dt>私人留言</dt><dd>{saved.note||'未填寫'}</dd></div></dl>
      <Link className="quiet" to={betaMusicContact} state={{betaFrom:location.pathname+location.search}}>聯絡 QQ</Link>
      {!open&&feedback}
    </section>
    {open&&<BetaDialog title="編輯成分資料" closeLabel="關閉成分資料" returnFocus={trigger} locked={busy} onClose={()=>void close()} footer={<>
      {form.dirty&&!draft.pending&&<BetaButton variant="quiet" disabled={locked} onClick={()=>void form.rebase()}>核對目前資料</BetaButton>}
      <BetaButton disabled={busy||form.unavailable||!form.dirty&&!draft.pending||!valid} onClick={async()=>{if(await form.save())setOpen(false);}}>{draft.pending?'重試保存資料':'保存成分資料'}</BetaButton>
    </>}>
      <div className="beta-music-data-form">
        <label>成分稱呼<BetaInput aria-label="成分稱呼" value={draft.name} maxLength={Math.max(48,props.initial.name.length)} disabled={locked} onChange={event=>form.edit({name:event.target.value})} aria-describedby="beta-music-name-help"/></label>
        <p id="beta-music-name-help">1–24 字，同步站內稱呼與活動名冊。</p>
        <BetaSelect label="性別" value={draft.genderChoice} options={genderOptions} disabled={locked} onChange={value=>form.edit({genderChoice:value,genderCustom:value==='custom'?saved.gender:draft.genderCustom,genderPublic:value?draft.genderPublic:false})}/>
        {draft.genderChoice==='custom'&&<label>自訂性別<BetaInput aria-label="自訂性別" value={draft.genderCustom} readOnly/><small>保留歷史資料；修改時請選擇不填、男或女。</small></label>}
        {!customValid&&!draft.pending&&<p role="alert">原自訂性別已變更，請選擇目前原值、不填、男或女。</p>}
        <BetaCheckbox label="在成分卡公開性別" value={draft.genderPublic} disabled={locked||!draft.genderChoice} onChange={genderPublic=>form.edit({genderPublic})}/>
        <p>未公開的性別不提供給其他成分會員。</p>
        <label>私人留言<BetaTextarea aria-label="私人留言" rows={3} maxLength={Math.max(280,props.initial.note.length)} value={draft.note} disabled={locked} onChange={event=>form.edit({note:event.target.value})}/></label>
        <p>最多 140 字，可清空。僅對將你列為推薦首位的成分會員顯示；成分卡與比較頁依預設排序，資料較少的推薦不顯示。</p>
        {form.comparison&&<details open><summary>目前已保存的成分資料</summary><p>{saved.name} · {saved.gender||'不填'} · {saved.genderPublic?'公開':'不公開'}</p><p>{saved.note||'未填寫留言'}</p></details>}
        {feedback}
      </div>
    </BetaDialog>}
    <DraftLeaveConfirmation form={record}/>
  </>;
}

export function BetaMusicContact(){return <BetaPersonalPage title="聯絡 QQ" legacy="/me/music/contact" fallback={betaMyMusic}>
  {viewer=><ContactLoader key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}
</BetaPersonalPage>;}
function ContactLoader({viewer}:{viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'music-contact',viewer.musicEpoch],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music/contact',{signal}),refetchOnMount:'always'});
  return query.isPending||!query.isFetchedAfterMount&&!query.error?<LoadingNotice>正在讀取聯絡 QQ…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<ContactEditor viewer={viewer} initial={query.data!}/>;
}
function ContactEditor(props:Parameters<typeof useMusicContact>[0]){
  useBetaListPosition(true,props.viewer.scope);
  const form=useMusicContact(props),{saved,draft,record}=form,[open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null),location=useLocation();
  const busy=form.busy||record.saving,locked=form.locked||record.saving,valid=/^(?:[0-9]{4,12})?$/.test(draft.contactQQ);
  async function close(){if(!busy&&await record.canLeave())setOpen(false);}
  const feedback=<DraftFeedback form={{...record,message:form.message||record.message}} navigation={false} placement="inline" showProgress/>;
  return <>
    <section className="sheet beta-music-data"><div className="row"><h2>目前聯絡 QQ</h2>{saved.source!=='legacy'&&<BetaButton ref={trigger} variant="quiet" disabled={busy||record.loading} onClick={()=>setOpen(true)}>編輯聯絡 QQ</BetaButton>}</div>
      {saved.contactQQ?<BetaContact qq={saved.contactQQ}/>:<p>未填寫聯絡 QQ。</p>}
      {saved.source==='legacy'?<p>此 QQ 僅由管理員更正。</p>:<p>同好可用此 QQ 查詢與比較你的成分。</p>}
      <Link className="quiet" to={'/beta/people/'+encodeURIComponent(saved.profileId)} state={{betaFrom:location.pathname+location.search}}>查看我的成分卡</Link>
      {!open&&feedback}
    </section>
    {open&&<BetaDialog title="編輯聯絡 QQ" closeLabel="關閉聯絡 QQ" returnFocus={trigger} locked={busy} onClose={()=>void close()} footer={<>
      {form.dirty&&!draft.requestKey&&<BetaButton variant="quiet" disabled={locked} onClick={()=>void form.rebase()}>核對目前聯絡 QQ</BetaButton>}
      <BetaButton disabled={busy||form.unavailable||!form.dirty&&!draft.requestKey||!valid} onClick={async()=>{if(await form.save())setOpen(false);}}>{draft.requestKey?'重試保存聯絡 QQ':'保存聯絡 QQ'}</BetaButton>
    </>}>
      <div className="beta-music-data-form"><label>聯絡 QQ<BetaInput aria-label="聯絡 QQ" inputMode="numeric" autoComplete="off" value={draft.contactQQ} maxLength={24} disabled={locked} aria-describedby="beta-music-contact-help" onChange={event=>{record.change({...draft,contactQQ:event.target.value});form.setMessage('');}}/></label>
      <p id="beta-music-contact-help">4–12 位數字，選填，留空可清除。</p>{form.dirty&&!valid&&<p role="alert">QQ 號須為 4–12 位數字，或留空清除。</p>}
      {saved.contactQQ!==draft.contactQQ&&<small>目前已保存：{saved.contactQQ||'未填寫'}</small>}{feedback}</div>
    </BetaDialog>}
    <DraftLeaveConfirmation form={record}/>
  </>;
}

export function BetaMusicShare(){return <BetaPersonalPage title="分享成分" legacy="/me/music/share" fallback={betaMyMusic}>
  {viewer=><ShareLoader key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}
</BetaPersonalPage>;}
function ShareLoader({viewer}:{viewer:Member}){
  const profile=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal}),refetchOnMount:'always'}),catalog=useQuery(useMusicCatalogQuery());
  const error=profile.error??(catalog.data?null:catalog.error);
  if(error)return <Failure error={error} retry={()=>{void profile.refetch();void catalog.refetch();}}/>;
  if(!profile.isFetchedAfterMount||profile.data===undefined||!catalog.data)return <LoadingNotice>正在確認成分…</LoadingNotice>;
  return <ShareEditor viewer={viewer} initial={profile.data} entries={catalog.data.entries}/>;
}
function ShareEditor(props:{viewer:Member;initial:MusicProfile;entries:z.infer<typeof MusicCatalog>['entries']}){
  const selection=useMusicSelection({...props,workspace:'beta'});
  return <><DraftFeedback form={selection.record} navigation={false} placement="inline"/><MusicShareContent selection={selection} beta/><DraftLeaveConfirmation form={selection.record}/></>;
}
