import { useContext, useState, type ReactNode } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Tabs } from '@base-ui/react/tabs';
import { repeatActivityPath } from './beta-repeat';
import { CalendarClock, CalendarPlus, Check, ChevronDown, DoorOpen, ListMusic, History, Share2, ReceiptText, UsersRound } from 'lucide-react';
import { BetaSurface } from './beta-dialog';
import { betaChildState } from './beta-navigation';
import { Link, useLocation, useSearchParams } from './router';
import { uiText } from './language';

const primary = [
  ['overview',uiText('活動')], ['rooms',uiText('分房')], ['songs',uiText('歌單')],
] as const;
type Primary = typeof primary[number][0];
type View = Primary | 'finance' | 'settlement' | 'roster' | 'history';

export function activityViewQuery(params:URLSearchParams,view:View){
  const next=new URLSearchParams(params);
  for(const key of ['version','assets','edit','preset','person','mode','page','track','pair','mix','songq','density'])next.delete(key);
  if(view==='overview')next.delete('view');
  else next.set('view',view);
  return next;
}

export function ActivityNavigation({view,showFees,repeatId,share,children,sections,header,signupFirst}:{
  signupFirst:boolean;sections?:{rooms:boolean;songs:boolean};header:(more?:ReactNode)=>ReactNode;
  view:View;share?:string;showFees:boolean;repeatId?:string;children:ReactNode}){
  const [params,setParams]=useSearchParams(),location=useLocation();
  const [open,setOpen]=useState(false),surface=useContext(BetaSurface);
  const more=[
    ['roster',uiText('參加人員'),UsersRound],
    ['conditions',uiText('活動安排'),CalendarClock],
    ['settlement',uiText('費用'),ReceiptText],
    ['history',uiText('歷史'),History],
  ] as const;
  const section=view==='roster'&&params.get('mode')==='conditions'?'conditions':view==='finance'?'settlement':view;
  const current=more.find(([key])=>key===section);
  const state=betaChildState(location.state);
  function destination(key:typeof more[number][0]){
    const next=activityViewQuery(params,key==='conditions'?'roster':key);
    if(key==='conditions')next.set('mode','conditions');
    if(key==='roster'){
      const overview=activityViewQuery(params,'overview').toString();
      return location.pathname+(overview?'?'+overview:'')+'#participants';
    }
    return location.pathname+'?'+next;
  }
  const available=primary.filter(([key])=>key==='overview'||key===view||!sections||sections[key]);
  const compact=view==='overview'&&(available.length===1||signupFirst);
  const menu=<Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger id="activity-more" className="beta-activity-more" aria-label="更多活動內容" data-current={current?'true':undefined}>
          {current?current[1]:'更多'}<ChevronDown className="icon" aria-hidden/>
        </Popover.Trigger>
        <Popover.Portal container={surface}>
          <Popover.Positioner sideOffset={6} align="end" collisionPadding={12}>
            <Popover.Popup className="beta-workspace-popover beta-action-list" aria-label="更多活動內容">
              {compact&&available.map(([key,label])=>{
                if(key==='overview')return null;
                const Icon=key==='rooms'?DoorOpen:ListMusic;
                return <Link className="quiet" key={key} state={state} onClick={()=>setOpen(false)}
                  to={location.pathname+'?'+activityViewQuery(params,key)}><Icon className="icon" aria-hidden/>{label}</Link>;
              })}
              {more.filter(([key])=>key!=='settlement'||showFees||current?.[0]===key).map(([key,label,Icon])=><Link key={key} className="quiet" aria-current={key===current?.[0]?'page':undefined}
                to={destination(key)} state={state} onClick={()=>setOpen(false)}>
                <Icon className="icon" aria-hidden/>{label}{key===current?.[0]&&<Check className="icon" aria-hidden/>}
              </Link>)}
              {share&&<Link className="quiet" to={share} data-return-focus="activity-more"
                state={{...state,betaShareFrom:location.pathname+location.search+location.hash}} onClick={()=>setOpen(false)}>
                <Share2 className="icon" aria-hidden/>分享活動
              </Link>}
              {repeatId&&<Link className="quiet" to={repeatActivityPath(repeatId)} data-return-focus="activity-more"
                state={{betaFrom:location.pathname+location.search+location.hash}} onClick={()=>setOpen(false)}>
                <CalendarPlus className="icon" aria-hidden/>再辦一次
              </Link>}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>;
  // Keep deep-linked views reachable even when setup changed after sharing.
  return <>{header(compact?menu:null)}<Tabs.Root value={current?null:view} onValueChange={next=>{
    const item=available.find(([key])=>key===next);
    if(item)setParams(activityViewQuery(params,item[0]),{state,preventScrollReset:true});
  }}>
    {!compact&&<div className="beta-activity-nav">
      <Tabs.List className="beta-workspace-tabs" aria-label="活動內容">
        {available.map(([key,label])=><Tabs.Tab value={key} key={key}>{label}</Tabs.Tab>)}
      </Tabs.List>
      {menu}
    </div>}
    {available.map(([key])=><Tabs.Panel key={key} value={key}>{view===key?children:null}</Tabs.Panel>)}
    {current&&children}
  </Tabs.Root></>;
}
