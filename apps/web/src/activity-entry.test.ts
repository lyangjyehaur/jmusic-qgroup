import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({query:{isPending:false,error:null as Error|null,data:undefined as {navigationMode?:string}|undefined},pathname:'/activities',group:null as {client:{id:string;http:object}}|null}));
vi.mock('@tanstack/react-query',()=>({useQuery:(options:{select?:(viewer:unknown)=>unknown})=>({...state.query,data:state.query.data&&options.select?options.select(state.query.data):state.query.data}),useQueryClient:()=>({invalidateQueries:vi.fn(),removeQueries:vi.fn()})}));
vi.mock('./page-session',()=>({accountSessionQuery:{queryKey:['session']},usePageSessionQuery:()=>({queryKey:['session']})}));
vi.mock('./layout',()=>({Layout:()=>createElement('div',{'data-page':'original'})}));
vi.mock('./router',()=>({Navigate:()=>createElement('div',{'data-page':'redirect'}),useLocation:()=>({pathname:state.pathname,search:'',hash:''})}));
vi.mock('./legacy-group-entry',()=>({LegacyGroupEntry:()=>createElement('div',{'data-page':'groups'}),isSharedAccountPage:(path:string)=>path==='/auth/confirm'}));
vi.mock('./group-page-context',()=>({useGroupPage:()=>state.group,usePageHttp:()=>({})}));
import {LegacyEntryLayout} from './activity-entry';
import {useAppearanceQuery} from './appearance';
afterEach(()=>{state.query={isPending:false,error:null,data:undefined};state.pathname='/activities';state.group=null;});
it('opens the original entry and appearance with an original session that omits navigationMode',()=>{
 state.query.data={};expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('data-page="original"');expect(useAppearanceQuery().enabled).toBe(true);
});
it('keeps explicit isolated-mode entry selection and flat appearance disabled',()=>{
 state.query.data={navigationMode:'group_isolated'};expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('data-page="groups"');expect(useAppearanceQuery().enabled).toBe(false);
 state.pathname='/auth/confirm';expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('data-page="original"');
});
it('waits for the session and does not enable appearance after a failed session read',()=>{
 state.query.isPending=true;expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).not.toContain('data-page="original"');expect(useAppearanceQuery().enabled).toBe(false);
 state.query.isPending=false;state.query.error=Error('Local session unavailable');expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('無法確認網站入口');expect(useAppearanceQuery().enabled).toBe(false);
});
it('allows group appearance through its existing explicit page binding',()=>{
 state.query.data={navigationMode:'group_isolated'};state.group={client:{id:'g_'+'b'.repeat(32),http:{}}};expect(useAppearanceQuery().enabled).toBe(true);
});

it('retains Beta access recovery after a failed recheck while preserving the original entry failure',()=>{
 state.pathname='/beta/activities';state.query.data={};state.query.error=Error('Local session unavailable');expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('data-page="original"');
 state.query.data={navigationMode:'group_isolated'};expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('data-page="groups"');state.pathname='/activities';expect(renderToStaticMarkup(createElement(LegacyEntryLayout))).toContain('無法確認網站入口');
});
