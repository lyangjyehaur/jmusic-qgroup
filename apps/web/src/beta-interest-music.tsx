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
import { useMusicSearch } from './music-search';
import { BetaSelect } from './beta-fields';
import { BetaButton } from './beta-ui';
import type { z } from 'zod';
import type { MusicCatalog } from '@qgroup/contracts';

function Catalog({entries,scope}:{entries:z.infer<typeof MusicCatalog>['entries'];scope:string}){
  const location=useLocation(),filters=useMusicSearch(entries,location.state);
  const items=useMemo(()=>filters.filtered.map(entry=>({...entry,popularity:entry.count,created:entry.createdAt??0})),[filters.filtered]);
  return <InterestList label="音樂" popularLabel="最多人選" items={items} scope={scope} placeholder="歌手、樂團或曲風"
    tools={<details className="discovery-filters"><summary>篩選{filters.kind||filters.category?' · 已啟用':''}</summary><div>
      <BetaSelect label="詞庫類型" value={filters.kind} disabled={false} options={[[ '', '全部類型' ],['main','領域'],['sub','細分']]}
        onChange={value=>filters.updateMany({kind:value,category:value==='sub'?filters.category:'',take:''})}/>
      {filters.kind!=='main'&&<BetaSelect label="細分類別" value={filters.category} disabled={false}
        options={[[ '', '全部分類' ],...filters.categories.map(category=>[category,categoryLabel(category)] as const),
          ...(filters.category&&!filters.categories.includes(filters.category)?[[filters.category,categoryLabel(filters.category)+'（目前無詞條）'] as const]:[])]}
        onChange={category=>filters.updateMany({category,kind:category?'sub':filters.kind,take:''})}/>}
      {(filters.kind||filters.category)&&<BetaButton variant="quiet" onClick={()=>filters.updateMany({kind:'',category:'',take:''})}>清除篩選</BetaButton>}
    </div></details>}
    render={entry=><DiscoveryRow key={entry.id} to={'/beta/interests/music/'+encodeURIComponent(entry.id)}
      art={<span className="discovery-record" data-tone={(entry.category.codePointAt(0)??0)%5} aria-hidden/>}
      title={entry.name} detail={<>{entry.kind==='main'?'領域':categoryLabel(entry.category)}<MusicTranslation entry={entry}/></>}
      aside={entry.count+' 人'}/>}/>;
}

export default function BetaInterestMusic() {
  const session=useSession(), location=useLocation();
  const catalog=useQuery(useMusicCatalogQuery(true));
  return <BetaShell legacy="/music" categoryAction={<Link className="quiet" to={betaMyMusic}
    state={{betaFrom:location.pathname+location.search+location.hash}}><Disc3 className="icon"/>我的成分</Link>}>
    {session.data?.authenticated&&!location.search&&<InterestConnections viewer={session.data} topic="music"/>}
    {catalog.isPending?<LoadingNotice>正在讀取音樂詞條…</LoadingNotice>:
      catalog.error?<Failure error={catalog.error} retry={()=>void catalog.refetch()}/>:
      <Catalog entries={catalog.data.entries} scope={session.data?.scope??'guest'}/>}
  </BetaShell>;
}
