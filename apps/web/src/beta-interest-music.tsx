import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Disc3 } from 'lucide-react';
import { Link, useLocation } from './router';
import { InterestConnections } from './beta-interest-connections';
import { BetaShell } from './beta-shell';
import { betaMyMusic } from './beta-personal-navigation';
import { DiscoveryRow, InterestList } from './beta-discovery';
import { Failure, LoadingNotice, useSession } from './shared';
import { useMusicCatalogQuery } from './music-catalog-query';
import { categoryLabel } from './music-category';
import { MusicTranslation } from './music-name-display';

export default function BetaInterestMusic() {
  const session=useSession(), location=useLocation();
  const catalog=useQuery(useMusicCatalogQuery(true));
  const items=useMemo(()=>catalog.data?.entries.map(entry=>({
    ...entry, popularity:entry.count, created:entry.createdAt??0,
  }))??[],[catalog.data]);
  return <BetaShell legacy="/music" categoryAction={<Link className="quiet" to={betaMyMusic}
    state={{betaFrom:location.pathname+location.search+location.hash}}><Disc3 className="icon"/>我的成分</Link>}>
    {session.data?.authenticated&&!location.search&&<InterestConnections viewer={session.data} topic="music"/>}
    {catalog.isPending?<LoadingNotice>正在讀取音樂詞條…</LoadingNotice>:
      catalog.error?<Failure error={catalog.error} retry={()=>void catalog.refetch()}/>:
      <InterestList label="音樂" popularLabel="最多人選" items={items} scope={session.data?.scope??'guest'} placeholder="歌手、樂團或曲風"
        render={entry=><DiscoveryRow key={entry.id} to={'/beta/interests/music/'+encodeURIComponent(entry.id)}
          art={<span className="discovery-record" data-tone={(entry.category.codePointAt(0)??0)%5} aria-hidden="true"/>}
          title={entry.name} detail={<>{entry.kind==='main'?'領域':categoryLabel(entry.category)}<MusicTranslation entry={entry}/></>}
          aside={entry.count+' 人'}/>}/>}
  </BetaShell>;
}
