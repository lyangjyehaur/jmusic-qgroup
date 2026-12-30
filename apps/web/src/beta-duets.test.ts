import {it,expect} from 'vitest';
import {duets,roomSingers,songLink,type Playlist,type Track} from './beta-duets';
const people=['me','peer','guest','wait'].map(id=>({id,name:id,canReply:id==='me'||id==='guest',status:id==='wait'?'waiting' as const:'confirmed' as const}));
function song(id:string,level='yes',partner='peer',wants=false,other='yes'){
 return {id,status:'selected',counts:{yes:1},replies:[{attendeeId:'me',level,wants},{attendeeId:partner,level:other}]} as Track;
}
const data={id:'live',enabled:true,people,songs:[song('half','partial'),song('both'),song('solo','yes','wait'),song('wishlist','unknown','peer',true),song('no','no'),song('unsure','yes','peer',false,'partial'),song('guest','yes','guest'),{...song('proposal'),status:'proposed'}]} as Playlist;
it('orders personal requests before full and partial, excluding pending songs and waiting singers',()=>{
 expect(duets(data,'me').map(x=>x.id)).toEqual(['wishlist','both','guest','half']);
 expect(duets(data,'me','peer').map(x=>x.id)).toEqual(['both']);
 expect(duets(data,'guest','me').map(x=>x.id)).toEqual(['guest']);
 expect(duets(data,'me','me')).toEqual([]);
 expect(duets(data,'peer')).toEqual([]);
 expect(duets({...data,enabled:false},'me')).toEqual([]);
});
it('keeps song and participant keys separate from other search controls',()=>{
 expect(songLink('a/b',{pair:'c&d',track:'?d'})).toBe('/beta/activities/a%2Fb?view=songs&pair=c%26d&track=%3Fd');
});
it('restricts room duets to the member and current assigned, confirmed singers',()=>{
 const room={id:data.id,title:'活動',kind:'plan' as const,revision:1,version:1,created_at:null,can_manage:false,
  historical:false,has_self:true,self_waiting:false,my_room_id:'one',unassigned:[],
  rooms:[{id:'one',name:'A',payer_name:'',people:people.map(p=>({...p,managed_guest:false,is_me:p.id==='me',missing:p.id==='guest'}))}]};
 expect(roomSingers(data,room,'me')?.songs.map(s=>s.id)).toEqual(['wishlist','both','half']);
 expect(roomSingers(data,room,'guest')).toBeNull();
 expect(roomSingers(data,{...room,historical:true},'me')).toBeNull();
 expect(roomSingers(data,{...room,id:'other'},'me')).toBeNull();
 expect(roomSingers(data,{...room,my_room_id:null},'me')).toBeNull();
});
