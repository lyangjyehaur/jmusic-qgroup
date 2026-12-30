import { useEffect, useRef, useState } from 'react';
import { LockKeyhole, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { BetaPersonalPage } from './beta-personal-page';
import { BetaButton } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { BetaActions } from './beta-compatible-workspace';
import { SearchInput } from './beta-compatible-controls';
import { Cover, PersonalSongsLibrary, type SongListProps } from './personal-songs';
import { uiText } from './language';
import './beta-onboarding.css';
import './beta-activity-workspace.css';
import './beta-personal-songs.css';

const levels = [['yes', '會唱'], ['partial', '會部分']] as const;
const filters = [['all', '全部歌曲'], ...levels] as const;

const batch = 40;

import { useSearchParams } from './router';
import { useEventSongs } from './beta-event-connections';
import { Failure,LoadingNotice } from './shared';

function FromActivity({viewer,prepare,data,locked,hasDraft,hasImport}:Pick<SongListProps,'viewer'|'prepare'|'data'|'locked'|'hasDraft'|'hasImport'>){
  const [params]=useSearchParams(),event=params.get('event')??'',id=params.get('track');
  const source=useEventSongs(viewer,event,!!event&&!!id);
  if(!event||!id)return null;
  if(source.isError)return <Failure error={source.error} retry={()=>void source.refetch()}/>;
  if(!source.isSuccess||!source.isFetchedAfterMount&&source.isFetching)return <LoadingNotice>正在讀取歌曲…</LoadingNotice>;
  const song=source.data.enabled&&source.data.id===event&&source.data.songs.find(s=>s.id===id&&s.status==='selected');
  if(!song)return <p role="status">此歌曲已無法查看。</p>;
  const {title,artist,version,sourceId,durationMs}=song;
  const included=data.songs.some(s=>sourceId&&s.sourceId===sourceId||s.title===title&&s.artist===artist&&s.version===version);
  return <section className="sheet library-pick">
    <b>{[title,artist,version].filter(Boolean).join(' · ')}</b>
    {included?<small role="status">已在我的歌單</small>:hasDraft||hasImport?<small>請先處理現有草稿。</small>:data.songs.length>=data.limit?<small>歌單已滿</small>:
      <BetaButton disabled={locked} onClick={()=>prepare({title,artist,version,sourceId,durationMs})}>設定會唱程度</BetaButton>}
  </section>;
}

function SongList({ viewer,prepare,data, displayed, covers, locked, hasDraft, hasImport, feedback,
  localSearch, setLocalSearch, filter, setFilter, openEditor, openImport, updateLevel, remove }: SongListProps) {
  // Search the whole library, but mount only the controls near the reader.
  const [visible, setVisible] = useState(batch);
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!more.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(count => count + batch);
    }, { rootMargin: '400px' });
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [visible, displayed.length]);

  return <>
    <FromActivity {...{viewer,prepare,data,locked,hasDraft,hasImport}}/>
    <div className="beta-library-actions">
      <small><LockKeyhole className="icon" aria-hidden="true"/>僅自己可見 · {data.songs.length} / {data.limit} 首</small>
      <BetaButton variant="quiet" disabled={locked} onClick={openImport} aria-label={hasImport ? '繼續匯入' : '匯入歌單'}>
        <Upload className="icon"/>{hasImport ? '繼續匯入' : '匯入'}
      </BetaButton>
      <BetaButton disabled={locked} onClick={() => openEditor()}>
        {hasDraft ? <Pencil className="icon"/> : <Plus className="icon"/>}{hasDraft ? '繼續編輯' : '新增歌曲'}
      </BetaButton>
    </div>
    {feedback}
    {data.songs.length > 0 && <div className="beta-library-filters">
      <SearchInput label="搜尋我的歌單" placeholder="歌名、歌手或版本" value={localSearch} onChange={value => { setLocalSearch(value); setVisible(batch); }}/>
      <BetaSelect label="篩選會唱程度" disabled={false} value={filter} options={filters} onChange={value => { setFilter(value); setVisible(batch); }}/>
    </div>}
    {!data.songs.length ? <p className="sheet personal-empty">還沒有歌曲，可新增歌曲或匯入公開歌單。</p>
      : !displayed.length ? <div className="sheet personal-empty beta-library-empty">
        <p>沒有符合條件的歌曲。</p>
        <BetaButton variant="quiet" onClick={() => { setLocalSearch(''); setFilter('all'); setVisible(batch); }}>清除篩選</BetaButton>
      </div> : <ul className="sheet personal-list beta-library-list" aria-label="歌曲">
        {displayed.slice(0, visible).map(song => <li className="personal-row" key={song.id}>
          <div className="beta-song-identity">
            <Cover url={song.sourceId ? covers.get(song.sourceId) : null}/>
            <div className="personal-copy">
              <h3>{song.title}</h3>
              {(song.artist || song.version) && <small>{[song.artist, song.version].filter(Boolean).join(' · ')}</small>}
            </div>
          </div>
          <BetaSelect<'yes' | 'partial'> label={uiText('會唱程度：') + song.title} disabled={locked} value={song.level}
            options={levels} onChange={level => { if (level !== song.level) updateLevel(song, level); }}/>
          <BetaActions label={uiText('更多操作：') + song.title}>
            <BetaButton variant="quiet" disabled={locked || hasDraft || hasImport} onClick={() => openEditor(song)}>
              <Pencil className="icon"/>修改歌曲
            </BetaButton>
            <BetaButton variant="quiet" disabled={locked} onClick={() => remove(song)}>
              <Trash2 className="icon"/>移除歌曲
            </BetaButton>
          </BetaActions>
        </li>)}
      </ul>}
    {visible < displayed.length && <BetaButton ref={more} variant="quiet"
      onClick={() => setVisible(count => count + batch)}>顯示更多歌曲（{visible} / {displayed.length}）</BetaButton>}
  </>;
}

export default function BetaPersonalSongs() {
  return <BetaPersonalPage title="我的歌單" legacy="/me/songs">
    {viewer => <PersonalSongsLibrary viewer={viewer} List={SongList}/>}
  </BetaPersonalPage>;
}
