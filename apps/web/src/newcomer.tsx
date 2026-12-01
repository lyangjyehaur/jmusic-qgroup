import { Heading, Surface, Text } from 'yahha-ui';
import { Failure, Notice, PageIntro, useSession } from './shared';
import { loginLink } from './auth';
import { ActionLink } from './action-link';
import { useMusicWorkspace } from './music-selection';

type NewcomerState =
  | { kind: 'guest'; loginAvailable: boolean }
  | { kind: 'profile'; saved: boolean; dirty: boolean; selectedCount: number };

export function hasSavedMusicSelections(profile: { selections: readonly unknown[] } | null | undefined) {
  return (profile?.selections.length ?? 0) > 0;
}

export function NewcomerPage() {
  const session = useSession();
  const workspace = useMusicWorkspace();
  if (session.isPending) return <Notice>正在確認帳號…</Notice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()} />;
  if (!session.data.authenticated) return <NewcomerContent state={{
    kind: 'guest',
    loginAvailable: session.data.qqEnabled || session.data.nameRegistrationEnabled,
  }} />;
  if (workspace.state === 'error') return <Failure error={workspace.error} retry={workspace.retry} />;
  if (workspace.state !== 'ready') return <Notice>正在確認成分…</Notice>;
  return <NewcomerContent state={{
    kind: 'profile',
    saved: hasSavedMusicSelections(workspace.selection.saved),
    dirty: workspace.selection.dirty,
    selectedCount: workspace.selection.selected.size,
  }} />;
}

export function NewcomerContent({ state }: { state: NewcomerState }) {
  return <div className="newcomer-page">
    <PageIntro title="新人引導" />
    <Surface className="detail auth-panel">
      {state.kind === 'guest' ? <>
        <Heading level={2}>登入帳號</Heading>
        <Text>登入後選擇並保存至少一個音樂詞條，之後即可查看群友成分。</Text>
        {state.loginAvailable
          ? <ActionLink variant="primary" to={loginLink('/welcome')}>登入並繼續</ActionLink>
          : <Notice>目前沒有可用的登入方式。</Notice>}
      </> : state.saved ? <>
        <Heading level={2}>成分已保存</Heading>
        <Text>{state.dirty ? '你還有未保存的修改；群友成分目前會使用上次保存的內容。' : '現在可以查看群友成分。'}</Text>
        <div className="page-actions">
          <ActionLink variant="primary" to="/people">查看群友成分</ActionLink>
          <ActionLink to="/me/music?from=%2Fwelcome">修改我的成分</ActionLink>
        </div>
      </> : <>
        <Heading level={2}>填寫成分</Heading>
        <Text>{state.dirty
          ? `已選擇 ${state.selectedCount} 項，繼續編輯並保存後即可查看群友成分。`
          : '選擇至少一個音樂詞條並保存，保存後即可查看群友成分。'}</Text>
        <ActionLink variant="primary" to="/me/music?from=%2Fwelcome">{state.dirty ? '繼續填寫成分' : '開始填寫成分'}</ActionLink>
      </>}
    </Surface>
  </div>;
}
