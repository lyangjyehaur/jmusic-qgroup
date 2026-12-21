import './kimi/generated/account.css';
import { DraftFeedback } from './draft-feedback';
import { Link } from './router';
import { useQuery } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { Button, Field } from './kimi-ui';
import { SaveNickname, type Viewer } from '@qgroup/contracts';
import {useGroupPage} from './group-page-context';
import { loginLink } from './auth-session';
import { Failure, LoadingNotice, PageIntro, usePageSessionQuery } from './shared';
import { profileClient,useNicknameEditor } from './account-profile-controller';

export function AccountProfilePage() {
  const group=useGroupPage();
  const sessionQuery=usePageSessionQuery();
  const session = useQuery(sessionQuery);
  return <><PageIntro title={group?'本群稱呼':'站內稱呼'} back={<Link className="back-link" to="/me/accounts">回到帳號</Link>}/>{session.isPending ? <LoadingNotice>正在確認帳號…</LoadingNotice> : session.error ? <Failure error={session.error} retry={() => void session.refetch()} /> : !session.data.authenticated ? <Link to={loginLink('/me/profile')}>登入</Link> : <ProfileLoader key={session.data.scope} viewer={session.data} />}</>;
}
function ProfileLoader({ viewer }: { viewer: Viewer }) {
  const http=profileClient(viewer);
  const profile = useQuery({ queryKey: ['private', viewer.scope, 'account-profile'], queryFn: http.read });
  return profile.isPending ? <LoadingNotice>正在讀取稱呼…</LoadingNotice> : profile.error ? <Failure error={profile.error} retry={() => void profile.refetch()} /> : <NicknameEditor viewer={viewer} initial={profile.data} />;
}
function NicknameEditor({ viewer, initial }: { viewer: Viewer; initial: Parameters<typeof useNicknameEditor>[0]['initial'] }) {
  const group=useGroupPage();
  const form=useNicknameEditor({viewer,initial}),{saved,draft,message,record,sending,dirty,locked,unavailable,save,rebase}=form;
  return <>
    <Surface className="detail auth-panel"><form className="form-layout" onSubmit={event => { event.preventDefault(); void save(); }}>
      <Text>目前稱呼：{saved.nickname}</Text><Field label={group?'本群稱呼':'站內稱呼'}><input value={draft.nickname} maxLength={48} autoComplete="nickname" disabled={locked} onChange={event => { form.change(event.target.value); }} aria-describedby="nickname-help" /></Field>
      <Text id="nickname-help">{group?'1–24 字。僅修改本群成分稱呼與活動名冊。':'1–24 字。修改會同步成分稱呼與活動名冊，不更換帳號，也不修改 QQ 暱稱、付款歸屬或既有帳單。'}</Text>
      <div className="form-actions">{dirty && !draft.requestKey && <Button type="button" variant="secondary" disabled={locked} onClick={() => void rebase()}>核對目前稱呼，保留輸入</Button>}<Button type="submit" loading={sending} disabled={!dirty || unavailable || !SaveNickname.safeParse({ nickname: draft.nickname, revision: draft.revision }).success}>{draft.requestKey ? '重試修改' : '保存稱呼'}</Button></div>

    </form>
    <DraftFeedback form={{...record,message:message||record.message}}/></Surface>
  </>;
}
