import { useMemo, useRef, type ReactNode } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { createMusicSearchRank, type MusicSearchEntry } from '@qgroup/domain';
import { Link, useLocation, useSearchParams } from './router';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { useBetaListPosition } from './beta-list-navigation';
import './beta-discovery.css';

export function DiscoveryRow({to, art, title, detail, aside, action}:{
  to:string; art:ReactNode; title:string; detail:ReactNode; aside?:ReactNode; action?:ReactNode;
}) {
  const location=useLocation();
  return <li className={action?'discovery-with-action':undefined}><Link className="discovery-row" to={to} state={{betaFrom:location.pathname+location.search+location.hash}}>
    {art}
    <span className="discovery-copy"><strong>{title}</strong>{detail&&<small>{detail}</small>}</span>
    {aside!=null&&<small className="discovery-stat">{aside}</small>}
    <ChevronRight className="icon" aria-hidden="true"/>
  </Link>{action}</li>;
}

export function DiscoveryList({label, children}:{label:string; children:ReactNode}) {
  return <ul className="sheet discovery-list" aria-label={label}>{children}</ul>;
}

// Both categories search the full catalog. Keep the slice in the URL so a
// browser back restores later rows before the list restores focus.
type CatalogItem = MusicSearchEntry & { popularity:number|null; created:number };
const batch=24;
export function InterestList<T extends CatalogItem>({items,label,popularLabel,placeholder,scope,render,tools,order,heading=true,empty}:{
  items:readonly T[]; label:string; popularLabel:string; placeholder:string; scope:string; render:(item:T)=>ReactNode;
  tools?:ReactNode; heading?:boolean; empty?:string;
  order?:{value:string;options:readonly (readonly [string,string])[];compare:(a:T,b:T)=>number};
}) {
  const location=useLocation();
  const [params,setParams]=useSearchParams();
  const input=useRef<HTMLInputElement>(null);
  const showPopularity=items.some(item=>item.popularity!==null);
  const q=params.get('q')??'', sort=!showPopularity||params.get('sort')==='new'?'new':'popular';
  const take=Number(params.get('take'));
  const limit=Number.isSafeInteger(take)&&take>=batch?Math.min(take,Math.max(batch,items.length)):batch;
  useBetaListPosition(true,scope);
  const match=useMemo(()=>createMusicSearchRank(items),[items]);
  const results=useMemo(()=>{
    const rows=items.map(item=>({item,rank:q?match(item.id,q):0})).filter(row=>Number.isFinite(row.rank));
    rows.sort((a,b)=>a.rank-b.rank||(order?order.compare(a.item,b.item):sort==='new'?b.item.created-a.item.created:
      (b.item.popularity??-1)-(a.item.popularity??-1)));
    return rows;
  },[items,match,q,sort,order]);
  function update(key:string,value:string) {
    const next=new URLSearchParams(params);
    if(key!=='take')next.delete('take');
    if(value)next.set(key,value);else next.delete(key);
    setParams(next,{replace:true,preventScrollReset:true,state:location.state});
  }
  function clear(){update('q','');input.current?.focus();}
  return <div className="beta-discovery">
    {heading&&<h1 className="sr-only">{label}</h1>}
    <div className="discovery-tools" data-extra={tools&&showPopularity?true:undefined}>
      <div className="discovery-search">
        <Search className="icon" aria-hidden="true"/>
        <BetaInput ref={input} aria-label={'搜尋'+label} type="search" placeholder={placeholder} value={q}
          onChange={event=>update('q',event.target.value)}
          onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing&&q){event.preventDefault();clear();}}}/>
        {q&&<BetaButton variant="icon" aria-label="清除搜尋" onClick={clear}><X className="icon"/></BetaButton>}
      </div>
      {tools}
      {order?<BetaSelect label="排序" value={order.value} disabled={false} options={order.options}
        onChange={value=>update('sort',value)}/>:showPopularity&&<BetaSelect label="排序" value={sort} disabled={false} options={[['popular',popularLabel],['new','最近新增']]}
        onChange={value=>update('sort',value==='new'?value:'')}/>}
    </div>
    {results.length?<DiscoveryList label={label}>{results.slice(0,limit).map(({item})=>render(item))}</DiscoveryList>
      :<p className="discovery-empty" role="status">{q?'沒有符合的結果。':empty??'暫時沒有收錄項目。'}</p>}
    {results.length>limit&&<BetaButton variant="quiet" className="discovery-more"
      onClick={()=>update('take',String(limit+batch))}>顯示更多（{limit} / {results.length}）</BetaButton>}
  </div>;
}
