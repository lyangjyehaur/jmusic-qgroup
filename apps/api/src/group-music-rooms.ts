import type { FastifyInstance, FastifyRequest } from 'fastify';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { RoomContextQuery, RoomLabCommand } from '@qgroup/contracts';
import { GroupPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import type { Security } from './security';
import { groupMemberRead, groupMemberWrite } from './group-security';
import { groupMusicRoomSource } from './group-music-room-source';
import { createRoomJobs } from './music-room-jobs';
import type { GroupMusicComputeBudget } from './music-compute-budget';
import type { OriginalAdministrationBinding } from './group-original-admin-binding';
import { isOriginalGroupRequest } from './group-original-request';
import { originalRoomMusicSource } from './group-original-room-music-source';

export function registerGroupMusicRooms(app:FastifyInstance,db:DB,security:Security,budgets:GroupMusicComputeBudget,original?:OriginalAdministrationBinding) {
  function source(request:FastifyRequest,context:GroupContext,eventId:string|null,admit?:()=>void){
    // Only the sealed original alias preserves the pre-migration fingerprint.
    // Explicit group routes keep their group-bound digest, including for the original group.
    if(isOriginalGroupRequest(db,request,context.groupId)){
      if(!original)throw Error('Original room source binding required');
      return originalRoomMusicSource(db,original,request,context.actorId,eventId,admit);
    }
    return groupMusicRoomSource(db,context,eventId,admit);
  }
  const jobs=createRoomJobs();app.addHook('onClose',async()=>jobs.close());
  app.get('/api/v2/groups/:groupId/music/rooms/source',async request=>{
    const {groupId}=GroupPath.parse(request.params),{eventId}=RoomContextQuery.parse(request.query),{context}=groupMemberRead(db,security,request,groupId);
    return source(request,context,eventId??null).source;
  });
  app.post('/api/v2/groups/:groupId/music/rooms/calculate',{bodyLimit:128*1024,config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
    const {groupId}=GroupPath.parse(request.params),budget=budgets.forGroup(groupId);
    const snapshot=db.transaction(()=>{
      const {context,user}=groupMemberWrite(db,security,request,groupId),{eventId}=RoomContextQuery.parse(request.query),input=RoomLabCommand.parse(request.body);
      return withGroupTransaction(db,context,()=>{
        const snapshot=source(request,context,eventId??null,()=>jobs.available(budget));
        if(input.sourceVersion!==snapshot.source.sourceVersion)throw withApiError(new DomainError('ROOM_SOURCE_CHANGED','名單或成分已變更，請核對最新來源；原試算仍保留',409));
        const allowed=new Map(snapshot.source.members.map(member=>[member.id,member]));
        if(input.selected.some(id=>!allowed.get(id)?.profileId))throw withApiError(new DomainError('ROOM_MEMBER','自動試算成員已不存在或尚未關聯成分',400));
        if(input.command==='split'&&input.config.mode==='sizes'&&input.config.sizes.reduce((sum,size)=>sum+size,0)<input.selected.length)throw withApiError(new DomainError('ROOM_CAPACITY','自訂容量總和小於參與人數',400));
        if(input.command==='recalc'){
          const assigned=input.rooms.flatMap(room=>room.members);
          if(new Set(input.rooms.map(room=>room.id)).size!==input.rooms.length||assigned.length>40||new Set(assigned).size!==assigned.length||assigned.some(id=>!allowed.has(id)))throw withApiError(new DomainError('ROOM_MEMBERS','包間成員重複、超過 40 人或不屬於這份來源',400));
          if(input.rooms.some(room=>room.members.length>room.capacity))throw withApiError(new DomainError('ROOM_CAPACITY','包間人數超過設定容量，請先調整容量',400));
          if(assigned.some(id=>allowed.get(id)?.profileId&&!input.selected.includes(id)))throw withApiError(new DomainError('ROOM_MEMBER','請先將有成分的成員加入本次試算',400));
        }
        const required=new Set([...input.selected,...(input.command==='recalc'?input.rooms.flatMap(room=>room.members):[])]),members=snapshot.work.filter(member=>required.has(member.id)&&allowed.get(member.id)?.profileId);
        const used=new Set(members.flatMap(member=>member.selections.map(pick=>pick.entryId)));
        return {input,members,entries:snapshot.entries.filter(entry=>used.has(entry.id)),eventId:eventId??null,userId:user.id};
      });
    })();
    const controller=new AbortController(),abort=()=>controller.abort(),disconnected=()=>{if(!reply.raw.writableEnded)abort();};
    request.raw.once('aborted',abort);reply.raw.once('close',disconnected);
    try{
      const result=await jobs.run({input:snapshot.input,members:snapshot.members,entries:snapshot.entries},controller.signal,budget);
      return db.transaction(()=>{
        const {user,context}=groupMemberWrite(db,security,request,groupId),current=source(request,context,snapshot.eventId);
        if(user.id!==snapshot.userId||current.source.sourceVersion!==result.sourceVersion)throw withApiError(new DomainError('ROOM_SOURCE_CHANGED','來源或身份已變更，這次結果已失效，請核對最新來源',409));
        return result;
      })();
    }finally{request.raw.removeListener('aborted',abort);reply.raw.removeListener('close',disconnected);}
  });
}
