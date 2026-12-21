import { useRef, useState } from 'react';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { SaveNickname, type Viewer } from '@qgroup/contracts';
import { useSession } from './shared';
import { profileClient } from './account-profile-controller';
import {useGroupPage} from './group-page-context';
function useLabel(){return useGroupPage()?'本群稱呼':'站內稱呼';}
import { errorText } from './language';
import { useNicknameEditor } from './account-profile-controller';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton, BetaInput } from './beta-ui';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import { betaLoginLink } from './beta-navigation';
import { betaMe, betaMyProfile, betaPersonalReturn } from './beta-personal-navigation';
import './beta-settings.css';

type Member = Extract<Viewer, { authenticated: true }>;
export default function BetaAccountProfile() {
  const label=useLabel();
  const session = useSession(), location = useLocation();
  const from = betaPersonalReturn(location.state?.betaFrom);
  const back = from === betaMyProfile ? betaMe : from;
  if (session.data?.authenticated && !session.isError) return <ProfileLoader key={session.data.scope} viewer={session.data} back={back}/>;
  return <BetaShell focusPage legacy="/me/profile"><div className="beta-personal beta-settings">
    <BetaBack to={back} label={null}>返回</BetaBack><h1>{label}</h1>
    {session.isPending ? <p role="status">正在確認帳號…</p> : session.isError ? <><p role="alert">{errorText(session.error)}</p><BetaButton variant="secondary" onClick={() => void session.refetch()}>重新讀取</BetaButton></> : <>
      <p>登入後可修改{label}。</p><Link className="btn" to={betaLoginLink(betaMyProfile)}>登入</Link>
    </>}
  </div></BetaShell>;
}
function ProfileLoader({viewer,back}:{viewer:Member;back:string}) {
  const label=useLabel();
  const profile = useQuery({queryKey:['private',viewer.scope,'account-profile'],refetchOnMount:'always',
    queryFn:profileClient(viewer).read});
  if(profile.isFetchedAfterMount && profile.data && !profile.error) return <NicknameEditor viewer={viewer} initial={profile.data} back={back}/>;
  return <BetaShell focusPage legacy="/me/profile"><div className="beta-personal beta-settings">
    <BetaBack to={back} label={null}>返回</BetaBack><h1>{label}</h1>
    {profile.error ? <><p role="alert">{errorText(profile.error)}</p><BetaButton variant="secondary" onClick={()=>void profile.refetch()}>重新讀取</BetaButton></> : <p role="status">正在讀取稱呼…</p>}
  </div></BetaShell>;
}
function NicknameEditor({viewer,initial,back}:Parameters<typeof useNicknameEditor>[0]&{back:string}) {
  const label=useLabel();
  const form=useNicknameEditor({viewer,initial}),input=useRef<HTMLInputElement>(null);
  const [reviewed,setReviewed]=useState(false);
  const locked=form.locked||form.record.saving;
  const valid=SaveNickname.safeParse({nickname:form.draft.nickname,revision:form.draft.revision}).success;
  async function save(){
    const focus=document.activeElement;
    if(await form.save())requestAnimationFrame(()=>{
      if(document.activeElement===focus||document.activeElement===document.body)input.current?.focus({preventScroll:true});
    });
  }
  async function readLatest(){if(await form.rebase())setReviewed(true);}
  return <BetaShell focusPage legacy="/me/profile" accountDisabled={locked}><div className="beta-personal beta-settings">
    <BetaBack to={back} label={null}>返回</BetaBack><h1>{label}</h1>
    <form className="sheet" onSubmit={event=>{event.preventDefault();void (form.needsRebase?readLatest():save());}}>
      <BetaInput aria-label={label} ref={input} id="beta-nickname" value={form.draft.nickname} maxLength={48} autoComplete="nickname" disabled={locked}
        aria-describedby="beta-nickname-help" aria-invalid={form.dirty&&!valid||undefined} onChange={event=>form.change(event.target.value)}/>
      <p id="beta-nickname-help" className="beta-settings-hint">1–24 字，套用至成分與活動名冊。</p>
      <DraftFeedback form={form.record} navigation={false} placement="inline" showProgress/>
      {reviewed && form.dirty && <p className="beta-settings-notice">目前稱呼：{form.saved.nickname}</p>}
      {form.message && (form.dirty||form.draft.requestKey) && <p className="beta-settings-notice" role="status">{form.message}</p>}
      {(form.dirty||form.draft.requestKey) && <div className="beta-settings-actions">
        <BetaButton type="submit" disabled={form.unavailable||form.sending||form.record.saving||!form.needsRebase&&!valid}>
          {form.sending?'正在處理…':form.needsRebase?'讀取最新稱呼':form.draft.requestKey?'重試修改':'保存稱呼'}
        </BetaButton>
      </div>}
    </form>
    <DraftLeaveConfirmation form={form.record}/>
  </div></BetaShell>;
}
