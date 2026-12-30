import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigationType } from './router';
import { useBetaReturn } from './beta-return';
import { ArrowLeft } from 'lucide-react';
import { BetaSurface } from './beta-dialog';
import { BetaButton } from './beta-ui';
import { betaActivities, betaMenu } from './beta-navigation';
import './beta-shell.css';
import { useBetaDestinations } from './beta-destinations';
import { useBetaViewport } from './beta-viewport';
import { useBetaDock } from './beta-dock';
import { BetaAccountMenu } from './beta-account-menu';
import { BetaVersionLabel, PWAUpdateNotice } from './pwa';
import { uiVersionSwitch } from './ui-version-preference';

export function BetaBack({to,children,label}:{to:string;children:ReactNode;label:ReactNode}) {
  const back=useBetaReturn(to);
  return <div className="row top"><BetaButton variant="quiet" onClick={back}><ArrowLeft className="icon"/>{children}</BetaButton>{label&&<div className="beta-back-label">{label}</div>}</div>;
}

function BetaNavigation({menu,destination}:{menu:typeof betaMenu;destination:ReturnType<typeof useBetaDestinations>}) {
  const {pathname,search,hash}=useLocation();
  const dock=useBetaDock(pathname);
  if(menu.primary.length<2)return null;

  return <nav ref={dock} className="beta-nav" aria-label="主導航">
    {menu.primary.map(({key,label,icon:Icon,to})=>
      <NavLink key={key} to={destination(to,key==='interests')} state={key==='me'?{betaFrom:pathname+search+hash}:undefined} end>
        <Icon className="icon" aria-hidden="true"/>{label}
      </NavLink>)}
  </nav>;
}

export function BetaShell({children,legacy,actions,categoryAction,legacyInMenu=false,focusPage=false,menu=betaMenu,accountDisabled=false,hideAccount=false}:{
  children:ReactNode; legacy:string; actions?:ReactNode; legacyInMenu?:boolean; categoryAction?:ReactNode; focusPage?:boolean; menu?:typeof betaMenu; accountDisabled?:boolean; hideAccount?:boolean;
}) {
  const surface=useRef<HTMLDivElement>(null), main=useRef<HTMLElement>(null);
  const destination=useBetaDestinations(menu);
  useBetaViewport(surface);
  const {pathname,hash}=useLocation();
  const navigation=useNavigationType();
  const rootPage=menu.primary.some(item=>item.to===pathname)||menu.categories.some(item=>item.to===pathname);
  const showNav=!focusPage&&rootPage&&menu.primary.length>1;
  const showCategories=!focusPage&&menu.categories.length>1&&menu.categories.some(item=>item.to===pathname);
  const previous=useRef<string|null>(null);
  useLayoutEffect(()=>{
    const changed=previous.current!==pathname;
    previous.current=pathname;
    if(changed&&(focusPage||showNav)&&navigation!=='POP'&&!hash)window.scrollTo(0,0);
    if(!main.current?.contains(document.activeElement))main.current?.focus({preventScroll:true});
  },[pathname,focusPage,hash,showNav,navigation]);

  return <BetaSurface.Provider value={surface}>
    <div className="beta-app" ref={surface} data-dock={showNav||undefined}>
      <header className="row beta-header">
        <div className="flex">
          <Link className="beta-brand" to={betaActivities}><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><g transform="rotate(-14 16 16)" fill="currentColor"><rect x="2" y="11" width="4.2" height="11" rx="2.1"/><rect x="8" y="5" width="4.2" height="23" rx="2.1"/><rect x="14" y="1" width="4.2" height="30" rx="2.1"/><rect x="20" y="7" width="4.2" height="19" rx="2.1"/><rect x="26" y="12" width="4.2" height="9" rx="2.1"/></g></svg>群聚</Link>
          <span className="tag"><BetaVersionLabel/>{!legacyInMenu&&<> · <Link title="切換至舊版" to={legacy} onClick={uiVersionSwitch('legacy')} onAuxClick={uiVersionSwitch('legacy')}>舊版</Link></>}</span>
        </div>
        {showNav&&<BetaNavigation menu={menu} destination={destination}/>}
        <div className="beta-header-actions">{actions}{!hideAccount&&<BetaAccountMenu disabled={accountDisabled} legacy={legacyInMenu?legacy:undefined}/>}</div>
      </header>
      <PWAUpdateNotice beta/>
      <main id="main" ref={main} tabIndex={-1} key={pathname} className={focusPage&&navigation!=='POP'?'nav-in':undefined}>
        {showCategories&&<div className="row beta-category-bar"><nav className="beta-categories" aria-label="興趣類別">
          {menu.categories.map(item=><NavLink key={item.key} to={destination(item.to)} end>{item.label}</NavLink>)}
        </nav>{categoryAction}</div>}
        {children}
      </main>
    </div>
  </BetaSurface.Provider>;
}
