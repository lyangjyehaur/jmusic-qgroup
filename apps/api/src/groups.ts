import {groupMusicAccess} from './group-onboarding';
import { withApiError } from './error-display';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import {
  listAccountGroups, readGroupPolicy, readGroupAccountProfile, listGroupMemberships,
  updateGroupPolicy, changeGroupMemberships, readPlatformAccess,
  requirePlatformRole, withPlatformTransaction, createAuthorizedGroup, updateGroupState,
  withGroupTransaction, type PlatformContext,
} from '@qgroup/database';
import {
  GroupSession, GroupMembersQuery, UpdateGroupNickname, UpdateGroupPolicy,
  ChangeGroupMemberships, CreateGroup, UpdateGroupState, GroupAdministrationReceiptQuery,
} from '@qgroup/contracts';
import { GroupPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';
import { groupAuthorityScope, groupMemberRead, groupMemberWrite, groupMutation, groupMutationSignature, requireGroupReady, requireContextAdmin } from './group-security';
import { getGroupProfile, groupMusicEpoch } from './group-music-repository';
import {saveGroupRosterNickname} from './group-account-nickname';
import {ownGroupMusicFields} from './group-music-profile-data';
import {saveGroupMusicFields} from './group-music-fields';

export function registerGroups(app: FastifyInstance, db: DB, security: Security, now: () => Date) {
  app.get('/api/v2/me/groups', async request => {
    const user = security.scopedMember(request); requireGroupReady(db);
    return listAccountGroups(db, user.id);
  });
  app.get('/api/v2/me/platform', async request => {
    const user = security.scopedMember(request); requireGroupReady(db);
    return readPlatformAccess(db, user.id);
  });
  app.get('/api/v2/groups/:groupId/session', async request => {
    const { groupId } = GroupPath.parse(request.params);
    const { user, context } = groupMemberRead(db, security, request, groupId);
    return withGroupTransaction(db, context, () => {
      const group = listAccountGroups(db, user.id).groups.find(group => group.id === groupId);
      return GroupSession.parse({ groupAccess:security.groupAccess(user.id,request), group, profile: readGroupAccountProfile(db, context),
        policy: readGroupPolicy(db, context), musicAccess:groupMusicAccess(db,context), musicEpoch: groupMusicEpoch(db, context), scope: groupAuthorityScope(user.scope, context) });
    });
  });
  app.get('/api/v2/groups/:groupId/admin/members', async request => {
    const { groupId } = GroupPath.parse(request.params), query = GroupMembersQuery.parse(request.query);
    return listGroupMemberships(db, groupMemberRead(db, security, request, groupId).context, query);
  });
  app.get('/api/v2/groups/:groupId/admin/policy', async request => {
    const { groupId } = GroupPath.parse(request.params), { context } = groupMemberRead(db, security, request, groupId);
    return withGroupTransaction(db, context, () => { requireContextAdmin(context); return readGroupPolicy(db, context); });
  });
  const limited = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  app.put('/api/v2/groups/:groupId/me/profile', limited, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = UpdateGroupNickname.parse(request.body), time = now();
    return groupMutation(db, security, request, reply, groupId, 'PUT me/profile', input,
      context => {
        if(readGroupAccountProfile(db,context).revision!==input.revision)throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
        const hookError=(id:string)=>request.log.error({eventId:id},'Nickname bot hook failed; group write preserved');
        if(getGroupProfile(db,context)){
          const fields=ownGroupMusicFields(db,context);
          saveGroupMusicFields(db,context,{...fields,musicEpoch:groupMusicEpoch(db,context),name:input.nickname},time,false,hookError);
          return readGroupAccountProfile(db,context);
        }
        return saveGroupRosterNickname(db,context,input.nickname,()=>time,false,hookError);
      }, time);
  });
  app.put('/api/v2/groups/:groupId/admin/policy', limited, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = UpdateGroupPolicy.parse(request.body), time = now();
    return groupMutation(db, security, request, reply, groupId, 'PUT admin/policy', input,
      context => updateGroupPolicy(db, context, input, time), time, requireContextAdmin);
  });
  app.post('/api/v2/groups/:groupId/admin/members', limited, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = ChangeGroupMemberships.parse(request.body), time = now();
    return groupMutation(db, security, request, reply, groupId, 'POST admin/members', input,
      context => changeGroupMemberships(db, context, input, time), time, requireContextAdmin);
  });
  // The caller's exact command can be confirmed after a policy change or loss
  // of admin role. Current membership is still required; no saved admin result
  // or other account's command is exposed, and this path never replays a write.
  app.post('/api/v2/groups/:groupId/me/administration-receipt', limited, async (request, reply) => {
    const {groupId}=GroupPath.parse(request.params),input=GroupAdministrationReceiptQuery.parse(request.body);
    const {user,context}=groupMemberWrite(db,security,request,groupId);
    reply.header('Cache-Control','no-store');
    return withGroupTransaction(db,context,()=>{
      const prior=db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
        .get(groupId,user.id,input.requestId) as {signature:string}|undefined;
      if(!prior)return {committed:false};
      const operation=input.operation==='policy'?'PUT admin/policy':'POST admin/members';
      if(prior.signature!==groupMutationSignature(groupId,operation,input.input))
        throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
      return {committed:true};
    });
  });

  function platformMutation<T>(request: FastifyRequest, operation: string, input: unknown, work: (context: PlatformContext) => T) {
    requireGroupReady(db);
    const user = security.memberWrite(request), context = requirePlatformRole(db, user.id, 'group_operations');
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    const signature = 'platform-v1:' + hash(JSON.stringify([operation, input]));
    return withPlatformTransaction(db, context, () => {
      const current = security.memberWrite(request);
      if (current.id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '帳號已變更', 409));
      const prior = db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?')
        .get(user.id, key) as { signature: string; response_json: string } | undefined;
      if (prior) {
        if (prior.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
        return JSON.parse(prior.response_json) as T;
      }
      const result = work(context);
      db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)')
        .run(user.id, key, signature, JSON.stringify(result), 200, now().toISOString());
      return result;
    }, true);
  }
  app.post('/api/v2/platform/groups', limited, async request => {
    const input = CreateGroup.parse(request.body);
    return platformMutation(request, 'POST groups', input, context => createAuthorizedGroup(db, context, input, now()));
  });
  app.put('/api/v2/platform/groups/:groupId/state', limited, async request => {
    const { groupId } = GroupPath.parse(request.params), input = UpdateGroupState.parse(request.body);
    return platformMutation(request, 'PUT groups/' + groupId + '/state', input, context => updateGroupState(db, context, groupId, input, now()));
  });
}
