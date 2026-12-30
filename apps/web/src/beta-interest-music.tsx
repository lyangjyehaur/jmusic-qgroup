import { InterestShell,MusicSections,useInterestFilter } from './beta-interest-shell';
import { useSearchParams } from './router';
import { lazyPage } from './lazy-page';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DiscoveryRow, InterestList } from './beta-discovery';
import { Failure, LoadingNotice, useSession } from './shared';
import { useMusicCatalogQuery } from './music-catalog-query';
import { categoryLabel } from './music-category';
import { MusicTranslation } from './music-name-display';

const MusicCommunity=lazyPage(async()=>({default:(await import('./beta-music-community')).MusicCommunity}),{workspaceStyles:false});
const MusicRank=lazyPage(async()=>({default:(await import('./beta-music-community')).MusicRank}),{workspaceStyles:false});

export default function BetaInterestMusic() {
  const [params]=useSearchParams();
  const section=params.get('section'),active=section==='rank'||section==='community'?section:'';
  return <InterestShell topic="music" nav={<MusicSections active={active}/>}>
    {active==='rank'?<MusicRank/>:active==='community'?<MusicCommunity/>:<Catalog/>}
  </InterestShell>;
}

function Catalog(){
  const session=useSession();
  const catalog=useQuery(useMusicCatalogQuery(true));
  const items=useMemo(()=>catalog.data?.entries.map(entry=>({
    ...entry, popularity:entry.count, created:entry.createdAt??0,
  }))??[],[catalog.data]);
  const {rows,control}=useInterestFilter(items,'category','類別',e=>e.kind==='main'?'領域':categoryLabel(e.category));
  return <>
    {catalog.isPending?<LoadingNotice>正在讀取音樂詞條…</LoadingNotice>:
      catalog.error?<Failure error={catalog.error} retry={()=>void catalog.refetch()}/>:
      <InterestList label="音樂" popularLabel="最多人選" items={rows} tools={control} scope={session.data?.scope??'guest'} placeholder="歌手、樂團或曲風"
        render={entry=><DiscoveryRow key={entry.id} to={'/beta/interests/music/'+encodeURIComponent(entry.id)}
          art={<span className="discovery-record" data-tone={(entry.category.codePointAt(0)??0)%5} aria-hidden="true"/>}
          title={entry.name} detail={<>{entry.kind==='main'?'領域':categoryLabel(entry.category)}<MusicTranslation entry={entry}/></>}
          aside={entry.count+' 人'}/>}/>}
  </>;
}
