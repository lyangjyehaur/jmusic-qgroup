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

function SongList({ data, displayed, covers, locked, hasDraft, hasImport, feedback,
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
