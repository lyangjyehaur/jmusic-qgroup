import './kimi/generated/activity.css';
import { useEffect, useState, type ComponentType, type ComponentProps } from 'react';
import type { ActivityPlaylistSection as PlaylistSection } from './activity-playlist';
import { Failure } from './shared';
import { PageLoading } from './page-loading';

type PlaylistProps = ComponentProps<typeof PlaylistSection>;

/** Keep the existing editor inside its account and activity boundary. */
export function ActivityPlaylistSection(props: PlaylistProps) {
  return <LoadPlaylist key={props.viewer.scope + ':' + props.eventId} {...props}/>;
}

function LoadPlaylist(props: PlaylistProps) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ Section?: ComponentType<PlaylistProps>; error?: Error }>({});
  useEffect(() => {
    let active = true;
    void import('./activity-playlist').then(
      module => { if (active) setResult({ Section: module.ActivityPlaylistSection }); },
      () => { if (active) setResult({ error: new Error('歌單未能載入，請重新讀取。') }); },
    );
    return () => { active = false; };
  }, [attempt]);
  if (result.error) return <Failure error={result.error} retry={() => { setResult({}); setAttempt(value => value + 1); }}/>;
  const Section = result.Section;
  return Section ? <Section {...props}/> : <PageLoading layout="detail" message="正在載入歌單…"/>;
}
