import { z } from 'zod';

export const GroupId = z.string().regex(/^g_[a-f0-9]{32}$/);
export const GroupRole = z.enum(['member', 'admin']);
export const GroupMembershipStatus = z.enum(['active', 'suspended', 'left']);
export const GroupStatus = z.enum(['active', 'disabled']);
export const GroupPolicy = z.object({
  admission: z.enum(['listed', 'self_join']).default('listed'),
  publicActivities: z.boolean().default(false),
  musicAccessRequired: z.boolean().default(false),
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
export type GroupPolicyInput = z.infer<typeof GroupPolicy>;
export type GroupIdValue = z.infer<typeof GroupId>;
export type GroupRoleValue = z.infer<typeof GroupRole>;
