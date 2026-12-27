import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { betaLoginLink, betaMenu, betaNavigation, betaRegisterLink, isBetaPath } from './beta-navigation';
import { musicProtectedPage } from './music-access';
import { onboardingReturn } from './onboarding-path';
import type { Viewer } from '@qgroup/contracts';
import { BetaShell } from './beta-shell';
import { GroupPageContext } from './group-page-context';
import { createGroupPageServices } from './group-page-http';

vi.mock('./pwa',()=>({PWAUpdateNotice:()=>null,BetaVersionLabel:()=>"Beta"}));
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { betaMe, betaMyMusic, betaPersonalReturn } from './beta-personal-navigation';

const all=betaNavigation(['activities','music','anime','games','people','me']);
function render(path:string, menu=all, focusPage=false) {
  return renderToStaticMarkup(createElement(QueryClientProvider,{client:new QueryClient()},createElement(MemoryRouter,{initialEntries:[path]},
    createElement(BetaShell,{menu,focusPage,legacy:'/activities',children:null}))));
}

describe('Beta navigation',()=>{
  it('keeps the single live destination free of a duplicate navigation bar',()=>{
    const one=betaNavigation(['activities']);
    expect(one.primary.map(item=>item.to)).toEqual(['/beta/activities']);
    expect(render('/beta/activities',one)).not.toContain('<nav');
    expect(betaMenu.primary.map(item=>item.label)).toEqual(['活動','興趣','同好','我的']);
    expect(betaMenu.categories.map(item=>item.key)).toEqual(['music','anime']);
    expect(render('/beta/interests/anime',betaMenu)).not.toContain('/games');
  });
  it('gives music, anime and games equal destinations inside interests',()=>{
    expect(all.primary.map(item=>item.label)).toEqual(['活動','興趣','同好','我的']);
    expect(all.categories.map(({label,to})=>[label,to])).toEqual([
      ['音樂','/beta/interests/music'],['番劇','/beta/interests/anime'],['遊戲','/beta/interests/games'],
    ]);
    for(const {to} of all.categories){
      const html=render(to);
      expect(html.match(/aria-current="page"/g)).toHaveLength(2);
      expect(html).toContain('aria-label="興趣類別"');
    }
  });
  it('opens the first available category without requiring music',()=>{
    const menu=betaNavigation(['activities','anime']);
    expect(menu.primary[1]?.to).toBe('/beta/interests/anime');
    const html=render('/beta/interests/anime',menu);
    expect(html).not.toContain('/music');
    expect(html).not.toContain('興趣類別');
  });
  it('keeps the primary bar on root screens and out of detail and creation',()=>{
    expect(render('/beta/activities')).toContain('aria-label="主導航"');
    for(const id of ['new','listen'])expect(render('/beta/activities/'+id,all,true)).not.toContain('<nav');
  });
  it.each(['a','b'])('keeps the shared shell navigation and legacy links in group %s',letter=>{
    const groupId='g_'+letter.repeat(32),path='/beta/interests/anime';
    const account:Viewer={authenticated:false,scope:'a'.repeat(64),csrf:'csrf',qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,musicAccess:{enabled:false,ready:false,revision:0}};
    const bootstrap={mode:'public' as const,entryKey:path};
    const page=createGroupPageServices({groupId,account,bootstrap,refresh:async()=>({account,bootstrap})});
    try{
      const html=renderToStaticMarkup(createElement(MemoryRouter,{initialEntries:['/g/'+groupId+path]},
        createElement(QueryClientProvider,{client:new QueryClient()},createElement(GroupPageContext.Provider,{value:page},
          createElement(BetaShell,{menu:all,legacy:'/anime',children:null})))));
      expect(html.match(/aria-current="page"/g)).toHaveLength(2);
      const hrefs=Array.from(html.matchAll(/href="([^"]+)"/g),match=>match[1]);
      expect(hrefs).toContain('/g/'+groupId+'/anime');
      expect(hrefs).toContain('/g/'+groupId+'/beta/activities');
      expect(hrefs).toContain('/g/'+groupId+'/beta/interests/anime');
      expect(hrefs.every(href=>href?.startsWith('/g/'+groupId+'/'))).toBe(true);
    }finally{page.close();}
  });
  it('identifies Beta paths, builds auth links and protects Beta activity routes',()=>{
    expect(isBetaPath('/beta')).toBe(true);
    expect(isBetaPath('/beta/activities')).toBe(true);
    expect(isBetaPath('/beta-other')).toBe(false);
    expect(isBetaPath('/activities')).toBe(false);
    expect(betaLoginLink('/beta/activities/ev1')).toBe('/beta/login?returnTo=%2Fbeta%2Factivities%2Fev1');
    expect(betaRegisterLink('/beta/activities')).toBe('/beta/register?returnTo=%2Fbeta%2Factivities');
    expect(musicProtectedPage('/beta/activities')).toBe(true);
    expect(musicProtectedPage('/beta/activities/ev1')).toBe(true);
    expect(musicProtectedPage('/beta/login')).toBe(false);
    expect(onboardingReturn('/beta/login')).toBe('/beta/activities');
    expect(onboardingReturn('/beta/activities/ev1')).toBe('/beta/activities/ev1');
  });
  it('keeps personal editing separate from interest discovery and restricts returns',()=>{
    expect(betaMe).toBe('/beta/me');expect(betaMyMusic).toBe('/beta/me/music');
    for(const value of ['/beta/me/music/entries','/beta/me/music/entries/new','/beta/me/music/entries/a/edit?q=x#mine','/beta/me/music/entries/a/delete'])expect(betaPersonalReturn(value)).toBe(value);
    for(const value of ['/beta/me/music/entries/unknown','/beta/me/music/entries/a/erase','/beta/me/music/entries/../privacy'])expect(betaPersonalReturn(value)).toBe(betaMe);
    for(const value of ['/beta/interests/music?q=a','/beta/interests/music/entry?q=a','/beta/interests/anime/a_123','/beta/people/member','/beta/interests/anime','/beta/people','/beta/me','/beta/me/profile','/beta/me/appearance','/beta/me/payment-codes?event=a&version=1&kind=wechat','/beta/activities?q=a#participant-person','/beta/activities/listen','/beta/activities/drafts/draft1/edit'])expect(betaPersonalReturn(value)).toBe(value);
    for(const value of ['//outside.test','https://outside.test','/beta/me/unknown','/beta/activities/../login','/beta/activities\\evil','/beta/activities\n'])expect(betaPersonalReturn(value)).toBe(betaMe);
  });
});
