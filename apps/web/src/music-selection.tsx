import { pageBinding } from './page-binding';
import './music-save-dock.css';
import './kimi/generated/music.css';
import { useMusicCatalogQuery } from './music-catalog-query';
import { createContext, useContext, useEffect } from 'react';
import { useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { MusicCatalog, type MusicProfile } from '@qgroup/contracts';
import { createWebHttpClient } from './http';
import { Failure, LoadingNotice, useSession } from './shared';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import type { Member } from './member-access';
import { DiscoveryLayer } from './discovery-dialog';
import { MusicSaveDock, musicSaveDockVisible } from './music-save-dock';
import { FeedbackLayer } from './feedback-layer';
import { MusicLevelPicker } from './music-level-picker';
import { useMusicSelection, type MusicSelection } from './music-selection-controller';
export type { MusicSelection } from './music-selection-controller';
type CatalogEntry = z.infer<typeof MusicCatalog>['entries'][number];
type Workspace = { state: 'ready'; selection: MusicSelection } | { state: 'pending' | 'guest' } | { state: 'error'; error: Error; retry: () => void };
const Context = createContext<Workspace>({ state: 'pending' });
export const useMusicWorkspace = () => useContext(Context);
export function MusicWorkspace() {
  const session = useSession(), viewer = session.data?.authenticated ? session.data : null;
  const http=pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer?.scope})});
  const profile = useQuery({ queryKey: ['private', viewer?.scope, 'music', viewer?.musicEpoch],
    queryFn: () => http.requestContract('GET /api/v2/me/music', {}), enabled: !!viewer, refetchOnMount: 'always' });
  const catalog = useQuery(useMusicCatalogQuery());
  // A failed public background refresh must not unmount the draft/save controller.
  // Child pages show its read error and retry; private/session failures still gate access.
  const error = session.error ?? profile.error ?? (catalog.data ? null : catalog.error);
  if (viewer && profile.isFetchedAfterMount && profile.data !== undefined && catalog.data && !error) return <ReadyWorkspace
    key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} initial={profile.data} entries={catalog.data.entries} />;
  // The ready controller adds selection hooks and a blocker. Mount the interactive
  // outlet only after initialization so it cannot be replaced during the first input.
  if (error) return <Failure error={error} retry={() => {
    void session.refetch(); if (viewer) void profile.refetch(); void catalog.refetch();
  }} />;
  if (session.isPending || viewer) return <LoadingNotice>正在確認成分…</LoadingNotice>;
  return <Context.Provider value={{ state: 'guest' }}><DiscoveryLayer /></Context.Provider>;
}
function ReadyWorkspace(props: { viewer: Member; initial: MusicProfile; entries: CatalogEntry[] }) {
  const selection = useMusicSelection(props);
  useEffect(()=>{document.documentElement.classList.add('music-workspace-active');return()=>document.documentElement.classList.remove('music-workspace-active');},[]);
  const location = useLocation();
  const inline = location.pathname === '/music' && props.entries.some(entry => entry.id === new URLSearchParams(location.search).get('entry'));
  const saveDock = <MusicSaveDock selection={selection}/>;
  return <Context.Provider value={{ state: 'ready', selection }}>
    <DiscoveryLayer feedback={!inline && <MusicWorkspaceFeedback />} selectionActions={!inline && saveDock} auxiliaryDialog={!inline && <MusicLevelPicker selection={selection}/>}/>
  </Context.Provider>;
}
export function MusicWorkspaceFeedback() {
  const workspace = useMusicWorkspace();
  if (workspace.state !== 'ready') return null;
  const { selection } = workspace;
  return <FeedbackLayer>
    <DraftLeaveConfirmation form={selection.record}/>
    {!musicSaveDockVisible(selection)&&<DraftFeedback form={selection.record} navigation={false} showProgress={false}/>}
  </FeedbackLayer>;
}
