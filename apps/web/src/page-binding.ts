import type {Viewer} from '@qgroup/contracts';
import type {GroupClient} from './group-client';
import type {createWebHttpClient} from './http';

export type PageHttp=ReturnType<typeof createWebHttpClient>;
export interface PageBinding {
 client:GroupClient;
 http:PageHttp;
 assertCurrent:()=>void;
}
const binding=Symbol('captured-group-page');
type BoundViewer=Viewer&{[binding]?:PageBinding};
/** Authority belongs to this viewer object, never an account-scope registry. */
export function bindPageViewer(viewer:Viewer,page:PageBinding):Viewer {
 return Object.freeze(Object.defineProperty({...viewer},binding,{value:page}));
}
export function pageBinding(viewer:Viewer|null|undefined):PageBinding|undefined {
 return (viewer as BoundViewer|undefined)?.[binding];
}
export function pageDraftKey(viewer:Viewer,key:string){
 const page=pageBinding(viewer);page?.assertCurrent();return page?page.client.draftKey(key):key;
}
