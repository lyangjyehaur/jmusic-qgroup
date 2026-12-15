import { z } from 'zod';
import {MusicAccess,GroupAccess} from './session';

export const GroupId = z.string().regex(/^g_[a-f0-9]{32}$/);
export const GroupRole = z.enum(['member', 'admin']);
export const GroupMembershipStatus = z.enum(['active', 'suspended', 'left']);
export const GroupStatus = z.enum(['active', 'disabled']);
export const GroupPolicy = z.object({
  admission: z.enum(['listed', 'self_join']).default('listed'),
  publicActivities: z.boolean().default(false),
  publicMusicCatalog: z.boolean().default(false),
  publicAnimeCatalog: z.boolean().default(false),
  publicAppearance: z.boolean().default(false),
  musicAccessRequired: z.boolean().default(false),
  resourceActivityMusicRequired: z.boolean().default(false),
  nameRegistrationAllowed: z.boolean().default(false),
}).strict();
export const GroupSummary = z.object({
  id: GroupId, name: z.string().trim().min(1).max(80),
  revision: z.number().int().positive(), status: GroupStatus,
  role: GroupRole, membershipRevision: z.number().int().positive(),
}).strict();
export const MyGroups = z.object({ groups: z.array(GroupSummary) }).strict();
export const GroupAccountProfile = z.object({ nickname: z.string().trim().min(1).max(80), revision: z.number().int().positive() }).strict();
export const UpdateGroupNickname = z.object({ nickname: z.string().trim().min(1).max(80), revision: z.number().int().positive() }).strict();
export const CreateGroup = z.object({
  name: z.string().trim().min(1).max(80), policy: GroupPolicy.prefault({}),
  adminUserIds: z.array(z.string().min(1).max(128)).max(20).default([]),
}).strict();
export const ChangeGroupMemberships = z.object({
  members: z.array(z.object({
    userId: z.string().min(1).max(128), role: GroupRole,
    status: GroupMembershipStatus,
    revision: z.number().int().nonnegative(),
  }).strict()).min(1).max(200),
}).strict().refine(value => new Set(value.members.map(member => member.userId)).size === value.members.length,
  '同一批次不能重複指定帳號');
export const GroupPolicyView = z.object({ policy: GroupPolicy, revision: z.number().int().positive() }).strict();
export const UpdateGroupPolicy = GroupPolicyView;
export const GroupAdministrationReceiptQuery = z.discriminatedUnion('operation', [
  z.object({requestId:z.string().uuid(),operation:z.literal('policy'),input:UpdateGroupPolicy}).strict(),
  z.object({requestId:z.string().uuid(),operation:z.literal('members'),input:ChangeGroupMemberships}).strict(),
]);
export const GroupMembershipsResult = z.object({ members: z.array(z.object({
  userId: z.string(), revision: z.number().int().positive(),
}).strict()) }).strict();
export const GroupMembershipView = z.object({
  userId: z.string(), nickname: z.string(), role: GroupRole, status: GroupMembershipStatus,
  revision: z.number().int().positive(),
}).strict();
export const GroupMembers = z.object({ members: z.array(GroupMembershipView), hasMore: z.boolean() }).strict();
export const GroupMembersQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  q: z.string().trim().max(80).default(''),
}).strict();
export const GroupSession = z.object({
  groupAccess:GroupAccess.optional(),
  group: GroupSummary, profile: GroupAccountProfile, policy: GroupPolicyView,
  musicEpoch: z.number().int().nonnegative(),
  musicAccess:MusicAccess,
  scope: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const GroupActivitySession = z.object({
  groupId:GroupId, id:z.string(), authority:z.enum(['member','resource']),
  authorityRevision:z.number().int().positive(), scope:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const CreatedGroup = z.object({ id: GroupId, name: z.string(), revision: z.number().int().positive() }).strict();
export const PlatformRole = z.enum(['group_operations', 'maintenance']);
export const PlatformAccess = z.object({ roles: z.array(PlatformRole) }).strict();
export const UpdateGroupState = z.object({ status: GroupStatus, revision: z.number().int().positive() }).strict();
export const GroupStateResult = z.object({ id: GroupId, status: GroupStatus, revision: z.number().int().positive() }).strict();
export const LegacyResourceQuery = z.object({kind:z.enum(['activity','poll','profile','entry','shout','anime']),id:z.string().min(1).max(80),
 purpose:z.enum(['access_accept','roster_accept','delegation_accept','claim_request']).optional(),token:z.string().regex(/^[A-Za-z0-9_-]{32}$/).optional(),
}).strict().refine(value=>(value.purpose===undefined)===(value.token===undefined)&&(value.purpose===undefined||value.kind==='activity'),'完整活動邀請目的與 token 必須一起提供');
export const GroupResourceNavigation = z.object({ groupId: GroupId, path: z.string().regex(/^\/g\/g_[a-f0-9]{32}\//) }).strict();
export const GroupBotBinding = z.object({
  provider: z.literal('qq'), appId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  platformGroupId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  qqGroupNumber: z.string().regex(/^[0-9]{5,20}$/).nullable(),
  status: z.enum(['active','disabled']), revision: z.number().int().positive(),
}).strict();
export const ConfigureGroupBotBinding = GroupBotBinding.extend({ revision: z.number().int().nonnegative() });
export type GroupPolicyInput = z.infer<typeof GroupPolicy>;
export type GroupIdValue = z.infer<typeof GroupId>;
export type GroupRoleValue = z.infer<typeof GroupRole>;
