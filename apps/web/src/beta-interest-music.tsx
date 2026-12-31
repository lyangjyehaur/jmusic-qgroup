import { InterestShell,MusicSections } from './beta-interest-shell';
import { useLocation, useSearchParams } from './router';
import { lazyPage } from './lazy-page';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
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

function Entries({entries,scope}:{entries:z.infer<typeof MusicCatalog>['entries'];scope:string}){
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
  return <>
    {catalog.isPending?<LoadingNotice>正在讀取音樂詞條…</LoadingNotice>:
      catalog.error?<Failure error={catalog.error} retry={()=>void catalog.refetch()}/>:
      <Entries entries={catalog.data.entries} scope={session.data?.scope??'guest'}/>}
  </>;
}
