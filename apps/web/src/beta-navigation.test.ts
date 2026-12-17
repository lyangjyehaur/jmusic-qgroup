import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Viewer } from '@qgroup/contracts';
import { betaMenu, betaNavigation } from './beta-navigation';
import { BetaShell } from './beta-shell';
import { GroupPageContext } from './group-page-context';
import { createGroupPageServices } from './group-page-http';

vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));

const all=betaNavigation(['activities','music','anime','games','people','me']);
function render(path:string, menu=all, focusPage=false) {
  return renderToStaticMarkup(createElement(MemoryRouter,{initialEntries:[path]},
    createElement(BetaShell,{menu,focusPage,legacy:'/activities',children:null})));
}

describe('Beta navigation',()=>{
  it('keeps the single live destination free of a duplicate navigation bar',()=>{
    expect(betaMenu.primary.map(item=>item.to)).toEqual(['/beta/activities']);
    expect(render('/beta/activities',betaMenu)).not.toContain('<nav');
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
        createElement(GroupPageContext.Provider,{value:page},
          createElement(BetaShell,{menu:all,legacy:'/anime',children:null}))));
      expect(html.match(/aria-current="page"/g)).toHaveLength(2);
      const hrefs=Array.from(html.matchAll(/href="([^"]+)"/g),match=>match[1]);
      expect(hrefs).toContain('/g/'+groupId+'/anime');
      expect(hrefs).toContain('/g/'+groupId+'/beta/activities');
      expect(hrefs).toContain('/g/'+groupId+'/beta/interests/anime');
      expect(hrefs.every(href=>href?.startsWith('/g/'+groupId+'/'))).toBe(true);
    }finally{page.close();}
  });
});
